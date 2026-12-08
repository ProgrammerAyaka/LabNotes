import { createId } from '../storage/storage';
import {
  AISettings,
  Experiment,
  ExperimentStep,
  PersonalSop,
  PhotoDiagnosis,
  SopRecipe,
  SopStepTemplate,
  StepPhoto,
  StructuredReport,
} from '../types/lab';

export interface GeneratedPlanResult {
  title: string;
  category: string;
  purpose: string;
  source: 'ai' | 'mock';
  steps: ExperimentStep[];
  fallbackReason?: string;
}

export interface PhotoCaptionResult {
  caption: string;
  refinedStepNote?: string;
  source: 'vision' | 'context' | 'mock';
  fallbackReason?: string;
}

export interface ReportGenerationResult {
  report: StructuredReport;
  fallbackReason?: string;
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

function canUseRealAI(settings: AISettings): boolean {
  return (
    !settings.useMockMode &&
    Boolean(settings.apiKey.trim()) &&
    Boolean(settings.baseUrl.trim()) &&
    Boolean(settings.model.trim())
  );
}

function stripThinkTags(text: string): string {
  // 移除思考模型可能输出的 <think>...</think> 推理块
  let result = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  // 若思考块被截断未闭合但后面没有内容，保留原样以便给出更清晰的截断报错
  if (/^<think>/i.test(result) && !/<\/think>/i.test(result)) {
    return result;
  }
  return result;
}

function tryParseJsonCandidate<T>(candidate: string): T | null {
  const trimmed = candidate.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    // 尝试清理常见的尾逗号问题
    const withoutTrailingCommas = trimmed.replace(/,\s*([}\]])/g, '$1');
    try {
      return JSON.parse(withoutTrailingCommas) as T;
    } catch {
      return null;
    }
  }
}

function extractBalancedJsonCandidates(text: string): string[] {
  const candidates: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}') {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && start >= 0) {
          candidates.push(text.slice(start, i + 1));
          start = -1;
        }
      }
    }
  }

  return candidates;
}

function extractJsonObject<T>(rawText: string, finishReason?: string): T {
  const stripped = stripThinkTags(rawText);
  if (!stripped) {
    throw new Error(
      finishReason === 'length'
        ? '模型输出达到长度上限且正文为空（可能推理过程耗尽了 max_tokens）'
        : '模型返回正文为空'
    );
  }

  // 1. 直接尝试解析去除首尾代码围栏后的内容
  const fenceCleaned = stripped
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const direct = tryParseJsonCandidate<T>(fenceCleaned);
  if (direct !== null) return direct;

  // 2. 尝试提取所有 ```json ... ``` 或 ``` ... ``` 代码块（优先靠后的块）
  const fencedMatches = Array.from(
    stripped.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)
  ).reverse();
  for (const match of fencedMatches) {
    const parsed = tryParseJsonCandidate<T>(match[1] ?? '');
    if (parsed !== null) return parsed;
  }

  // 3. 使用引号感知的括号匹配提取所有完整顶层 JSON 对象（按长度降序优先）
  const balanced = extractBalancedJsonCandidates(stripped).sort(
    (a, b) => b.length - a.length
  );
  for (const candidate of balanced) {
    const parsed = tryParseJsonCandidate<T>(candidate);
    if (parsed !== null) return parsed;
  }

  // 4. 给出可读的诊断信息，便于定位截断或非 JSON 输出
  const preview = stripped.replace(/\s+/g, ' ').slice(0, 140);
  if (finishReason === 'length') {
    throw new Error(`模型输出被截断（finish_reason=length），JSON 未完整闭合。片段：${preview}`);
  }
  throw new Error(`模型返回内容无法解析为完整 JSON（片段：${preview}）`);
}

interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content:
    | string
    | Array<
        | { type: 'text'; text: string }
        | { type: 'image_url'; image_url: { url: string } }
      >;
}

interface ChatCompletionResult {
  content: string;
  finishReason?: string;
}

interface OpenAICompatResponse {
  choices?: Array<{
    finish_reason?: string;
    message?: {
      content?: string | Array<{ text?: string }>;
      reasoning_content?: string;
    };
    delta?: {
      content?: string;
    };
  }>;
  error?: { message?: string };
  message?: string;
}

function parseSseFallback(responseText: string): ChatCompletionResult | null {
  const lines = responseText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith('data:'));

  if (lines.length === 0) return null;

  let merged = '';
  let lastFinishReason: string | undefined;
  for (const line of lines) {
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      const chunk = JSON.parse(payload) as OpenAICompatResponse;
      const choice = chunk.choices?.[0];
      if (choice?.delta?.content) {
        merged += choice.delta.content;
      } else if (typeof choice?.message?.content === 'string') {
        merged += choice.message.content;
      }
      if (choice?.finish_reason) {
        lastFinishReason = choice.finish_reason;
      }
    } catch {
      // ignore malformed SSE chunk
    }
  }

  if (!merged) return null;
  return { content: merged, finishReason: lastFinishReason };
}

