import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { Platform } from 'react-native';

import {
  ImageCompressionConfig,
  loadImageCompressionConfig,
  saveImageCompressionConfig,
} from '../config/imageConfig';
import {
  AISettings,
  Experiment,
  LabProject,
  PersonalSop,
} from '../types/lab';
import {
  cleanupOrphanPhotos,
  extractPhotoFilename,
  getPhotosDirectory,
  isManagedPhotoUri,
} from './imageManager';
import {
  getWebPhotoRecord,
  makeWebIdbPhotoUri,
  putWebPhoto,
} from './webPhotoStore';

const BACKUP_FORMAT = 'labnotes-backup';
const BACKUP_SCHEMA_VERSION = 1;
const PHOTO_REF_PREFIX = 'photos/';

export interface NonSensitiveSettingsSnapshot {
  useMockMode?: boolean;
  baseUrl?: string;
  model?: string;
  visionModel?: string;
  maxTokens?: string;
  imageCompression?: ImageCompressionConfig;
}

export interface LabNotesBackupManifest {
  format: typeof BACKUP_FORMAT;
  schemaVersion: number;
  mode: 'json-only' | 'full-zip';
  exportedAt: string;
  projects: LabProject[];
  sops: PersonalSop[];
  experiments: Experiment[];
  settings?: NonSensitiveSettingsSnapshot;
}

export interface BackupDataState {
  projects: LabProject[];
  sops: PersonalSop[];
  experiments: Experiment[];
  settings: AISettings;
}

export interface ExportBackupResult {
  ok: boolean;
  message: string;
  fileName?: string;
  photoCount?: number;
}

export interface InspectedBackupFile {
  fileName: string;
  mode: 'json-only' | 'full-zip';
  exportedAt: string;
  projectCount: number;
  sopCount: number;
  experimentCount: number;
  photoCount: number;
  manifest: LabNotesBackupManifest;
  photoEntries: Record<string, Uint8Array>;
}

export type RestoreStrategy = 'merge' | 'replace';

export interface RestoredBackupPayload {
  projects: LabProject[];
  sops: PersonalSop[];
  experiments: Experiment[];
  settings?: AISettings;
  restoredPhotos: number;
}

function formatDateStamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(
    now.getHours()
  )}${pad(now.getMinutes())}`;
}

function toPortableUri(uri: string | undefined): string | undefined {
  if (!uri) return uri;
  if (isManagedPhotoUri(uri)) {
    const filename = extractPhotoFilename(uri);
    if (filename) return `${PHOTO_REF_PREFIX}${filename}`;
  }
  return uri;
}

function normalizeExperimentsForBackup(experiments: Experiment[]): {
  portableExperiments: Experiment[];
  managedFilenames: string[];
} {
  const filenames = new Set<string>();

  const recordIfManaged = (uri?: string) => {
    if (uri && isManagedPhotoUri(uri)) {
      const name = extractPhotoFilename(uri);
      if (name) filenames.add(name);
    }
  };

  const portableExperiments = experiments.map((exp) => {
    recordIfManaged(exp.sopImageUri);
    exp.sopImageUris?.forEach(recordIfManaged);
    exp.steps.forEach((step) => {
      step.photos.forEach((p) => recordIfManaged(p.uri));
    });

    return {
      ...exp,
      sopImageUri: toPortableUri(exp.sopImageUri),
      sopImageUris: exp.sopImageUris?.map((u) => toPortableUri(u) || u),
      steps: exp.steps.map((step) => ({
        ...step,
        photos: step.photos.map((photo) => ({
          ...photo,
          uri: toPortableUri(photo.uri) || photo.uri,
        })),
      })),
    };
  });

  return {
    portableExperiments,
    managedFilenames: Array.from(filenames),
  };
}

function resolvePortableUriToLocal(uri: string | undefined): string | undefined {
  if (!uri) return uri;
  if (uri.startsWith(PHOTO_REF_PREFIX)) {
    const filename = uri.slice(PHOTO_REF_PREFIX.length).trim();
    if (filename) {
      if (Platform.OS === 'web') {
        return makeWebIdbPhotoUri(filename);
      }
      const file = new File(getPhotosDirectory(), filename);
      return file.uri;
    }
  }
  return uri;
}

function hydrateExperimentsFromBackup(experiments: Experiment[]): Experiment[] {
  return experiments.map((exp) => ({
    ...exp,
    sopImageUri: resolvePortableUriToLocal(exp.sopImageUri),
    sopImageUris: exp.sopImageUris?.map(
      (u) => resolvePortableUriToLocal(u) || u
    ),
    steps: Array.isArray(exp.steps)
      ? exp.steps.map((step) => ({
          ...step,
          photos: Array.isArray(step.photos)
            ? step.photos.map((photo) => ({
                ...photo,
                uri: resolvePortableUriToLocal(photo.uri) || photo.uri,
              }))
            : [],
        }))
      : [],
  }));
}

async function buildManifest(
  state: BackupDataState,
  mode: 'json-only' | 'full-zip'
): Promise<{
  manifest: LabNotesBackupManifest;
  managedFilenames: string[];
}> {
  const imageCompression = await loadImageCompressionConfig();
  const { portableExperiments, managedFilenames } = normalizeExperimentsForBackup(
    state.experiments
  );

  // 显式排除 apiKey，避免备份文件外泄密钥
  const nonSensitiveSettings: NonSensitiveSettingsSnapshot = {
    useMockMode: state.settings.useMockMode,
    baseUrl: state.settings.baseUrl,
    model: state.settings.model,
    visionModel: state.settings.visionModel,
    maxTokens: state.settings.maxTokens,
    imageCompression,
  };

  return {
    manifest: {
      format: BACKUP_FORMAT,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      mode,
      exportedAt: new Date().toISOString(),
      projects: state.projects,
      sops: state.sops,
      experiments: portableExperiments,
      settings: nonSensitiveSettings,
    },
    managedFilenames,
  };
}

function triggerWebDownload(blob: Blob, filename: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * 模式 A：快速导出轻量 JSON 备份（包含全部项目、SOP、实验文字记录与报告，不含照片原图，不含 API Key）。
 */
export async function exportLightweightBackup(
  state: BackupDataState
): Promise<ExportBackupResult> {
  const { manifest } = await buildManifest(state, 'json-only');
  const jsonText = JSON.stringify(manifest, null, 2);
  const fileName = `LabNotes_Backup_${formatDateStamp()}_lite.json`;

  if (Platform.OS === 'web') {
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    triggerWebDownload(blob, fileName);
    return {
      ok: true,
      fileName,
      message: `已下载轻量备份：${fileName}`,
    };
  }

  const target = new File(Paths.cache, fileName);
  target.create({ intermediates: true, overwrite: true });
  await target.write(jsonText, { encoding: 'utf8' });

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(target.uri, {
      mimeType: 'application/json',
      dialogTitle: '导出 LabNotes 轻量备份（不含照片）',
      UTI: 'public.json',
    });
    return {
      ok: true,
      fileName,
      message: `已导出轻量备份 ${fileName}（共 ${state.sops.length} 份 SOP、${state.experiments.length} 份实验记录，不含 API Key）。`,
    };
  }

  return {
    ok: true,
    fileName,
    message: `备份已保存至：${target.uri}`,
  };
}

/**
 * 模式 B：完整导出本地 ZIP 归档（包含全部项目、SOP、实验记录及所有关联本地照片，不含 API Key）。
 */
export async function exportFullBackupZip(
  state: BackupDataState
): Promise<ExportBackupResult> {
  const { manifest, managedFilenames } = await buildManifest(state, 'full-zip');
  const zipEntries: Record<string, Uint8Array | [Uint8Array, { level: 0 }]> = {};

  const manifestBytes = strToU8(JSON.stringify(manifest, null, 2));
  zipEntries['manifest.json'] = manifestBytes;

  let packedPhotos = 0;
  if (Platform.OS === 'web') {
    for (const filename of managedFilenames) {
      try {
        const record = await getWebPhotoRecord(filename);
        if (record?.blob) {
          const buf = await record.blob.arrayBuffer();
          zipEntries[`${PHOTO_REF_PREFIX}${filename}`] = [
            new Uint8Array(buf),
            { level: 0 },
          ];
          packedPhotos += 1;
        }
      } catch (err) {
        console.warn('[LabNotes] Skipped unreadable web photo during zip backup:', filename, err);
      }
    }
  } else {
    const photosDir = getPhotosDirectory();
    for (const filename of managedFilenames) {
      try {
        const photoFile = new File(photosDir, filename);
        if (photoFile.exists) {
          const bytes = await photoFile.bytes();
          // JPEG/PNG 本身已压缩，使用 level: 0 (store) 显著提升打包速度并降低内存峰值
          zipEntries[`${PHOTO_REF_PREFIX}${filename}`] = [bytes, { level: 0 }];
          packedPhotos += 1;
        }
      } catch (err) {
        console.warn('[LabNotes] Skipped unreadable photo during zip backup:', filename, err);
      }
    }
  }

  const archiveBytes = zipSync(zipEntries);
  const fileName = `LabNotes_Backup_${formatDateStamp()}_full.zip`;

  if (Platform.OS === 'web') {
    const blob = new Blob([archiveBytes.buffer as ArrayBuffer], {
      type: 'application/zip',
    });
    triggerWebDownload(blob, fileName);
    return {
      ok: true,
      fileName,
      photoCount: packedPhotos,
      message: `已下载完整备份包 ${fileName}（含 ${state.sops.length} 份 SOP、${state.experiments.length} 份实验记录、${packedPhotos} 张照片，不含 API Key）。`,
    };
  }

  const target = new File(Paths.cache, fileName);
  target.create({ intermediates: true, overwrite: true });
  await target.write(archiveBytes);

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(target.uri, {
      mimeType: 'application/zip',
      dialogTitle: '导出 LabNotes 完整备份包（含全部实验照片）',
      UTI: 'public.zip-archive',
    });
    return {
      ok: true,
      fileName,
      photoCount: packedPhotos,
      message: `已导出完整备份包 ${fileName}（含 ${state.sops.length} 份 SOP、${state.experiments.length} 份实验记录、${packedPhotos} 张照片，不含 API Key）。`,
    };
  }

  return {
    ok: true,
    fileName,
    photoCount: packedPhotos,
    message: `完整备份已保存至：${target.uri}`,
  };
}

function validateManifest(raw: unknown): LabNotesBackupManifest {
  if (!raw || typeof raw !== 'object') {
    throw new Error('备份文件格式无效（非 JSON 对象）');
  }
  const obj = raw as Partial<LabNotesBackupManifest>;
  if (obj.format !== BACKUP_FORMAT) {
    throw new Error('这不是有效的 LabNotes 全量备份文件（缺少 format 标识）');
  }
  if (
    !Array.isArray(obj.projects) ||
    !Array.isArray(obj.sops) ||
    !Array.isArray(obj.experiments)
  ) {
    throw new Error('备份文件数据结构不完整（缺少 projects/sops/experiments）');
  }
  return {
    format: BACKUP_FORMAT,
    schemaVersion: obj.schemaVersion ?? 1,
    mode: obj.mode === 'full-zip' ? 'full-zip' : 'json-only',
    exportedAt: obj.exportedAt || new Date().toISOString(),
    projects: obj.projects,
    sops: obj.sops,
    experiments: obj.experiments,
    settings: obj.settings,
  };
}

function isZipMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
}

/**
 * 选择并解析本地备份文件（自动识别 .json 或 .zip），返回摘要供用户确认合并或覆盖。
 */
export async function pickAndInspectBackup(): Promise<
  | { canceled: true }
  | { canceled: false; backup: InspectedBackupFile }
> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'application/zip', 'application/octet-stream', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (result.canceled || !result.assets?.[0]) {
    return { canceled: true };
  }

  const asset = result.assets[0];
  const fileName = asset.name || 'backup';
  let bytes: Uint8Array;

  if (Platform.OS === 'web') {
    if (asset.file) {
      bytes = new Uint8Array(await asset.file.arrayBuffer());
    } else {
      const res = await fetch(asset.uri);
      bytes = new Uint8Array(await res.arrayBuffer());
    }
  } else {
    const file = new File(asset.uri);
    bytes = await file.bytes();
  }

  let manifest: LabNotesBackupManifest;
  const photoEntries: Record<string, Uint8Array> = {};

  if (isZipMagic(bytes) || fileName.toLowerCase().endsWith('.zip')) {
    const extracted = unzipSync(bytes);
    const manifestBytes = extracted['manifest.json'];
    if (!manifestBytes) {
      throw new Error('ZIP 备份包中未找到 manifest.json');
    }
    const manifestText = strFromU8(manifestBytes);
    manifest = validateManifest(JSON.parse(manifestText));
    manifest.mode = 'full-zip';

    Object.entries(extracted).forEach(([entryPath, entryBytes]) => {
      if (entryPath.startsWith(PHOTO_REF_PREFIX) && entryBytes.length > 0) {
        const name = entryPath.slice(PHOTO_REF_PREFIX.length).replace(/^\/+/, '');
        if (name && !name.includes('/') && !name.includes('..')) {
          photoEntries[name] = entryBytes;
        }
      }
    });
  } else {
    const text = strFromU8(bytes);
    manifest = validateManifest(JSON.parse(text));
  }

  return {
    canceled: false,
    backup: {
      fileName,
      mode: manifest.mode,
      exportedAt: manifest.exportedAt,
      projectCount: manifest.projects.length,
      sopCount: manifest.sops.length,
      experimentCount: manifest.experiments.length,
      photoCount: Object.keys(photoEntries).length,
      manifest,
      photoEntries,
    },
  };
}

function mergeByIdKeepNewer<T extends { id: string; updatedAt: string }>(
  current: T[],
  incoming: T[]
): T[] {
  const map = new Map<string, T>();
  current.forEach((item) => map.set(item.id, item));
  incoming.forEach((item) => {
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
    } else if ((item.updatedAt || '') > (existing.updatedAt || '')) {
      map.set(item.id, item);
    }
  });
  return Array.from(map.values());
}

/**
 * 执行备份恢复：写入照片到私有目录，并按策略（merge 安全合并 / replace 完整覆盖）返回最新状态。
 * 绝不覆盖本机已有的 apiKey。
 */
export async function executeBackupRestore(
  current: BackupDataState,
  inspected: InspectedBackupFile,
  strategy: RestoreStrategy
): Promise<RestoredBackupPayload> {
  let restoredPhotos = 0;

  if (Platform.OS === 'web') {
    for (const [filename, data] of Object.entries(inspected.photoEntries)) {
      try {
        const mimeType = filename.toLowerCase().endsWith('.png')
          ? 'image/png'
          : 'image/jpeg';
        const copy = new Uint8Array(data.byteLength);
        copy.set(data);
        const blob = new Blob([copy.buffer], { type: mimeType });
        const ok = await putWebPhoto(filename, blob);
        if (ok) restoredPhotos += 1;
      } catch (err) {
        console.warn('[LabNotes] Failed to restore web photo:', filename, err);
      }
    }
  } else {
    const photosDir = getPhotosDirectory();
    for (const [filename, data] of Object.entries(inspected.photoEntries)) {
      try {
        const target = new File(photosDir, filename);
        target.create({ intermediates: true, overwrite: true });
        await target.write(data);
        restoredPhotos += 1;
      } catch (err) {
        console.warn('[LabNotes] Failed to restore photo file:', filename, err);
      }
    }
  }

  const incomingExperiments = hydrateExperimentsFromBackup(
    inspected.manifest.experiments
  );

  const nextProjects =
    strategy === 'replace'
      ? inspected.manifest.projects
      : mergeByIdKeepNewer(current.projects, inspected.manifest.projects);

  const nextSops =
    strategy === 'replace'
      ? inspected.manifest.sops
      : mergeByIdKeepNewer(current.sops, inspected.manifest.sops);

  const nextExperiments =
    strategy === 'replace'
      ? incomingExperiments
      : mergeByIdKeepNewer(current.experiments, incomingExperiments);

  // 恢复非敏感设置，保留当前设备的 apiKey
  let nextSettings: AISettings | undefined;
  const snap = inspected.manifest.settings;
  if (snap) {
    if (snap.imageCompression) {
      await saveImageCompressionConfig(snap.imageCompression);
    }
    if (strategy === 'replace') {
      nextSettings = {
        ...current.settings,
        useMockMode: snap.useMockMode ?? current.settings.useMockMode,
        baseUrl: snap.baseUrl || current.settings.baseUrl,
        model: snap.model || current.settings.model,
        visionModel: snap.visionModel ?? current.settings.visionModel,
        maxTokens: snap.maxTokens ?? current.settings.maxTokens,
        apiKey: current.settings.apiKey,
      };
    }
  }

  if (strategy === 'replace') {
    void cleanupOrphanPhotos(nextExperiments);
  }

  return {
    projects: nextProjects,
    sops: nextSops,
    experiments: nextExperiments,
    settings: nextSettings,
    restoredPhotos,
  };
}
