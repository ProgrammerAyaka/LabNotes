import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { isHostedProxySupported } from '../services/ai/hostedConfig';
import { processAndPersistPhoto } from '../services/imageManager';
import { isWebIdbPhotoUri, readWebPhotoBase64 } from '../services/webPhotoStore';
import {
  AISettings,
  DEFAULT_AI_SETTINGS,
  Experiment,
  LabProject,
  PersonalSop,
} from '../types/lab';

const EXPERIMENTS_KEY = '@labnotes/experiments_v1';
const PROJECTS_KEY = '@labnotes/projects_v1';
const SOPS_KEY = '@labnotes/sops_v1';
const SETTINGS_KEY = '@labnotes/ai_settings_v1';
const API_KEY_SECURE_KEY = 'labnotes_ai_api_key_v1';
const API_KEY_WEB_FALLBACK_KEY = '@labnotes/api_key_web_v1';

export function createId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function loadSops(): Promise<PersonalSop[]> {
  try {
    const raw = await AsyncStorage.getItem(SOPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PersonalSop[];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.warn('[LabNotes] Failed to load SOPs:', error);
    return [];
  }
}

export async function saveSops(sops: PersonalSop[]): Promise<void> {
  try {
    await AsyncStorage.setItem(SOPS_KEY, JSON.stringify(sops));
  } catch (error) {
    console.warn('[LabNotes] Failed to save SOPs:', error);
  }
}

export async function loadProjects(): Promise<LabProject[]> {
  try {
    const raw = await AsyncStorage.getItem(PROJECTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LabProject[];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.warn('[LabNotes] Failed to load projects:', error);
    return [];
  }
}

export async function saveProjects(projects: LabProject[]): Promise<void> {
  try {
    await AsyncStorage.setItem(PROJECTS_KEY, JSON.stringify(projects));
  } catch (error) {
    console.warn('[LabNotes] Failed to save projects:', error);
  }
}

export async function loadExperiments(): Promise<Experiment[]> {
  try {
    const raw = await AsyncStorage.getItem(EXPERIMENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Experiment[];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    console.warn('[LabNotes] Failed to load experiments:', error);
    return [];
  }
}

export async function saveExperiments(experiments: Experiment[]): Promise<void> {
  try {
    await AsyncStorage.setItem(EXPERIMENTS_KEY, JSON.stringify(experiments));
  } catch (error) {
    console.warn('[LabNotes] Failed to save experiments:', error);
  }
}

export async function loadAISettings(): Promise<AISettings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    const baseSettings: Partial<AISettings> = raw ? JSON.parse(raw) : {};

    let apiKey = '';
    if (Platform.OS !== 'web' && (await SecureStore.isAvailableAsync())) {
      apiKey = (await SecureStore.getItemAsync(API_KEY_SECURE_KEY)) ?? '';
    } else {
      apiKey = (await AsyncStorage.getItem(API_KEY_WEB_FALLBACK_KEY)) ?? '';
    }

    // Web 端首次打开默认启用免配置「内置 AI」模式，最大程度降低上手门槛
    const isFreshWebUser = !raw && Platform.OS === 'web' && isHostedProxySupported();
    if (isFreshWebUser) {
      return {
        ...DEFAULT_AI_SETTINGS,
        aiMode: 'hosted',
        useMockMode: false,
        apiKey,
      };
    }

    const merged: AISettings = {
      ...DEFAULT_AI_SETTINGS,
      ...baseSettings,
      apiKey,
    };

    // 兼容旧版 Web 缓存：如果用户从未填过 Key 且未显式选择 aiMode，升级为默认内置 AI
    if (
      Platform.OS === 'web' &&
      isHostedProxySupported() &&
      merged.aiMode === undefined &&
      !apiKey.trim()
    ) {
      merged.aiMode = 'hosted';
      merged.useMockMode = false;
    }

    return merged;
  } catch (error) {
    console.warn('[LabNotes] Failed to load AI settings:', error);
    return Platform.OS === 'web' && isHostedProxySupported()
      ? { ...DEFAULT_AI_SETTINGS, aiMode: 'hosted', useMockMode: false }
      : { ...DEFAULT_AI_SETTINGS };
  }
}

export async function saveAISettings(settings: AISettings): Promise<void> {
  const { apiKey, ...rest } = settings;
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(rest));

  if (Platform.OS !== 'web' && (await SecureStore.isAvailableAsync())) {
    if (apiKey.trim()) {
      await SecureStore.setItemAsync(API_KEY_SECURE_KEY, apiKey.trim());
    } else {
      await SecureStore.deleteItemAsync(API_KEY_SECURE_KEY);
    }
  } else {
    if (apiKey.trim()) {
      await AsyncStorage.setItem(API_KEY_WEB_FALLBACK_KEY, apiKey.trim());
    } else {
      await AsyncStorage.removeItem(API_KEY_WEB_FALLBACK_KEY);
    }
  }
}

/**
 * 按当前画质配置处理（不裁剪）并持久化照片到 App 私有文档目录，防止系统清理缓存导致图片丢失。
 */
export async function persistPickedPhoto(
  sourceUri: string,
  base64?: string | null,
  mimeType?: string | null
): Promise<string> {
  const res = await processAndPersistPhoto(sourceUri, {
    fallbackBase64: base64,
    mimeType,
  });
  return res.uri;
}

export async function readPhotoBase64(uri: string): Promise<string | undefined> {
  if (!uri) return undefined;
  if (uri.startsWith('data:')) {
    const commaIdx = uri.indexOf(',');
    return commaIdx >= 0 ? uri.slice(commaIdx + 1) : undefined;
  }
  if (Platform.OS === 'web') {
    if (isWebIdbPhotoUri(uri)) {
      const res = await readWebPhotoBase64(uri);
      return res?.base64;
    }
    return undefined;
  }
  try {
    const file = new File(uri);
    if (!file.exists) return undefined;
    return await file.base64();
  } catch {
    return undefined;
  }
}