async function callChatCompletionDetailed(
  settings: AISettings,
  messages: ChatMessage[],
  options?: {
    modelOverride?: string;
    temperature?: number;
    maxTokens?: number;
    preferNoThinking?: boolean;
  }
): Promise<ChatCompletionResult> {
  const baseUrl = normalizeBaseUrl(settings.baseUrl);
  const endpoint = `${baseUrl}/chat/completions`;
  const model = options?.modelOverride?.trim() || settings.model.trim();
  const isDashScope = /aliyuncs\.com/i.test(baseUrl);

  const sendRequest = async (includeDisableThinking: boolean) => {
    const body: Record<string, unknown> = {
      model,
      messages,
      stream: false,
      temperature: options?.temperature ?? 0.3,
    };

    const configuredMax = Number.parseInt((settings.maxTokens || '').trim(), 10);
    if (Number.isFinite(configuredMax) && configuredMax > 0) {
      body.max_tokens = configuredMax;
    } else if (options?.maxTokens && options.maxTokens > 0) {
      body.max_tokens = options.maxTokens;
    }

    if (includeDisableThinking) {
      body.enable_thinking = false;
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.apiKey.trim()}`,
      },
      body: JSON.stringify(body),
    });

    const responseText = await response.text();
    return { response, responseText };
  };

  let { response, responseText } = await sendRequest(
    Boolean(isDashScope && options?.preferNoThinking)
  );

  // 若服务端不接受 enable_thinking 参数，自动去掉后重试一次
  if (
    !response.ok &&
    response.status === 400 &&
    isDashScope &&
    options?.preferNoThinking &&
    /enable_thinking|unknown|unrecognized|extra|invalid/i.test(responseText)
  ) {
    ({ response, responseText } = await sendRequest(false));
  }

  if (!response.ok) {
    let detail = responseText.slice(0, 240);
    try {
      const errJson = JSON.parse(responseText) as OpenAICompatResponse;
      detail = errJson?.error?.message || errJson?.message || detail;
    } catch {
      // keep raw slice
    }
    throw new Error(`HTTP ${response.status}: ${detail}`);
  }

  if (!responseText.trim()) {
    throw new Error(
      `接口返回 HTTP ${response.status} 但响应体为空（请检查 Base URL 是否正确）`
    );
  }

  let data: OpenAICompatResponse;
  try {
    data = JSON.parse(responseText) as OpenAICompatResponse;
  } catch {
    // 某些代理即使指定 stream:false 也可能返回 SSE 流，这里做兼容解析
    const sse = parseSseFallback(responseText);
    if (sse) return sse;
    throw new Error(
      `接口返回的不是标准 JSON（HTTP ${response.status}，片段：${responseText.trim().slice(0, 140)}）`
    );
  }

  const choice = data.choices?.[0];
  const finishReason = choice?.finish_reason;
  const content = choice?.message?.content;

  if (typeof content === 'string') {
    if (!content.trim() && choice?.message?.reasoning_content) {
      throw new Error(
        `模型仅输出了思考过程而正文为空（finish_reason=${finishReason || 'unknown'}），建议检查模型或重试`
      );
    }
    return { content, finishReason };
  }
  if (Array.isArray(content)) {
    return {
      content: content.map((part) => part.text ?? '').join('\n'),
      finishReason,
    };
  }
  throw new Error('模型返回为空（choices[0].message.content 缺失）');
}

async function callChatCompletion(
  settings: AISettings,
  messages: ChatMessage[],
  options?: {
    modelOverride?: string;
    temperature?: number;
    maxTokens?: number;
    preferNoThinking?: boolean;
  }
): Promise<string> {
  const res = await callChatCompletionDetailed(settings, messages, options);
  return res.content;
}

export async function testAIConnection(
  settings: AISettings
): Promise<{ ok: boolean; message: string }> {
  if (!settings.apiKey.trim()) {
    return { ok: false, message: '请先填写 API Key' };
  }
  if (!settings.baseUrl.trim() || !settings.model.trim()) {
    return { ok: false, message: '请填写完整的接口地址（Base URL）和模型名称' };
  }

  try {
    const reply = await callChatCompletion(
      settings,
      [{ role: 'user', content: '连接测试：请仅回复“连接成功”四个字。' }],
      { temperature: 0, preferNoThinking: true }
    );
    const cleaned = stripThinkTags(reply).trim();
    return {
      ok: true,
      message: `接口连通正常（模型 ${settings.model} 回复：${cleaned.slice(0, 40) || 'OK'}）`,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return { ok: false, message: `连接失败：${msg}` };
  }
}

// ============================================================================
// P0-1: 模糊标题 -> AI 生成核心步骤与必拍照片打卡点
// ============================================================================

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

export async function extractSopContextFromImage(
  base64Image: string,
  mimeType: string | undefined,
  settings: AISettings
): Promise<SopImageExtractResult> {
  if (!canUseRealAI(settings)) {
    return {
      suggestedTitle: '',
      extractedText:
        '【演示模式识别结果】已扫描照片中的实验笔记/SOP：\n- 关键条件：请结合照片核对试剂浓度、体积、温度及时间参数\n- 备注：连接真实 AI 模型后将自动精准提取图片中的全部手写或打印 SOP 细节。',
      source: 'mock',
    };
  }

  const cleanBase64 = base64Image
    .replace(/^data:[^;]+;base64,/i, '')
    .replace(/\s+/g, '');
  const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
  const safeMime =
    mimeType && allowedMimes.includes(mimeType.toLowerCase())
      ? mimeType.toLowerCase()
      : 'image/jpeg';

  const configuredVision = settings.visionModel.trim();
  const primaryModel = settings.model.trim();
  const candidateModels =
    configuredVision && configuredVision !== primaryModel
      ? [configuredVision, primaryModel]
      : [primaryModel];

  const systemPrompt = [
    '你是生物实验室 SOP 与手写笔记识别助手。学生拍摄了师兄师姐写下的实验注意事项、白板记录、打印版 Protocol 或试剂配方照片。',
    '请仔细阅读图片中的全部文字、数字、配方比例、体积、温度、时间、泳道/管号安排和注意事项，严格返回 JSON 对象：',
    '{',
    '  "suggestedTitle": "如果图片里有明确实验主题，提炼一个简洁中文标题；否则为空字符串",',
    '  "extractedText": "整理后的清晰中文要点（保留所有具体数值、试剂名、顺序和提醒，分条换行，不要遗漏细节，也不要编造图片中没有的内容）"',
    '}',
  ].join('\n');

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
              {
                type: 'image_url',
                image_url: { url: `data:${safeMime};base64,${cleanBase64}` },
              },
              {
                type: 'text',
                text: '请提取这张照片中的所有实验步骤、参数、配方、样品顺序或注意事项。',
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
    '学生只会输入一个模糊的实验标题（以及可能从师兄师姐那里听来或拍照识别的 SOP/零碎补充）。如果提供了所属大项目及近期实验进展，请顺着项目上下文衔接规划今日步骤。',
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
      ? `师兄师姐口头交代 / 拍照识别的 SOP 与零碎补充：\n${verbalContext.trim()}`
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

// ============================================================================
// P0-2: 拍照 + 碎字备注 -> 绑定步骤并生成规范图注与实验描述
// ============================================================================

interface RawCaptionPayload {
  caption?: string;
  refinedStepNote?: string;
}

export async function generatePhotoCaption(
  experiment: Experiment,
  step: ExperimentStep,
  userNote: string,
  base64Image: string | undefined,
  mimeType: string | undefined,
  settings: AISettings
): Promise<PhotoCaptionResult> {
  const existingFragments = step.rawNotes.map((n) => n.rawText).join('；');
  const combinedNote = [existingFragments, userNote.trim()]
    .filter(Boolean)
    .join('；');

  if (!canUseRealAI(settings)) {
    return buildMockPhotoCaption(experiment, step, combinedNote);
  }

  const systemPrompt = [
    '你是生物实验记录助手。请根据实验上下文、当前步骤、用户随手记录的碎片文字（以及照片图像，如有），生成规范、简洁、可追溯的实验图注，并顺带将本步骤碎片信息润色为标准实验记录描述。',
    '请严格返回 JSON 对象：',
    '{',
    '  "caption": "规范的中文图注（包含主体、对应步骤、样品/泳道/条件等关键信息，40-90字）",',
    '  "refinedStepNote": "规范的本步骤实验记录描述（去除口语碎片，保留全部具体参数与观察现象）"',
    '}',
  ].join('\n');

  const textContext = [
    `实验名称：${experiment.title}`,
    `当前步骤（第 ${step.order} 步）：${step.title}`,
    `步骤说明：${step.instruction}`,
    step.photoPrompt ? `本步拍照指引：${step.photoPrompt}` : '',
    combinedNote
      ? `学生在实验台前记录的碎字/语音备注：${combinedNote}`
      : '学生暂未填写额外碎字备注。',
  ]
    .filter(Boolean)
    .join('\n');

  // 如果有图像 base64，优先用视觉模型（若未单独填 visionModel，则直接用主模型识图）
  if (base64Image) {
    const cleanBase64 = base64Image
      .replace(/^data:[^;]+;base64,/i, '')
      .replace(/\s+/g, '');
    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
    const safeMime =
      mimeType && allowedMimes.includes(mimeType.toLowerCase())
        ? mimeType.toLowerCase()
        : 'image/jpeg';

    const configuredVision = settings.visionModel.trim();
    const primaryModel = settings.model.trim();
    const candidateVisionModels =
      configuredVision && configuredVision !== primaryModel
        ? [configuredVision, primaryModel]
        : [primaryModel];

    let lastVisionError: unknown = null;
    let failedModelName = candidateVisionModels[0];

    for (const targetModel of candidateVisionModels) {
      failedModelName = targetModel;
      try {
        const { content: raw, finishReason } = await callChatCompletionDetailed(
          settings,
          [
            { role: 'system', content: systemPrompt },
            {
              role: 'user',
              content: [
                {
                  type: 'image_url',
                  image_url: { url: `data:${safeMime};base64,${cleanBase64}` },
                },
                { type: 'text', text: textContext },
              ],
            },
          ],
          {
            modelOverride: targetModel,
            temperature: 0.25,
            preferNoThinking: true,
          }
        );

        const parsed = extractJsonObject<RawCaptionPayload>(raw, finishReason);
        return {
          caption:
            parsed.caption?.trim() ||
            `${step.title}过程/结果照片留档${combinedNote ? `（${combinedNote}）` : ''}。`,
          refinedStepNote: parsed.refinedStepNote?.trim(),
          source: 'vision',
        };
      } catch (err) {
        lastVisionError = err;
      }
    }

    // 所有候选视觉模型均失败时，降级为基于上下文与碎字生成图注，并把真实报错完整呈现出来
    try {
      const { content: raw, finishReason } = await callChatCompletionDetailed(
        settings,
        [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: `${textContext}\n（提示：本次未附带图像，请仅依据上述步骤上下文和学生备注撰写严谨图注，不要编造未提及的视觉细节。）`,
          },
        ],
        { temperature: 0.25, preferNoThinking: true }
      );
      const parsed = extractJsonObject<RawCaptionPayload>(raw, finishReason);
      const vErr =
        lastVisionError instanceof Error
          ? lastVisionError.message
          : String(lastVisionError);
      return {
        caption:
          parsed.caption?.trim() ||
          `${step.title}留档照片${combinedNote ? `：${combinedNote}` : ''}。`,
        refinedStepNote: parsed.refinedStepNote?.trim(),
        source: 'context',
        fallbackReason: `视觉识图调用失败（模型 ${failedModelName}，原报错：${vErr.slice(0, 220)}）。已自动降级为结合步骤与文字备注生成图注。`,
      };
    } catch (textError) {
      const msg = textError instanceof Error ? textError.message : String(textError);
      return {
        ...buildMockPhotoCaption(experiment, step, combinedNote),
        fallbackReason: `AI 图注生成失败，已用本地规则补全：${msg}`,
      };
    }
  }

  // 无图像 base64 时直接用上下文生成
  try {
    const { content: raw, finishReason } = await callChatCompletionDetailed(
      settings,
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: textContext },
      ],
      { temperature: 0.25, preferNoThinking: true }
    );
    const parsed = extractJsonObject<RawCaptionPayload>(raw, finishReason);
    return {
      caption:
        parsed.caption?.trim() ||
        `${step.title}留档照片${combinedNote ? `：${combinedNote}` : ''}。`,
      refinedStepNote: parsed.refinedStepNote?.trim(),
      source: 'context',
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return {
      ...buildMockPhotoCaption(experiment, step, combinedNote),
      fallbackReason: `AI 图注生成失败，已用本地规则补全：${msg}`,
    };
  }
}

export async function refineStepDescription(
  experiment: Experiment,
  step: ExperimentStep,
  settings: AISettings
): Promise<{ refined: string; source: 'ai' | 'mock'; fallbackReason?: string }> {
  const fragments = step.rawNotes.map((n) => n.rawText.trim()).filter(Boolean);
  if (fragments.length === 0 && step.photos.length === 0) {
    return {
      refined: `已按计划完成「${step.title}」，操作过程无明显异常。`,
      source: 'mock',
    };
  }

  if (!canUseRealAI(settings)) {
    return {
      refined: buildMockRefinedStep(step, fragments),
      source: 'mock',
    };
  }

  const prompt = [
    `实验名称：${experiment.title}`,
    `当前步骤（第 ${step.order} 步）：${step.title}`,
    `预设指引：${step.instruction}`,
    `学生在台前记录的碎字/语音转文字：\n- ${fragments.join('\n- ') || '（无文字备注）'}`,
    step.photos.length > 0
      ? `本步骤已拍照片图注：\n- ${step.photos.map((p) => p.caption).join('\n- ')}`
      : '',
    '请将这些零散记录整理成 1-2 句规范、客观、可复现的中文实验记录正文（直接输出纯文本，不要标题和多余解释，不要编造不存在的参数）。',
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const reply = await callChatCompletion(
      settings,
      [
        {
          role: 'system',
          content:
            '你是生物实验记录润色专家，擅长将学生在实验台前写下的碎片化文字整理为专业、严谨、客观的实验记录句子。',
        },
        { role: 'user', content: prompt },
      ],
      { temperature: 0.2, preferNoThinking: true }
    );
    return { refined: stripThinkTags(reply).trim(), source: 'ai' };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return {
      refined: buildMockRefinedStep(step, fragments),
      source: 'mock',
      fallbackReason: `AI 润色失败，已本地整理：${msg}`,
    };
  }
}

// ============================================================================
// P0-3: 实验结束 -> AI 一键生成标准结构化实验报告并存档
// ============================================================================

interface RawReportPayload {
  purpose?: string;
  procedureSummary?: string;
  resultsOverview?: string;
  anomaliesAndNotes?: string;
  nextSteps?: string;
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

// ============================================================================
// 本地演示模式（Mock）引擎 —— 无需 API Key 即可完整体验生物湿实验流程
// ============================================================================

function buildMockPlan(rawTitle: string, verbalContext: string): GeneratedPlanResult {
  const lower = `${rawTitle} ${verbalContext}`.toLowerCase();
  const contextTip = verbalContext.trim()
    ? `（已结合你的补充：${verbalContext.trim()}）`
    : '';

  if (
    lower.includes('蛋白') ||
    lower.includes('sds') ||
    lower.includes('page') ||
    lower.includes('wb') ||
    lower.includes('western') ||
    lower.includes('跑胶')
  ) {
    return {
      title: `SDS-PAGE 蛋白凝胶电泳（${rawTitle.trim()}）`,
      category: '蛋白分析',
      purpose: `通过 SDS-PAGE 按分子量分离目标蛋白样品，验证样品表达/纯度并留存清晰泳道图谱${contextTip}。`,
      source: 'mock',
      steps: [
        {
          id: createId('step_1'),
          order: 1,
          title: '样品变性与上样顺序规划',
          instruction:
            '按比例加入上样缓冲液（Loading Buffer）并 95–100°C 金属浴加热 5–10 分钟，离心瞬离后确定 1 号至末号泳道的上样顺序。',
          caution: '新手最容易忘记记下每个孔加的是哪个管子，上样前一定先排好 EP 管顺序！',
          photoRequired: true,
          photoPrompt: '拍一张按泳道顺序排好的离心管照片（露出管盖编号），作为后续标注泳道的铁证。',
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_2'),
          order: 2,
          title: '装胶、加电泳液并检查漏液',
          instruction:
            '将预制胶或自制胶固定在电泳槽内，内槽倒满新鲜电泳液，静止观察 1 分钟确认内槽液面不下降后再加外槽液。',
          caution: '切记先拔梳子再轻轻吹洗加样孔，动作太猛会把孔壁吹歪。',
          photoRequired: false,
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_3'),
          order: 3,
          title: '依次加入 Marker 与蛋白样品',
          instruction:
            '移液枪头垂直伸入加样孔中上部，缓慢均匀推液，避免气泡冲出样品；空白孔可补等体积 1× Loading Buffer 防止跑偏。',
          caution: '每换一个样品必须更换枪头，并在碎字备注里记下实际每孔上样体积（如 10 μL）。',
          photoRequired: false,
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_4'),
          order: 4,
          title: '恒压电泳（浓缩胶 → 分离胶）',
          instruction:
            '先用 80 V 跑至溴酚蓝进入分离胶并压成一条细线（约 20–30 min），再调至 120 V 跑至溴酚蓝接近胶底。',
          caution: '通电后立刻观察电极丝是否有细密气泡，确认正负极没接反！',
          photoRequired: true,
          photoPrompt: '记录电泳仪电压/电流显示或预染 Marker 分离状态，确认电泳正常进行。',
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_5'),
          order: 5,
          title: '撬胶、染色与脱色',
          instruction:
            '切去浓缩胶并在胶右上角切一个小斜角标记方向，放入考马斯亮蓝染色液摇床染色，随后用脱色液脱色至背景清澈。',
          caution: '一定要切角标记泳道 1 的方向，否则脱色后正反面会彻底分不清！',
          photoRequired: false,
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_6'),
          order: 6,
          title: '凝胶成像与结果留档',
          instruction:
            '将脱色完成的蛋白胶平整放置于白光透射台或凝胶成像仪中，去除表面气泡后拍摄清晰正视图。',
          caution: '尽量正对胶面垂直拍摄，避免反光遮挡目标分子量区域。',
          photoRequired: true,
          photoPrompt: '必拍最终蛋白胶全图！拍摄时顺手用语音/碎字报出：1泳道Marker、其余泳道对应样品名。',
          completed: false,
          rawNotes: [],
          photos: [],
        },
      ],
    };
  }

  if (
    lower.includes('pcr') ||
    lower.includes('琼脂糖') ||
    lower.includes('dna') ||
    lower.includes('核酸')
  ) {
    return {
      title: `PCR 扩增与琼脂糖凝胶电泳（${rawTitle.trim()}）`,
      category: '分子克隆',
      purpose: `对目标基因片段进行 PCR 扩增，并通过琼脂糖凝胶电泳检验条带大小与特异性${contextTip}。`,
      source: 'mock',
      steps: [
        {
          id: createId('step_1'),
          order: 1,
          title: '冰上配制 PCR 反应体系',
          instruction:
            '按配方依次加入 ddH2O、Buffer/MasterMix、上下游引物、模板 DNA 与聚合酶，轻弹混匀并短暂离心至管底。',
          caution: '务必保留一个不加模板的阴性对照（NTC），防止污染查不出来。',
          photoRequired: false,
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_2'),
          order: 2,
          title: '上机设置退火温度与循环数',
          instruction:
            '将 PCR 管放入 PCR 仪，核对预变性、退火温度（Tm）与延伸时间，并确认热盖温度已开启。',
          caution: '延伸时间通常按 1 kb / 30–60 秒估算（视酶说明书而定），别设太短。',
          photoRequired: true,
          photoPrompt: '拍摄 PCR 仪屏幕上的完整程序参数（变性/退火温度、延伸时间与循环数）留档。',
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_3'),
          order: 3,
          title: '配制 1% 琼脂糖凝胶并倒胶',
          instruction:
            '称取琼脂糖加入 1× TAE 缓冲液微波加热至完全透明，稍凉至约 55°C 后加入核酸染料混匀，倒入制胶槽插好梳子。',
          caution: '液面不能太烫时加染料，倒胶时用枪头把气泡赶到边缘。',
          photoRequired: false,
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_4'),
          order: 4,
          title: '点样与琼脂糖电泳',
          instruction:
            '放入电泳槽，1 号孔加 DNA Marker，其余孔依次加入 PCR 产物，120 V 电泳 20–30 分钟。',
          caution: '记清楚 Marker 型号（如 DL2000 还是 DL5000）以及每个孔的样品编号。',
          photoRequired: false,
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_5'),
          order: 5,
          title: '紫外/蓝光凝胶成像留档',
          instruction:
            '将胶移入凝胶成像系统曝光成像，核对目的条带大小是否与预期一致、阴性对照是否干净。',
          caution: '紫外操作注意防护，拍摄完尽快保存清晰高对比度图像。',
          photoRequired: true,
          photoPrompt: '必拍凝胶成像结果图，并在备注中写明 Marker 规格及从左到右各泳道样品名称。',
          completed: false,
          rawNotes: [],
          photos: [],
        },
      ],
    };
  }

  if (lower.includes('细胞') || lower.includes('传代') || lower.includes('复苏')) {
    return {
      title: `细胞状态检查与传代培养（${rawTitle.trim()}）`,
      category: '细胞培养',
      purpose: `在无菌条件下评估细胞汇合度与形态状态，完成消化传代以维持良好对数生长期${contextTip}。`,
      source: 'mock',
      steps: [
        {
          id: createId('step_1'),
          order: 1,
          title: '显微镜观察传代前细胞状态',
          instruction:
            '在倒置显微镜下检查细胞汇合度（通常 80%–90% 适合传代）、贴壁形态以及培养基是否浑浊污染。',
          caution: '培养基发黄但清澈多为代谢产酸，若发浑有黑点需警惕细菌污染。',
          photoRequired: true,
          photoPrompt: '用手机对准目镜或用显微成像拍摄传代前细胞密度与形态图，记录大概汇合度（如 85%）。',
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_2'),
          order: 2,
          title: '超净台无菌准备与试剂预温',
          instruction:
            '紫外照射超净台后通风，75% 酒精擦拭台面与双手；提前将 PBS、完全培养基和胰酶预温至 37°C。',
          caution: '进入超净台的每个瓶子外壁都要喷酒精擦拭，动作避开瓶口正上方。',
          photoRequired: false,
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_3'),
          order: 3,
          title: 'PBS 润洗与胰酶消化',
          instruction:
            '弃去旧培养基，沿皿壁轻缓加入 PBS 润洗 1–2 次后吸弃，加入适量胰酶放入培养箱消化 1–3 分钟。',
          caution: '不同细胞耐受胰酶时间差异很大，看到细胞变圆、轻拍即可脱落就立刻终止！',
          photoRequired: false,
          completed: false,
          rawNotes: [],
          photos: [],
        },
        {
          id: createId('step_4'),
          order: 4,
          title: '终止消化、离心与重悬分瓶',
          instruction:
            '加入含血清完全培养基终止消化，轻柔吹打成单细胞悬液，离心去上清后按比例（如 1:3）接种至新培养皿并标记名称、代次与日期。',
          caution: '吹打尽量避免产生大量气泡，培养皿侧面和盖子都写上细胞名+代次+日期。',
          photoRequired: true,
          photoPrompt: '拍摄写好标记的新培养皿/培养瓶，或拍摄传代后刚铺板的均匀分布显微图。',
          completed: false,
          rawNotes: [],
          photos: [],
        },
      ],
    };
  }

  return {
    title: `${rawTitle.trim()} 实验执行计划`,
    category: '生物湿实验',
    purpose: `规范完成「${rawTitle.trim()}」实验操作，确保关键过程与结果均有图文留档${contextTip}。`,
    source: 'mock',
    steps: [
      {
        id: createId('step_1'),
        order: 1,
        title: '实验台准备、试剂核对与样品编号',
        instruction:
          '核对所需试剂名称、浓度与有效期，提前给所有离心管/耗材清晰编号，避免操作中途拿混。',
        caution: '新手最容易省掉提前贴标签的步骤，强烈建议先编号再加样。',
        photoRequired: true,
        photoPrompt: '拍摄排好顺序的样品管及关键试剂瓶标签，留存批号与分组对应关系。',
        completed: false,
        rawNotes: [],
        photos: [],
      },
      {
        id: createId('step_2'),
        order: 2,
        title: '体系配制与样品处理',
        instruction:
          '按照实验室常规顺序依次加样与混匀，随时在下方碎字区记下实际加入体积、时间或师兄调整的参数。',
        caution: '每步加样后及时换枪头，若有体积或时间偏差务必立刻随手记一笔。',
        photoRequired: false,
        completed: false,
        rawNotes: [],
        photos: [],
      },
      {
        id: createId('step_3'),
        order: 3,
        title: '核心反应 / 孵育 / 仪器运行',
        instruction:
          '将处理好的样品置于对应设备（金属浴、摇床、离心机或电泳仪等），核对温度、转速与时长设置。',
        caution: '离心机放管前务必对称配平，确认转速单位是 rpm 还是 rcf (×g)。',
        photoRequired: true,
        photoPrompt: '拍摄仪器参数面板或中间反应现象（颜色变化、沉淀状态等）留档。',
        completed: false,
        rawNotes: [],
        photos: [],
      },
      {
        id: createId('step_4'),
        order: 4,
        title: '结果检测与最终现象采集',
        instruction:
          '完成终点检测或观察，记录实验现象，并与预期结果或对照组进行初步比对。',
        caution: '无论结果成功与否都要拍图留存，异常图对下次排错极有价值。',
        photoRequired: true,
        photoPrompt: '必拍最终实验结果全貌图，并补充说明对照组与实验组的位置对应关系。',
        completed: false,
        rawNotes: [],
        photos: [],
      },
      {
        id: createId('step_5'),
        order: 5,
        title: '样品保存与台面清理',
        instruction:
          '将剩余样品妥善标记后放回 4°C / -20°C / -80°C 冰箱，归位移液枪并清理生物垃圾。',
        caution: '在备注中写一句“样品存放位置（如 2号冰箱第3层）”，防止一周后找不到。',
        photoRequired: false,
        completed: false,
        rawNotes: [],
        photos: [],
      },
    ],
  };
}

function buildMockPhotoCaption(
  experiment: Experiment,
  step: ExperimentStep,
  combinedNote: string
): PhotoCaptionResult {
  const cleanNote = combinedNote.trim();
  const caption = cleanNote
    ? `【${step.title}】${experiment.title}过程留档图。现场记录：${cleanNote}。`
    : `【${step.title}】${experiment.title}关键打卡点留档图（对应指引：${step.photoPrompt || '记录当前步骤实际状态'}）。`;

  const refinedStepNote = cleanNote
    ? `在「${step.title}」步骤中完成操作并拍照留档，现场实测/备注信息为：${cleanNote}。`
    : `已完成「${step.title}」并拍摄关键状态照片归档。`;

  return {
    caption,
    refinedStepNote,
    source: 'mock',
  };
}

function buildMockRefinedStep(step: ExperimentStep, fragments: string[]): string {
  const joined = fragments.join('；');
  const photoSuffix =
    step.photos.length > 0 ? `本步骤共采集实验照片 ${step.photos.length} 张用于结果溯源。` : '';
  if (!joined) {
    return `已执行「${step.title}」。${photoSuffix}`;
  }
  return `在「${step.title}」步骤中，按流程操作并记录实际细节：${joined}。${photoSuffix}`;
}

function buildMockReport(experiment: Experiment): StructuredReport {
  const completedSteps = experiment.steps.filter((s) => s.completed);
  const uncompletedSteps = experiment.steps.filter((s) => !s.completed);
  const missingPhotoSteps = experiment.steps.filter(
    (s) => s.photoRequired && s.photos.length === 0
  );
  const allPhotos = experiment.steps.flatMap((s) =>
    s.photos.map((p) => ({ stepTitle: s.title, stepOrder: s.order, photo: p }))
  );

  const procedureLines = experiment.steps.map((s) => {
    const desc =
      s.aiRefinedDescription ||
      s.rawNotes.map((n) => n.rawText).join('；') ||
      (s.completed ? '按预设指引完成操作。' : '未标记完成。');
    return `${s.order}. ${s.title}（${s.completed ? '已完成' : '未完成'}）：${desc}`;
  });

  const resultsOverview =
    allPhotos.length > 0
      ? `本次实验共采集并绑定了 ${allPhotos.length} 张关键过程/结果照片：\n` +
        allPhotos
          .map(
            (item, idx) =>
              `• 图 ${idx + 1}（第 ${item.stepOrder} 步·${item.stepTitle}）：${item.photo.caption}`
          )
          .join('\n')
      : '本次实验未上传过程或结果照片，建议下次至少在标有「必拍打卡点」的步骤留存图像证据。';

  const anomalyParts: string[] = [];
  if (uncompletedSteps.length > 0) {
    anomalyParts.push(
      `以下 ${uncompletedSteps.length} 个步骤未勾选完成：${uncompletedSteps.map((s) => `第${s.order}步「${s.title}」`).join('、')}。`
    );
  }
  if (missingPhotoSteps.length > 0) {
    anomalyParts.push(
      `以下必拍打卡点暂缺照片：${missingPhotoSteps.map((s) => `第${s.order}步「${s.title}」`).join('、')}。`
    );
  }
  const anomalyKeywords = ['气泡', '漏', '异常', '偏', '拖尾', '污染', '晚', '忘', '少', '没'];
  const flaggedNotes = experiment.steps
    .flatMap((s) =>
      s.rawNotes
        .filter((n) => anomalyKeywords.some((kw) => n.rawText.includes(kw)))
        .map((n) => `第${s.order}步「${s.title}」备注提及：“${n.rawText}”`)
    );
  if (flaggedNotes.length > 0) {
    anomalyParts.push(`现场备注中检测到需关注的情况：\n• ${flaggedNotes.join('\n• ')}`);
  }

  const diagnosedAlerts = allPhotos
    .filter((item) => item.photo.diagnosis && item.photo.diagnosis.assessment !== 'normal')
    .map(
      (item) =>
        `第${item.stepOrder}步「${item.stepTitle}」照片质检：${item.photo.diagnosis!.summary}`
    );
  if (diagnosedAlerts.length > 0) {
    anomalyParts.push(`照片 AI 质检发现的异常：\n• ${diagnosedAlerts.join('\n• ')}`);
  }

  return {
    generatedAt: new Date().toISOString(),
    source: 'mock',
    purpose: experiment.purpose,
    procedureSummary: `本次实验共规划 ${experiment.steps.length} 步，实际勾选完成 ${completedSteps.length} 步：\n${procedureLines.join('\n')}`,
    resultsOverview,
    anomaliesAndNotes:
      anomalyParts.length > 0
        ? anomalyParts.join('\n')
        : '全流程按计划推进，所有必拍照片打卡点均已留档，未记录明显操作异常。',
    nextSteps:
      '1. 如需用于组会汇报，可核对下方每张图注中的泳道/样品编号是否准确。\n2. 可点击下方「沉淀到 SOP 技能库」，将本次实测参数与避坑经验固化为个人标准 SOP。',
  };
}

// ============================================================================
// P1-2: 实验结果照片 AI 质检与排错诊断
// ============================================================================

export interface PhotoDiagnosisResult {
  diagnosis: PhotoDiagnosis;
  fallbackReason?: string;
}

interface RawDiagnosisPayload {
  assessment?: string;
  summary?: string;
  observations?: string[];
  possibleCauses?: string[];
  suggestions?: string[];
}

function normalizeStringList(arr: unknown, fallback: string[]): string[] {
  if (!Array.isArray(arr)) return fallback;
  const cleaned = arr
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);
  return cleaned.length > 0 ? cleaned : fallback;
}

export async function diagnoseResultPhoto(
  experiment: Experiment,
  step: ExperimentStep,
  photo: StepPhoto,
  base64Image: string | undefined,
  mimeType: string | undefined,
  settings: AISettings
): Promise<PhotoDiagnosisResult> {
  if (!canUseRealAI(settings)) {
    return {
      diagnosis: buildMockDiagnosis(experiment, step, photo),
    };
  }

  const systemPrompt = [
    '你是经验丰富的分子生物学/蛋白质纯化/细胞实验质检与排错专家，专门帮生物实验新手分析实验结果照片（如 SDS-PAGE 蛋白胶、Western Blot、琼脂糖核酸电泳胶、细胞显微图、菌落平板、离心管沉淀/上清等）。',
    '请仔细观察照片中的真实视觉特征（如条带清晰度、是否拖尾/弥散/笑脸效应/空白无条带/杂带多/上样过载、背景染色、Marker 分离情况、细胞贴壁状态或污染迹象等），并结合实验背景给出严谨、客观、可落地的排查与改进建议。',
    '切记：不要编造图像里看不到的现象；如果照片较模糊或并非终点结果图，也请如实说明。',
    '请严格返回 JSON 对象：',
    '{',
    '  "assessment": "normal 或 warning 或 issue（normal=整体正常合格，warning=存在轻微瑕疵需留意，issue=存在明显异常需排查）",',
    '  "summary": "一句话核心质检结论（20-50字）",',
    '  "observations": ["观察到的关键图像特征1", "特征2"],',
    '  "possibleCauses": ["可能原因1（如一切正常则写正常依据）", "可能原因2"],',
    '  "suggestions": ["下次实验或下一步的具体排查/调整建议1", "建议2"]',
    '}',
  ].join('\n');

  const contextText = [
    `实验名称：${experiment.title}（分类：${experiment.category}）`,
    `当前步骤：第 ${step.order} 步「${step.title}」`,
    `步骤说明：${step.instruction}`,
    photo.caption ? `已有图注：${photo.caption}` : '',
    photo.userNote ? `学生现场碎字备注：${photo.userNote}` : '',
    step.rawNotes.length > 0
      ? `本步骤全部碎字记录：${step.rawNotes.map((n) => n.rawText).join('；')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');

  const parseDiag = (
    raw: string,
    finishReason: string | undefined,
    source: 'vision' | 'context'
  ): PhotoDiagnosis => {
    const parsed = extractJsonObject<RawDiagnosisPayload>(raw, finishReason);
    const rawLevel = (parsed.assessment || '').toLowerCase().trim();
    const assessment: PhotoDiagnosis['assessment'] =
      rawLevel === 'issue' || rawLevel === 'warning' || rawLevel === 'normal'
        ? rawLevel
        : 'warning';
    return {
      analyzedAt: new Date().toISOString(),
      source,
      assessment,
      summary:
        parsed.summary?.trim() || '已完成照片质量与实验现象初步评估，请查看下方要点。',
      observations: normalizeStringList(parsed.observations, [
        '已结合照片与当前实验步骤进行特征核查。',
      ]),
      possibleCauses: normalizeStringList(parsed.possibleCauses, [
        '未发现明确异常诱因，建议结合对照组继续确认。',
      ]),
      suggestions: normalizeStringList(parsed.suggestions, [
        '保留原图与泳道/样品编号记录，便于与下一次重复实验横向对比。',
      ]),
    };
  };

  if (base64Image) {
    const cleanBase64 = base64Image
      .replace(/^data:[^;]+;base64,/i, '')
      .replace(/\s+/g, '');
    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
    const safeMime =
      mimeType && allowedMimes.includes(mimeType.toLowerCase())
        ? mimeType.toLowerCase()
        : 'image/jpeg';

    const configuredVision = settings.visionModel.trim();
    const primaryModel = settings.model.trim();
    const candidateModels =
      configuredVision && configuredVision !== primaryModel
        ? [configuredVision, primaryModel]
        : [primaryModel];

    let lastErr: unknown = null;
    let failedModel = candidateModels[0];

    for (const model of candidateModels) {
      failedModel = model;
      try {
        const { content: raw, finishReason } = await callChatCompletionDetailed(
          settings,
          [
            { role: 'system', content: systemPrompt },
            {
              role: 'user',
              content: [
                {
                  type: 'image_url',
                  image_url: { url: `data:${safeMime};base64,${cleanBase64}` },
                },
                { type: 'text', text: contextText },
              ],
            },
          ],
          { modelOverride: model, temperature: 0.2, preferNoThinking: true }
        );
        return { diagnosis: parseDiag(raw, finishReason, 'vision') };
      } catch (err) {
        lastErr = err;
      }
    }

    const vErr = lastErr instanceof Error ? lastErr.message : String(lastErr);
    // 视觉失败时尝试文本上下文排错降级
    try {
      const { content: raw, finishReason } = await callChatCompletionDetailed(
        settings,
        [
          { role: 'system', content: systemPrompt },
          {
            role: 'user',
            content: `${contextText}\n（提示：本次图片未能送达视觉模型，请基于文字图注和现场碎字记录给出保守的排查建议。）`,
          },
        ],
        { temperature: 0.2, preferNoThinking: true }
      );
      return {
        diagnosis: parseDiag(raw, finishReason, 'context'),
        fallbackReason: `视觉诊断失败（模型 ${failedModel}：${vErr.slice(0, 180)}），已降级为结合文字备注给出排查建议。`,
      };
    } catch (textErr) {
      const msg = textErr instanceof Error ? textErr.message : String(textErr);
      return {
        diagnosis: buildMockDiagnosis(experiment, step, photo),
        fallbackReason: `AI 质检调用失败，已返回本地排查参考：${msg}`,
      };
    }
  }

  return {
    diagnosis: buildMockDiagnosis(experiment, step, photo),
    fallbackReason: '未能读取该照片的本地图像数据，已给出通用排查建议。',
  };
}

function buildMockDiagnosis(
  experiment: Experiment,
  step: ExperimentStep,
  photo: StepPhoto
): PhotoDiagnosis {
  const hay = `${experiment.title} ${step.title} ${photo.caption} ${photo.userNote ?? ''}`.toLowerCase();

  if (
    hay.includes('蛋白') ||
    hay.includes('sds') ||
    hay.includes('page') ||
    hay.includes('胶') ||
    hay.includes('wb')
  ) {
    return {
      analyzedAt: new Date().toISOString(),
      source: 'mock',
      assessment: 'warning',
      summary: '演示模式质检：泳道分离基本清晰，建议核查条带是否轻微拖尾与上样量是否偏高。',
      observations: [
        'Marker 与样品泳道整体迁移方向一致，未见明显反接电极导致的空白胶。',
        '高丰度样品泳道边缘易出现轻微拖尾或弥散（建议结合真实 AI 视觉模型精查原图）。',
      ],
      possibleCauses: [
        '样品总蛋白上样量偏高或 SDS-Loading Buffer 还原不充分（煮沸时间不足）。',
        '分离胶阶段电压偏高引起产热不均，易出现轻微“笑脸效应”或条带变宽。',
      ],
      suggestions: [
        '下次上样前先稀释样品或将单孔上样量控制在 10–20 μg，并在 95°C 金属浴充分变性 8–10 分钟。',
        '浓缩胶坚持 80 V 压成细线后再切 120 V，必要时将电泳槽置于冰浴中降温。',
      ],
    };
  }

  if (hay.includes('pcr') || hay.includes('琼脂糖') || hay.includes('dna')) {
    return {
      analyzedAt: new Date().toISOString(),
      source: 'mock',
      assessment: 'warning',
      summary: '演示模式质检：建议重点核对目的条带大小、阴性对照是否干净及引物二聚体。',
      observations: [
        '凝胶背景对比度良好，可清晰辨识泳道分布。',
        '底部若存在较亮小片段条带通常为引物二聚体（真实 AI 模式下将直接识图判读）。',
      ],
      possibleCauses: [
        '退火温度偏低或循环数过多易导致非特异性杂带。',
        '若目的条带偏暗，可能与模板量不足或延伸时间偏短有关。',
      ],
      suggestions: [
        '若出现杂带，尝试将退火温度梯度提高 2–4°C（Touchdown PCR 效果更佳）。',
        '确保阴性对照（NTC）泳道无条带，若有条带需更换 ddH2O 与引物分装。',
      ],
    };
  }

  return {
    analyzedAt: new Date().toISOString(),
    source: 'mock',
    assessment: 'normal',
    summary: '演示模式质检：当前过程/结果留档图像完整，建议开启真实 AI 模型获取精细图像诊断。',
    observations: [
      `照片已准确关联至第 ${step.order} 步「${step.title}」。`,
      '构图清晰可供复盘，连接真实多模态模型后可自动识别具体实验异常细节。',
    ],
    possibleCauses: ['当前为本地演示模式，未调用云端视觉推理。'],
    suggestions: [
      '确认照片中样品编号、对照组与实验组位置均在图注中写清。',
      '前往「AI 设置」启用真实模型后点击「重新诊断」，即可获得针对胶图/细胞的真实视觉排错。',
    ],
  };
}

// ============================================================================
// P1-1: 导入师兄师姐冗长文本或纸质 Protocol -> 拆解为结构化 SOP Skill
// ============================================================================

export interface ParsedSopResult {
  sopDraft: Omit<PersonalSop, 'id' | 'createdAt' | 'updatedAt'>;
  source: 'ai' | 'mock';
  fallbackReason?: string;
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

export async function parseProtocolToSop(
  rawText: string,
  base64Image: string | undefined,
  mimeType: string | undefined,
  settings: AISettings
): Promise<ParsedSopResult> {
  if (!canUseRealAI(settings)) {
    return {
      sopDraft: buildMockImportedSop(rawText),
      source: 'mock',
    };
  }

  const systemPrompt = [
    '你是生物实验室 Protocol 结构化专家，擅长把师兄师姐发来的冗长文本、试剂盒说明书或纸质 SOP 照片，精准拆解为新手一看就能照做的标准分步 SOP Skill。',
    SOP_JSON_SCHEMA_PROMPT,
  ].join('\n\n');

  const textPrompt = rawText.trim()
    ? `以下是师兄师姐发来的原始 Protocol / SOP 文本：\n\n${rawText.trim()}`
    : '请仔细阅读图片中的纸质/屏幕 SOP 或手写 Protocol，将其完整拆解为结构化 SOP 清单。';

  if (base64Image) {
    const cleanBase64 = base64Image
      .replace(/^data:[^;]+;base64,/i, '')
      .replace(/\s+/g, '');
    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
    const safeMime =
      mimeType && allowedMimes.includes(mimeType.toLowerCase())
        ? mimeType.toLowerCase()
        : 'image/jpeg';

    const configuredVision = settings.visionModel.trim();
    const primaryModel = settings.model.trim();
    const candidateModels =
      configuredVision && configuredVision !== primaryModel
        ? [configuredVision, primaryModel]
        : [primaryModel];

    let lastErr: unknown = null;
    for (const model of candidateModels) {
      try {
        const { content: raw, finishReason } = await callChatCompletionDetailed(
          settings,
          [
            { role: 'system', content: systemPrompt },
            {
              role: 'user',
              content: [
                {
                  type: 'image_url',
                  image_url: { url: `data:${safeMime};base64,${cleanBase64}` },
                },
                { type: 'text', text: textPrompt },
              ],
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
    // 如果同时有文字，回退为纯文本解析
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

// ============================================================================
// P1-3: 从历史同类实验沉淀 / 迭代升级个人专属标准 SOP（Skill）
// ============================================================================

export interface DistillSopResult {
  sopDraft: Omit<PersonalSop, 'id' | 'createdAt' | 'updatedAt'>;
  source: 'ai' | 'mock';
  fallbackReason?: string;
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
      ? '你是生物实验知识沉淀专家，正在帮助学生把最新的实战实验经验吸收进他已有的个人 SOP（像 Agent 迭代升级 Skill 一样）。请保留原 SOP 中验证有效的配方和步骤，合并新实验中的成功实测参数、新增的踩坑经验（来自异常备注与照片排错诊断）和优化后的操作顺序，输出升级后的完整 SOP。'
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

function buildMockImportedSop(
  rawText: string
): Omit<PersonalSop, 'id' | 'createdAt' | 'updatedAt'> {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const firstLine = lines[0]?.slice(0, 28) || '导入的实验室标准 SOP';
  const extractedSteps: SopStepTemplate[] =
    lines.length >= 2
      ? lines.slice(0, 7).map((line, idx) => ({
          id: createId(`sop_step_${idx + 1}`),
          order: idx + 1,
          title: line.slice(0, 20),
          instruction: line,
          photoRequired: idx === 0 || idx === Math.min(lines.length, 7) - 1,
          photoPrompt:
            idx === 0 || idx === Math.min(lines.length, 7) - 1
              ? '拍摄本关键节点的样品状态或实验结果图留档。'
              : undefined,
        }))
      : [
          {
            id: createId('sop_step_1'),
            order: 1,
            title: '核对试剂与样品编号',
            instruction: rawText.trim() || '按导入 Protocol 提前配齐试剂并标记管号。',
            caution: '先标记管号再加样，避免混淆对照组与实验组。',
            photoRequired: true,
            photoPrompt: '拍摄排好顺序的离心管与试剂标签。',
          },
          {
            id: createId('sop_step_2'),
            order: 2,
            title: '按 Protocol 执行核心操作',
            instruction: '严格控制温度、转速与反应时间，并随时记下实测微调参数。',
            photoRequired: false,
          },
          {
            id: createId('sop_step_3'),
            order: 3,
            title: '结果成像与留档质检',
            instruction: '完成终点观察或凝胶成像，并用 AI 质检核查异常现象。',
            photoRequired: true,
            photoPrompt: '拍摄清晰正面结果全图并标注泳道/分组。',
          },
        ];

  return {
    name: firstLine,
    category: '导入 SOP',
    version: 1,
    summary: '由外部 Protocol 文本/照片解析生成的分步执行 SOP（演示模式解析，连接真实 AI 可提取全部配方与精细参数）。',
    origin: 'imported',
    sourceExperimentIds: [],
    keyParameters: ['严格按原 Protocol 标注的温度、时间与体积执行'],
    pitfalls: ['新手操作前先确认所有必拍打卡点与对照样品设置'],
    recipes: [],
    steps: extractedSteps,
  };
}

function buildMockDistilledSop(
  experiments: Experiment[],
  existingSop: PersonalSop | null,
  absorbedIds: string[],
  nextVersion: number
): Omit<PersonalSop, 'id' | 'createdAt' | 'updatedAt'> {
  const latest = experiments[0];
  const baseSteps: SopStepTemplate[] =
    latest && latest.steps.length > 0
      ? latest.steps.map((s, idx) => ({
          id: createId(`sop_step_${idx + 1}`),
          order: idx + 1,
          title: s.title,
          instruction: s.aiRefinedDescription || s.instruction,
          caution: s.caution,
          photoRequired: s.photoRequired,
          photoPrompt: s.photoPrompt,
        }))
      : existingSop?.steps ?? [];

  const collectedPitfalls = new Set<string>(existingSop?.pitfalls ?? []);
  experiments.forEach((exp) => {
    exp.steps.forEach((s) => {
      if (s.caution) collectedPitfalls.add(s.caution);
      s.photos.forEach((p) => {
        if (p.diagnosis && p.diagnosis.assessment !== 'normal') {
          p.diagnosis.suggestions.forEach((sg) => collectedPitfalls.add(sg));
        }
      });
    });
  });

  const collectedParams = new Set<string>(existingSop?.keyParameters ?? []);
  experiments.forEach((exp) => {
    exp.steps.forEach((s) => {
      s.rawNotes.slice(0, 2).forEach((n) => {
        if (n.rawText.trim().length <= 60) {
          collectedParams.add(`${s.title}：${n.rawText.trim()}`);
        }
      });
    });
  });

  return {
    name:
      existingSop?.name ||
      `${latest?.category || '生物实验'} · 个人标准 SOP`,
    category: existingSop?.category || latest?.category || '生物湿实验',
    version: nextVersion,
    summary: `融合了 ${absorbedIds.length} 次实战实验经验沉淀而成的个人专属 SOP，可直接一键复用。`,
    origin: 'distilled',
    sourceExperimentIds: absorbedIds,
    keyParameters: Array.from(collectedParams).slice(0, 8),
    pitfalls: Array.from(collectedPitfalls).slice(0, 8),
    recipes: existingSop?.recipes ?? [],
    steps: baseSteps,
  };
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
