import { createId } from '../../storage/storage';
import {
  AISettings,
  Experiment,
  ExperimentStep,
  PersonalSop,
} from '../../types/lab';
import {
  callChatCompletionDetailed,
  canUseRealAI,
  extractJsonObject,
  getCandidateVisionModels,
  toVisionImagePart,
  VisionImageInput,
} from './httpClient';
import { buildMockPlan } from './mockTemplates';

export interface GeneratedPlanResult {
  title: string;
  category: string;
  purpose: string;
  source: 'ai' | 'mock';
  steps: ExperimentStep[];
  fallbackReason?: string;
}

export interface ProjectPlanContext {
  projectName: string;
  projectDescription?: string;
  recentHistory: Array<{
    date: string;
    title: string;
    status: string;
    summary: string;
    nextSteps?: string;
  }>;
}

export interface SopImageExtractResult {
  suggestedTitle?: string;
  extractedText: string;
  source: 'vision' | 'mock';
  fallbackReason?: string;
}

interface RawPlanPayload {
  title?: string;
  category?: string;
  purpose?: string;
  steps?: Array<{
    title?: string;
    instruction?: string;
    caution?: string;
    photoRequired?: boolean;
    photoPrompt?: string;
  }>;
}

export async function extractSopContextFromImages(
  images: VisionImageInput[],
  settings: AISettings
): Promise<SopImageExtractResult> {
  const validImages = images.filter((img) => Boolean(img.base64?.trim()));
  if (validImages.length === 0) {
    return {
      extractedText: '',
      source: 'mock',
      fallbackReason: '未读取到有效的图片数据，请重试。',
    };
  }

  if (!canUseRealAI(settings)) {
    return {
      suggestedTitle: '',
      extractedText:
        `【演示模式识别结果】已扫描 ${validImages.length} 张实验笔记/SOP 照片：\n` +
        '- 关键条件：请结合照片核对试剂浓度、体积、温度及时间参数\n' +
        '- 备注：连接真实 AI 模型后将自动按顺序合并提取多张图片中的全部手写或打印 SOP 细节。',
      source: 'mock',
    };
  }

  const candidateModels = getCandidateVisionModels(settings);

  const systemPrompt = [
    '你是生物实验室 SOP 与手写笔记识别助手。学生拍摄了实验室前辈或导师写下的实验注意事项、白板记录、打印版 Protocol 或试剂配方照片（可能是连续多页）。',
    '请仔细阅读全部图片中的文字、数字、配方比例、体积、温度、时间、泳道/管号安排和注意事项，严格返回 JSON 对象：',
    '{',
    '  "suggestedTitle": "如果图片里有明确实验主题，提炼一个简洁中文标题；否则为空字符串",',
    '  "extractedText": "整理后的清晰中文要点（按图片顺序合并所有页面，保留全部具体数值、试剂名、顺序和提醒，分条换行，不要遗漏细节，也不要编造图片中没有的内容）"',
    '}',
  ].join('\n');

  const userPrompt =
    validImages.length > 1
      ? `这里共有 ${validImages.length} 张按顺序排列的 SOP/实验笔记照片（第 1 页至第 ${validImages.length} 页）。请完整合并提取所有页面的实验步骤、参数、配方、样品顺序或注意事项。`
      : '请提取这张照片中的所有实验步骤、参数、配方、样品顺序或注意事项。';

  const imageParts = validImages.map(toVisionImagePart);

  let lastErr: unknown = null;
  let lastModel = candidateModels[0];

  for (const model of candidateModels) {
    lastModel = model;
    try {
      const { content: raw, finishReason } = await callChatCompletionDetailed(
        settings,
        [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: [
              ...imageParts,
              {
                type: 'text',
                text: userPrompt,
              },
            ],
          },
        ],
        { modelOverride: model, temperature: 0.15, preferNoThinking: true }
      );

      const parsed = extractJsonObject<{
        suggestedTitle?: string;
        extractedText?: string;
      }>(raw, finishReason);

      const extracted = parsed.extractedText?.trim();
      if (!extracted) {
        throw new Error('未从照片中提取到有效文字');
      }

      return {
        suggestedTitle: parsed.suggestedTitle?.trim() || undefined,
        extractedText: extracted,
        source: 'vision',
      };
    } catch (err) {
      lastErr = err;
    }
  }

  const errMsg = lastErr instanceof Error ? lastErr.message : String(lastErr);
  return {
    extractedText: '',
    source: 'mock',
    fallbackReason: `SOP 拍照识别失败（模型 ${lastModel}）：${errMsg.slice(0, 220)}`,
  };
}

export async function extractSopContextFromImage(
  base64Image: string,
  mimeType: string | undefined,
  settings: AISettings
): Promise<SopImageExtractResult> {
  return extractSopContextFromImages([{ base64: base64Image, mimeType }], settings);
}

