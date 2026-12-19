import { AISettings } from '../../types/lab';
import {
  getHostedProxyBaseUrl,
  isHostedProxySupported,
  resolveEffectiveAIMode,
} from './hostedConfig';

export interface VisionImageInput {
  base64: string;
  mimeType?: string;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content:
    | string
    | Array<
        | { type: 'text'; text: string }
        | { type: 'image_url'; image_url: { url: string } }
      >;
}

export interface ChatCompletionResult {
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

export function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

export function canUseRealAI(settings: AISettings): boolean {
  const mode = resolveEffectiveAIMode(settings);
  if (mode === 'mock') return false;
  if (mode === 'hosted') return isHostedProxySupported();
  return (
    Boolean(settings.apiKey.trim()) &&
    Boolean(settings.baseUrl.trim()) &&
    Boolean(settings.model.trim())
  );
}

export function stripThinkTags(text: string): string {
  // 移除思考模型可能输出的 <think>...</think> 推理块
  const result = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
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

export function extractJsonObject<T>(rawText: string, finishReason?: string): T {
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

export function toVisionImagePart(img: VisionImageInput): {
  type: 'image_url';
  image_url: { url: string };
} {
  const cleanBase64 = img.base64
    .replace(/^data:[^;]+;base64,/i, '')
    .replace(/\s+/g, '');
  const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
  const safeMime =
    img.mimeType && allowedMimes.includes(img.mimeType.toLowerCase())
      ? img.mimeType.toLowerCase()
      : 'image/jpeg';
  return {
    type: 'image_url',
    image_url: { url: `data:${safeMime};base64,${cleanBase64}` },
  };
}

export function getCandidateVisionModels(settings: AISettings): string[] {
  if (resolveEffectiveAIMode(settings) === 'hosted') {
    return ['vision'];
  }
  const configuredVision = settings.visionModel.trim();
  const primaryModel = settings.model.trim();
  return configuredVision && configuredVision !== primaryModel
    ? [configuredVision, primaryModel]
    : [primaryModel];
}

export function normalizeStringList(arr: unknown, fallback: string[]): string[] {
  if (!Array.isArray(arr)) return fallback;
  const cleaned = arr
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);
  return cleaned.length > 0 ? cleaned : fallback;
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

function messagesContainImage(messages: ChatMessage[]): boolean {
  return messages.some(
    (msg) =>
      Array.isArray(msg.content) &&
      msg.content.some((part) => part.type === 'image_url')
  );
}

export async function callChatCompletionDetailed(
  settings: AISettings,
  messages: ChatMessage[],
  options?: {
    modelOverride?: string;
    temperature?: number;
    maxTokens?: number;
    preferNoThinking?: boolean;
  }
): Promise<ChatCompletionResult> {
  const mode = resolveEffectiveAIMode(settings);
  const isHosted = mode === 'hosted';
  const hasVision = messagesContainImage(messages);

  const baseUrl = isHosted
    ? normalizeBaseUrl(`${getHostedProxyBaseUrl()}/v1`)
    : normalizeBaseUrl(settings.baseUrl);
  const endpoint = `${baseUrl}/chat/completions`;
  const model = isHosted
    ? hasVision
      ? 'vision'
      : 'text'
    : options?.modelOverride?.trim() || settings.model.trim();
  const isDashScope = !isHosted && /aliyuncs\.com/i.test(baseUrl);

  const sendRequest = async (includeDisableThinking: boolean) => {
    const body: Record<string, unknown> = {
      model,
      messages,
      stream: false,
      temperature: options?.temperature ?? 0.3,
    };

    if (isHosted) {
      body.x_labnotes_task = hasVision ? 'vision' : 'text';
    }

    const configuredMax = Number.parseInt((settings.maxTokens || '').trim(), 10);
    if (Number.isFinite(configuredMax) && configuredMax > 0) {
      body.max_tokens = configuredMax;
    } else if (options?.maxTokens && options.maxTokens > 0) {
      body.max_tokens = options.maxTokens;
    }

    if (includeDisableThinking) {
      body.enable_thinking = false;
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (isHosted) {
      if (settings.accessCode?.trim()) {
        headers['X-LabNotes-Access-Code'] = settings.accessCode.trim();
      }
    } else {
      headers.Authorization = `Bearer ${settings.apiKey.trim()}`;
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers,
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

    if (isHosted && response.status === 429) {
      throw new Error(
        detail ||
          '当前内置 AI 公共额度达到频次上限，请稍后再试，或在「AI 设置」中切换为你自己的 API Key。'
      );
    }
    if (isHosted && (response.status === 401 || response.status === 403)) {
      throw new Error(
        detail || '内置 AI 需要有效的访问口令，请在「AI 设置」中填写后重试。'
      );
    }
    if (isHosted && response.status === 503) {
      throw new Error(
        detail || '内置 AI 暂不可用，请稍后重试或在「AI 设置」使用自定义 API Key。'
      );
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

export async function callChatCompletion(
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
  const mode = resolveEffectiveAIMode(settings);

  if (mode === 'hosted') {
    if (!isHostedProxySupported()) {
      return { ok: false, message: '当前环境暂不支持内置 AI' };
    }
    try {
      const reply = await callChatCompletion(
        { ...settings, aiMode: 'hosted', useMockMode: false },
        [{ role: 'user', content: '连接测试：请仅回复“连接成功”四个字。' }],
        { temperature: 0, preferNoThinking: true }
      );
      const cleaned = stripThinkTags(reply).trim();
      return {
        ok: true,
        message: `内置 AI 连通正常（回复：${cleaned.slice(0, 40) || 'OK'}）`,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      return { ok: false, message: `内置 AI 连接失败：${msg}` };
    }
  }

  if (!settings.apiKey.trim()) {
    return { ok: false, message: '请先填写 API Key' };
  }
  if (!settings.baseUrl.trim() || !settings.model.trim()) {
    return { ok: false, message: '请填写完整的接口地址（Base URL）和模型名称' };
  }

  try {
    const reply = await callChatCompletion(
      { ...settings, aiMode: 'custom', useMockMode: false },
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
