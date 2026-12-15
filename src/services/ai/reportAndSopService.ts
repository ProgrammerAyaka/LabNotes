import { createId } from '../../storage/storage';
import {
  AISettings,
  Experiment,
  PersonalSop,
  SopRecipe,
  SopStepTemplate,
  StructuredReport,
} from '../../types/lab';
import {
  callChatCompletionDetailed,
  canUseRealAI,
  extractJsonObject,
  getCandidateVisionModels,
  normalizeStringList,
  toVisionImagePart,
  VisionImageInput,
} from './httpClient';
import {
  buildMockDistilledSop,
  buildMockImportedSop,
  buildMockReport,
} from './mockTemplates';

export interface ReportGenerationResult {
  report: StructuredReport;
  fallbackReason?: string;
}

export interface ParsedSopResult {
  sopDraft: Omit<PersonalSop, 'id' | 'createdAt' | 'updatedAt'>;
  source: 'ai' | 'mock';
  fallbackReason?: string;
}

export interface DistillSopResult {
  sopDraft: Omit<PersonalSop, 'id' | 'createdAt' | 'updatedAt'>;
  source: 'ai' | 'mock';
  fallbackReason?: string;
}

interface RawReportPayload {
  purpose?: string;
  procedureSummary?: string;
  resultsOverview?: string;
  anomaliesAndNotes?: string;
  nextSteps?: string;
}

interface RawSopPayload {
  name?: string;
  category?: string;
  summary?: string;
  keyParameters?: string[];
  pitfalls?: string[];
  recipes?: Array<{
    name?: string;
    baseVolume?: string;
    ingredients?: Array<{
      name?: string;
      amount?: string;
      unit?: string;
      note?: string;
    }>;
  }>;
  steps?: Array<{
    title?: string;
    instruction?: string;
    caution?: string;
    photoRequired?: boolean;
    photoPrompt?: string;
    durationMinutes?: number;
  }>;
}

const SOP_JSON_SCHEMA_PROMPT = [
  '请严格返回 JSON 对象（不要输出任何 JSON 以外的解释文字），结构如下：',
  '{',
  '  "name": "简洁标准的 SOP 名称（如：SDS-PAGE 10% 蛋白胶标准流程）",',
  '  "category": "实验分类（如：蛋白分析 / 蛋白纯化 / 分子克隆 / 细胞培养 / 微生物培养）",',
  '  "summary": "1-2句话总结本 SOP 的适用场景与核心目标",',
  '  "keyParameters": ["关键参数1（如：电泳电压 80V 25min -> 120V 45min）", "关键参数2"],',
  '  "pitfalls": ["避坑经验1（具体可规避的操作失误）", "避坑经验2"],',
  '  "recipes": [',
  '    {',
  '      "name": "配方名称（如：1% 琼脂糖凝胶 / LB 液体培养基；如无配方返回空数组 []）",',
  '      "baseVolume": "基准总体积（如：100 mL 或 1 L）",',
  '      "ingredients": [',
  '        { "name": "组分名", "amount": "数值（如 1.0）", "unit": "单位（如 g 或 mL）", "note": "可选备注" }',
  '      ]',
  '    }',
  '  ],',
  '  "steps": [',
  '    {',
  '      "title": "步骤短标题",',
  '      "instruction": "忠实保留全部数值参数、体积、温度和时间的具体操作说明",',
  '      "caution": "本步骤最关键的防坑提醒（无则留空字符串）",',
  '      "photoRequired": true或false,',
  '      "photoPrompt": "当 photoRequired 为 true 时说明应拍什么",',
  '      "durationMinutes": 0或正整数（如果本步骤包含明确孵育/离心/电泳/煮沸分钟数则填入整数，否则填0）',
  '    }',
  '  ]',
  '}',
  '要求：必须在最关键的 2-3 个节点设置 photoRequired=true；忠实保留原 Protocol/实验记录里的所有真实配方和参数，绝不凭空编造。',
].join('\n');

