import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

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

    return {
      ...DEFAULT_AI_SETTINGS,
      ...baseSettings,
      apiKey,
    };
  } catch (error) {
    console.warn('[LabNotes] Failed to load AI settings:', error);
    return { ...DEFAULT_AI_SETTINGS };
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
 * 将临时拍摄/选取的照片持久化到 App 私有文档目录，防止系统清理缓存导致实验记录图片丢失。
 * Web 端若已有 base64，则转为 data URL 以便刷新后仍可展示。
 */
export async function persistPickedPhoto(
  sourceUri: string,
  base64?: string | null,
  mimeType?: string | null
): Promise<string> {
  if (Platform.OS === 'web') {
    if (base64) {
      const safeMime = mimeType || 'image/jpeg';
      return `data:${safeMime};base64,${base64}`;
    }
    return sourceUri;
  }

  try {
    const photosDir = new Directory(Paths.document, 'labnotes-photos');
    if (!photosDir.exists) {
      photosDir.create({ intermediates: true, idempotent: true });
    }
    const ext = mimeType?.includes('png') ? 'png' : 'jpg';
    const destination = new File(photosDir, `${createId('img')}.${ext}`);
    const sourceFile = new File(sourceUri);
    await sourceFile.copy(destination);
    return destination.uri;
  } catch (error) {
    console.warn('[LabNotes] Failed to copy photo to document dir, keeping original URI:', error);
    return sourceUri;
  }
}

export async function readPhotoBase64(uri: string): Promise<string | undefined> {
  if (!uri) return undefined;
  if (uri.startsWith('data:')) {
    const commaIdx = uri.indexOf(',');
    return commaIdx >= 0 ? uri.slice(commaIdx + 1) : undefined;
  }
  if (Platform.OS === 'web') {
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