export async function generateExperimentPlan(
  rawTitle: string,
  verbalContext: string,
  settings: AISettings,
  projectContext?: ProjectPlanContext
): Promise<GeneratedPlanResult> {
  if (!canUseRealAI(settings)) {
    const mock = buildMockPlan(rawTitle, verbalContext);
    if (projectContext) {
      return {
        ...mock,
        purpose: `【项目：${projectContext.projectName}】${mock.purpose}`,
      };
    }
    return mock;
  }

  const systemPrompt = [
    '你是一位耐心、严谨的生物湿实验带教导师，专门帮助刚开始进实验室的新手学生规划实验步骤与拍照留档节点。',
    '学生只会输入一个模糊的实验标题（以及可能从课题组前辈或导师那里听来、或拍照识别的 SOP/零碎补充）。如果提供了所属大项目及近期实验进展，请顺着项目上下文衔接规划今日步骤。',
    '请严格返回 JSON 对象（不要输出任何 Markdown 代码块以外的解释文字），结构如下：',
    '{',
    '  "title": "规范化的实验标题（中文，简洁明确）",',
    '  "category": "实验分类（如：蛋白分析 / 分子克隆 / 细胞培养 / 通用湿实验）",',
    '  "purpose": "一句话概括本次实验的核心目的",',
    '  "steps": [',
    '    {',
    '      "title": "步骤短标题",',
    '      "instruction": "适合新手照着做的具体操作说明（1-2句话）",',
    '      "caution": "新手最容易踩的坑（1句话，无则留空字符串）",',
    '      "photoRequired": true或false,',
    '      "photoPrompt": "当 photoRequired 为 true 时，具体说明应该拍什么、怎么拍（如泳道顺序、标尺、管盖编号等）"',
    '    }',
    '  ]',
    '}',
    '要求：步骤数控制在 5 到 7 步；如果学生补充中已经给出了具体配方/参数/顺序，必须严格融入对应步骤，不要忽略；其中必须标记 2 到 3 个最关键的 photoRequired=true 必拍照片打卡点。',
  ].join('\n');

  const historyBlock =
    projectContext && projectContext.recentHistory.length > 0
      ? [
          `所属大项目：${projectContext.projectName}${
            projectContext.projectDescription
              ? `（目标：${projectContext.projectDescription}）`
              : ''
          }`,
          '该项目近期已做实验进展（请据此衔接今天的实验）：',
          ...projectContext.recentHistory.map(
            (h, idx) =>
              `${idx + 1}. [${h.date}] ${h.title}（${h.status}）—— ${h.summary}${
                h.nextSteps ? `；上次留下的后续建议：${h.nextSteps}` : ''
              }`
          ),
        ].join('\n')
      : projectContext
      ? `所属大项目：${projectContext.projectName}${
          projectContext.projectDescription
            ? `（目标：${projectContext.projectDescription}）`
            : ''
        }（该项目尚无历史实验记录）`
      : '';

  const userPrompt = [
    historyBlock,
    `学生输入的实验标题：${rawTitle}`,
    verbalContext.trim()
      ? `实验室口头交代 / 拍照识别的 SOP 与零碎补充：\n${verbalContext.trim()}`
      : '暂无额外补充说明，请生成标准通用新手步骤。',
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
      { temperature: 0.35, preferNoThinking: true }
    );

    const parsed = extractJsonObject<RawPlanPayload>(raw, finishReason);
    const parsedSteps = Array.isArray(parsed.steps) ? parsed.steps : [];
    if (parsedSteps.length === 0) {
      throw new Error('模型未返回有效步骤列表');
    }

    const steps: ExperimentStep[] = parsedSteps.map((s, idx) => ({
      id: createId(`step_${idx + 1}`),
      order: idx + 1,
      title: (s.title || `步骤 ${idx + 1}`).trim(),
      instruction: (s.instruction || '按实验室常规要求完成本步骤操作。').trim(),
      caution: s.caution?.trim() || undefined,
      photoRequired: Boolean(s.photoRequired),
      photoPrompt: s.photoRequired
        ? (s.photoPrompt || '请拍摄本步骤关键操作状态或样品编号留档。').trim()
        : undefined,
      completed: false,
      rawNotes: [],
      photos: [],
    }));

    return {
      title: (parsed.title || rawTitle).trim(),
      category: (parsed.category || '生物湿实验').trim(),
      purpose: (parsed.purpose || `完成「${rawTitle}」并记录关键过程与结果。`).trim(),
      source: 'ai',
      steps,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const fallback = buildMockPlan(rawTitle, verbalContext);
    return {
      ...fallback,
      fallbackReason: `真实 AI 调用失败，已自动切换为本地模板：${reason}`,
    };
  }
}

export function createExperimentFromSop(
  sop: PersonalSop,
  projectId?: string
): Experiment {
  const now = new Date().toISOString();
  return {
    id: createId('exp'),
    projectId,
    sourceSopId: sop.id,
    rawTitle: sop.name,
    title: `${sop.name}（v${sop.version}）`,
    category: sop.category,
    purpose: sop.summary,
    verbalContext:
      sop.keyParameters.length > 0 || sop.pitfalls.length > 0
        ? [
            sop.keyParameters.length > 0
              ? `【沉淀参数】${sop.keyParameters.join('；')}`
              : '',
            sop.pitfalls.length > 0
              ? `【历史避坑】${sop.pitfalls.join('；')}`
              : '',
          ]
            .filter(Boolean)
            .join('\n')
        : undefined,
    planSource: 'sop',
    status: 'in_progress',
    createdAt: now,
    updatedAt: now,
    steps: sop.steps.map((s, idx) => ({
      id: createId(`step_${idx + 1}`),
      order: idx + 1,
      title: s.title,
      instruction: s.instruction,
      caution: s.caution,
      photoRequired: s.photoRequired,
      photoPrompt: s.photoPrompt,
      durationMinutes: s.durationMinutes,
      completed: false,
      rawNotes: [],
      photos: [],
    })),
  };
}