function normalizeSopPayload(
  parsed: RawSopPayload,
  origin: PersonalSop['origin'],
  sourceExperimentIds: string[],
  version: number,
  fallbackName: string
): Omit<PersonalSop, 'id' | 'createdAt' | 'updatedAt'> {
  const rawSteps = Array.isArray(parsed.steps) ? parsed.steps : [];
  const steps: SopStepTemplate[] =
    rawSteps.length > 0
      ? rawSteps.map((s, idx) => ({
          id: createId(`sop_step_${idx + 1}`),
          order: idx + 1,
          title: (s.title || `步骤 ${idx + 1}`).trim(),
          instruction: (s.instruction || '按实验室标准操作执行本步骤。').trim(),
          caution: s.caution?.trim() || undefined,
          photoRequired: Boolean(s.photoRequired),
          photoPrompt: s.photoRequired
            ? (s.photoPrompt || '拍摄本步骤关键操作状态或实验结果留档。').trim()
            : undefined,
          durationMinutes:
            typeof s.durationMinutes === 'number' && s.durationMinutes > 0
              ? Math.round(s.durationMinutes)
              : undefined,
        }))
      : [
          {
            id: createId('sop_step_1'),
            order: 1,
            title: '准备试剂与编号',
            instruction: '核对试剂配方并提前标记所有离心管与耗材。',
            photoRequired: true,
            photoPrompt: '拍摄排好序的样品管和关键试剂标签。',
          },
        ];

  const recipes: SopRecipe[] = Array.isArray(parsed.recipes)
    ? parsed.recipes
        .filter((r) => r && r.name && Array.isArray(r.ingredients) && r.ingredients.length > 0)
        .map((r) => ({
          name: (r.name || '常用试剂配方').trim(),
          baseVolume: (r.baseVolume || '100 mL').trim(),
          ingredients: (r.ingredients || [])
            .filter((ing) => ing && ing.name)
            .map((ing) => ({
              name: String(ing.name).trim(),
              amount: String(ing.amount ?? '').trim(),
              unit: String(ing.unit ?? '').trim(),
              note: ing.note?.trim() || undefined,
            })),
        }))
    : [];

  return {
    name: (parsed.name || fallbackName).trim(),
    category: (parsed.category || '生物湿实验').trim(),
    version,
    summary: (
      parsed.summary ||
      '包含核心操作步骤、关键参数、必拍照片打卡点与新手避坑要点的标准 SOP。'
    ).trim(),
    origin,
    sourceExperimentIds,
    keyParameters: normalizeStringList(parsed.keyParameters, []),
    pitfalls: normalizeStringList(parsed.pitfalls, []),
    recipes,
    steps,
  };
}

