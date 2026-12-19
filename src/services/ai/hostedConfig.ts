import { Platform } from 'react-native';

import { AIMode, AISettings } from '../../types/lab';

export interface HostedAIConfig {
  checked: boolean;
  available: boolean;
  displayName: string;
  supportsVision: boolean;
  requiresAccessCode: boolean;
  rateLimitPerMinute?: number;
  rateLimitPerDay?: number;
  message?: string;
}

const DEFAULT_HOSTED_CONFIG: HostedAIConfig = {
  checked: false,
  available: Platform.OS === 'web',
  displayName: '内置 AI',
  supportsVision: true,
  requiresAccessCode: false,
};

let cachedHostedConfig: HostedAIConfig | null = null;

/**
 * 获取内置 AI 代理服务的基础路径：
 * - 优先使用构建环境变量 EXPO_PUBLIC_AI_PROXY_BASE（便于本地开发联调或原生端复用）；
 * - Web 生产部署默认使用同源 /api/ai，免 CORS 且完全隐藏中转站真实 API Key。
 */
export function getHostedProxyBaseUrl(): string {
  const fromEnv = (process.env.EXPO_PUBLIC_AI_PROXY_BASE || '').trim();
  if (fromEnv) {
    return fromEnv.replace(/\/+$/, '');
  }
  if (Platform.OS === 'web') {
    return '/api/ai';
  }
  return '';
}

export function isHostedProxySupported(): boolean {
  return Boolean(getHostedProxyBaseUrl());
}

/**
 * 解析当前生效的 AI 模式（向下兼容老版本仅含 useMockMode 的本地存储数据）。
 */
export function resolveEffectiveAIMode(settings: AISettings): AIMode {
  if (settings.aiMode === 'hosted') {
    return isHostedProxySupported() ? 'hosted' : settings.useMockMode ? 'mock' : 'custom';
  }
  if (settings.aiMode === 'custom') return 'custom';
  if (settings.aiMode === 'mock') return 'mock';

  // Legacy migration fallback
  if (!settings.useMockMode && settings.apiKey.trim()) {
    return 'custom';
  }
  if (Platform.OS === 'web' && isHostedProxySupported() && settings.aiMode === undefined) {
    return 'hosted';
  }
  return settings.useMockMode ? 'mock' : 'custom';
}

export function getCachedHostedAIConfig(): HostedAIConfig {
  return cachedHostedConfig ?? DEFAULT_HOSTED_CONFIG;
}

export async function fetchHostedAIConfig(
  forceRefresh = false
): Promise<HostedAIConfig> {
  if (!isHostedProxySupported()) {
    return {
      checked: true,
      available: false,
      displayName: '内置 AI',
      supportsVision: false,
      requiresAccessCode: false,
    };
  }

  if (cachedHostedConfig?.checked && !forceRefresh) {
    return cachedHostedConfig;
  }

  const endpoint = `${getHostedProxyBaseUrl()}/config`;
  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : undefined;
  const timer = controller ? setTimeout(() => controller.abort(), 5000) : undefined;

  try {
    const resp = await fetch(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });

    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }

    const data = (await resp.json()) as {
      enabled?: boolean;
      displayName?: string;
      supportsVision?: boolean;
      requiresAccessCode?: boolean;
      rateLimitPerMinute?: number;
      rateLimitPerDay?: number;
      message?: string;
    };

    cachedHostedConfig = {
      checked: true,
      available: Boolean(data.enabled),
      displayName: (data.displayName || '内置 AI').trim(),
      supportsVision: data.supportsVision !== false,
      requiresAccessCode: Boolean(data.requiresAccessCode),
      rateLimitPerMinute: data.rateLimitPerMinute,
      rateLimitPerDay: data.rateLimitPerDay,
      message: data.message,
    };
    return cachedHostedConfig;
  } catch {
    // 纯静态本地预览或代理暂未连通时，不阻断页面启动
    cachedHostedConfig = {
      checked: true,
      available: false,
      displayName: '内置 AI',
      supportsVision: true,
      requiresAccessCode: false,
      message: '当前暂未连接到内置 AI，可稍后重试或在下方切换为自定义 API Key。',
    };
    return cachedHostedConfig;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