export async function generateStructuredReport(
  experiment: Experiment,
  settings: AISettings
): Promise<ReportGenerationResult> {
  if (!canUseRealAI(settings)) {
    return { report: buildMockReport(experiment) };
  }

  const stepDump = experiment.steps
    .map((s) => {
      const status = s.completed ? '已完成' : '未标记完成';
      const notes =
        s.aiRefinedDescription ||
        s.rawNotes.map((n) => n.rawText).join('；') ||
        '无文字备注';
      const photos =
        s.photos.length > 0
          ? s.photos
              .map((p, i) => {
                const diag = p.diagnosis
                  ? ` [AI质检(${p.diagnosis.assessment}): ${p.diagnosis.summary}；建议：${p.diagnosis.suggestions.join('；')}]`
                  : '';
                return `照片${i + 1}: ${p.caption}${diag}`;
              })
              .join(' | ')
          : '无照片';
      return `第${s.order}步「${s.title}」[${status}]${s.photoRequired ? '(必拍打卡点)' : ''}\n  操作记录：${notes}\n  照片：${photos}`;
    })
    .join('\n\n');

  const systemPrompt = [
    '你是资深生物实验室导师，负责把学生当天零散的实验步骤、碎字笔记和照片图注，整理成一份规范、结构清晰、可直接用于组会汇报和日后复现的实验报告。',
    '请严格返回 JSON 对象（仅返回 JSON，不要附加解释）：',
    '{',
    '  "purpose": "实验目的（2-3句，清晰严谨）",',
    '  "procedureSummary": "操作流程回顾（按时间顺序分点概括实际执行过程与关键参数，使用换行分点）",',
    '  "resultsOverview": "结果与图表说明（归纳本次拍摄的图表证据与观察到的现象）",',
    '  "anomaliesAndNotes": "异常情况与备注（列出未完成步骤、漏拍的必拍点、操作异常或值得注意的细节；若一切顺利则如实说明）",',
    '  "nextSteps": "后续建议与下次提醒（1-3条具体可执行建议）"',
    '}',
  ].join('\n');

  const userPrompt = [
    `实验名称：${experiment.title}（分类：${experiment.category}）`,
    `原始输入标题：${experiment.rawTitle}`,
    experiment.verbalContext ? `实验前口头背景：${experiment.verbalContext}` : '',
    `预设实验目的：${experiment.purpose}`,
    `当天实际执行日志：\n${stepDump}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const { content: raw, finishReason } = await callChatCompletionDetailed(
      settings,
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      { temperature: 0.3, preferNoThinking: true }
    );
    const parsed = extractJsonObject<RawReportPayload>(raw, finishReason);
    return {
      report: {
        generatedAt: new Date().toISOString(),
        source: 'ai',
        purpose: (parsed.purpose || experiment.purpose).trim(),
        procedureSummary: (parsed.procedureSummary || '已按实验步骤完成主要操作。').trim(),
        resultsOverview: (parsed.resultsOverview || '详见下方步骤绑定的实验图表与图注。').trim(),
        anomaliesAndNotes: (parsed.anomaliesAndNotes || '未记录显著异常。').trim(),
        nextSteps: (parsed.nextSteps || '建议在组会前复核照片编号与泳道/样品对应关系。').trim(),
      },
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return {
      report: buildMockReport(experiment),
      fallbackReason: `AI 报告总结失败，已自动使用本地结构化汇总：${msg}`,
    };
  }
}

export async function parseProtocolToSop(
  rawText: string,
  images: VisionImageInput[],
  settings: AISettings
): Promise<ParsedSopResult> {
  const validImages = images.filter((img) => Boolean(img.base64?.trim()));

  if (!canUseRealAI(settings)) {
    return {
      sopDraft: buildMockImportedSop(rawText),
      source: 'mock',
    };
  }

  const systemPrompt = [
    '你是生物实验室 Protocol 结构化专家，擅长把课题组/文献中的冗长文本、试剂盒说明书或纸质 SOP 照片（包括连续多页照片），精准拆解为新手一看就能照做的标准分步 SOP Skill。',
    SOP_JSON_SCHEMA_PROMPT,
  ].join('\n\n');

  const multiPhotoHint =
    validImages.length > 1
      ? `共有 ${validImages.length} 张按顺序排列的纸质/屏幕 SOP 照片（第 1 页至第 ${validImages.length} 页），请完整合并所有页面的配方、参数、步骤与注意事项，不要遗漏任何一页。`
      : '请仔细阅读图片中的纸质/屏幕 SOP 或手写 Protocol，将其完整拆解为结构化 SOP 清单。';

  const textPrompt = rawText.trim()
    ? validImages.length > 0
      ? `${multiPhotoHint}\n\n同时参考以下补充文本：\n\n${rawText.trim()}`
      : `以下是待拆解的原始 Protocol / SOP 文本：\n\n${rawText.trim()}`
    : multiPhotoHint;

  if (validImages.length > 0) {
    const imageParts = validImages.map(toVisionImagePart);
    const candidateModels = getCandidateVisionModels(settings);

    let lastErr: unknown = null;
    for (const model of candidateModels) {
      try {
        const { content: raw, finishReason } = await callChatCompletionDetailed(
          settings,
          [
            { role: 'system', content: systemPrompt },
            {
              role: 'user',
              content: [...imageParts, { type: 'text', text: textPrompt }],
            },
          ],
          { modelOverride: model, temperature: 0.2, preferNoThinking: true }
        );
        const parsed = extractJsonObject<RawSopPayload>(raw, finishReason);
        return {
          sopDraft: normalizeSopPayload(parsed, 'imported', [], 1, '导入的实验室 SOP'),
          source: 'ai',
        };
      } catch (err) {
        lastErr = err;
      }
    }

    const msg = lastErr instanceof Error ? lastErr.message : String(lastErr);
    if (!rawText.trim()) {
      return {
        sopDraft: buildMockImportedSop(rawText),
        source: 'mock',
        fallbackReason: `拍照解析 SOP 失败，已生成示例模板：${msg}`,
      };
    }
  }

  try {
    const { content: raw, finishReason } = await callChatCompletionDetailed(
      settings,
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: textPrompt },
      ],
      { temperature: 0.2, preferNoThinking: true }
    );
    const parsed = extractJsonObject<RawSopPayload>(raw, finishReason);
    return {
      sopDraft: normalizeSopPayload(parsed, 'imported', [], 1, '导入的实验室 SOP'),
      source: 'ai',
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return {
      sopDraft: buildMockImportedSop(rawText),
      source: 'mock',
      fallbackReason: `AI 解析 Protocol 失败，已用本地规则生成草案：${msg}`,
    };
  }
}

export async function distillPersonalSop(
  experiments: Experiment[],
  existingSop: PersonalSop | null,
  settings: AISettings
): Promise<DistillSopResult> {
  const absorbedIds = Array.from(
    new Set([
      ...(existingSop?.sourceExperimentIds ?? []),
      ...experiments.map((e) => e.id),
    ])
  );
  const nextVersion = existingSop ? existingSop.version + 1 : 1;

  if (!canUseRealAI(settings)) {
    return {
      sopDraft: buildMockDistilledSop(experiments, existingSop, absorbedIds, nextVersion),
      source: 'mock',
    };
  }

  const expSummaries = experiments
    .map((exp, idx) => {
      const stepsText = exp.steps
        .map((s) => {
          const notes =
            s.aiRefinedDescription ||
            s.rawNotes.map((n) => n.rawText).join('；') ||
            '无额外备注';
          const diags = s.photos
            .filter((p) => p.diagnosis)
            .map(
              (p) =>
                `[照片质检:${p.diagnosis!.assessment}] ${p.diagnosis!.summary} | 原因：${p.diagnosis!.possibleCauses.join('、')} | 建议：${p.diagnosis!.suggestions.join('、')}`
            )
            .join(' ; ');
          return `  - 第${s.order}步「${s.title}」(${s.completed ? '已完成' : '未完成'}): ${s.instruction} | 实测记录：${notes}${diags ? ` | ${diags}` : ''}`;
        })
        .join('\n');

      return [
        `=== 历史实验 ${idx + 1}：[${(exp.completedAt || exp.updatedAt).slice(0, 10)}] ${exp.title}（分类：${exp.category}）===`,
        `实验目的：${exp.purpose}`,
        exp.verbalContext ? `实验前参考/SOP：${exp.verbalContext.slice(0, 600)}` : '',
        `实际执行步骤与实测：\n${stepsText}`,
        exp.report?.anomaliesAndNotes
          ? `异常与踩坑：${exp.report.anomaliesAndNotes}`
          : '',
        exp.report?.nextSteps ? `复盘改进建议：${exp.report.nextSteps}` : '',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n\n');

  const existingBlock = existingSop
    ? [
        `=== 当前已有个人 SOP（v${existingSop.version}）：${existingSop.name} ===`,
        `简介：${existingSop.summary}`,
        `已有关键参数：${existingSop.keyParameters.join('；') || '无'}`,
        `已有避坑清单：${existingSop.pitfalls.join('；') || '无'}`,
        `已有配方：${JSON.stringify(existingSop.recipes)}`,
        `已有步骤：\n${existingSop.steps.map((s) => `  ${s.order}. ${s.title}：${s.instruction}`).join('\n')}`,
      ].join('\n')
    : '';

  const systemPrompt = [
    existingSop
      ? '你是生物实验知识沉淀专家，正在帮助学生把最新的实战实验经验吸收进其已有的个人 SOP（像 Agent 迭代升级 Skill 一样）。请保留原 SOP 中验证有效的配方和步骤，合并新实验中的成功实测参数、新增的踩坑经验（来自异常备注与照片排错诊断）和优化后的操作顺序，输出升级后的完整 SOP。'
      : '你是生物实验知识沉淀专家，擅长从学生过去做过的同类实验记录中提炼共性流程、成功实测参数、试剂配方与踩坑避雷经验，像沉淀 Agent Skill 一样生成一份可直接照做的个人专属标准 SOP。',
    SOP_JSON_SCHEMA_PROMPT,
  ].join('\n\n');

  const userPrompt = [
    existingBlock,
    `以下是需要吸收沉淀的 ${experiments.length} 次实战实验记录：\n\n${expSummaries}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const { content: raw, finishReason } = await callChatCompletionDetailed(
      settings,
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      { temperature: 0.25, preferNoThinking: true }
    );
    const parsed = extractJsonObject<RawSopPayload>(raw, finishReason);
    const fallbackName =
      existingSop?.name ||
      `${experiments[0]?.category || '生物实验'}个人标准 SOP`;
    return {
      sopDraft: normalizeSopPayload(
        parsed,
        'distilled',
        absorbedIds,
        nextVersion,
        fallbackName
      ),
      source: 'ai',
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return {
      sopDraft: buildMockDistilledSop(
        experiments,
        existingSop,
        absorbedIds,
        nextVersion
      ),
      source: 'mock',
      fallbackReason: `AI 沉淀 SOP 失败，已本地归纳草案：${msg}`,
    };
  }
}
