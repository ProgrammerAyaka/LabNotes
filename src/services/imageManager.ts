import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';

import { loadImageCompressionConfig } from '../config/imageConfig';
import { Experiment } from '../types/lab';
import { compressWebImage } from './webImageCompressor';
import {
  deleteWebPhoto,
  isWebIdbPhotoUri,
  listWebPhotos,
  makeWebIdbPhotoUri,
  putWebPhoto,
} from './webPhotoStore';

export const PHOTOS_DIR_NAME = 'labnotes-photos';

export interface ProcessedPhotoResult {
  uri: string;
  base64?: string;
  mimeType: string;
}

export interface PhotoStorageStats {
  totalFiles: number;
  totalBytes: number;
  referencedFiles: number;
  orphanFiles: number;
  orphanBytes: number;
}

export interface OrphanCleanupResult {
  deletedCount: number;
  freedBytes: number;
}

function makeImgId(): string {
  return `img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function getPhotosDirectory(): Directory {
  const dir = new Directory(Paths.document, PHOTOS_DIR_NAME);
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

export function extractPhotoFilename(uri: string): string | null {
  if (!uri || uri.startsWith('data:')) return null;
  const clean = uri.split('?')[0].split('#')[0];
  const idx = clean.lastIndexOf('/');
  const name = idx >= 0 ? clean.slice(idx + 1) : clean;
  return name.trim() || null;
}

export function isManagedPhotoUri(uri: string): boolean {
  if (!uri || uri.startsWith('data:')) return false;
  if (isWebIdbPhotoUri(uri)) return true;
  return uri.includes(`/${PHOTOS_DIR_NAME}/`);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * 完整收集所有实验引用的照片 URI（包含步骤照片、单图 sopImageUri 和多图 sopImageUris）。
 */
export function collectExperimentPhotoUris(experiment: Experiment): string[] {
  const uris: string[] = [];
  if (experiment.sopImageUri) uris.push(experiment.sopImageUri);
  if (Array.isArray(experiment.sopImageUris)) {
    experiment.sopImageUris.forEach((u) => {
      if (u) uris.push(u);
    });
  }
  experiment.steps.forEach((step) => {
    step.photos.forEach((photo) => {
      if (photo.uri) uris.push(photo.uri);
    });
  });
  return Array.from(new Set(uris));
}

export function collectAllReferencedPhotoNames(experiments: Experiment[]): Set<string> {
  const names = new Set<string>();
  experiments.forEach((exp) => {
    collectExperimentPhotoUris(exp).forEach((uri) => {
      const name = extractPhotoFilename(uri);
      if (name) names.add(name);
    });
  });
  return names;
}

/**
 * 按当前画质配置处理并持久化照片（绝不裁剪）。
 * - original 档位：直接原样拷贝至私有文档目录，零重编码损失；
 * - high / balanced 档位：使用 expo-image-manipulator 无裁剪压缩（balanced 在超长边时等比缩放）后持久化。
 */
export async function processAndPersistPhoto(
  sourceUri: string,
  options?: {
    fallbackBase64?: string | null;
    mimeType?: string | null;
    width?: number;
    height?: number;
    needBase64?: boolean;
  }
): Promise<ProcessedPhotoResult> {
  const safeInputMime = options?.mimeType || 'image/jpeg';

  if (Platform.OS === 'web') {
    const config = await loadImageCompressionConfig();
    try {
      const compressed = await compressWebImage(sourceUri, config, {
        fallbackBase64: options?.fallbackBase64,
        mimeType: safeInputMime,
        needBase64: options?.needBase64,
      });

      const ext = compressed.mimeType.includes('png') ? 'png' : 'jpg';
      const filename = `${makeImgId()}.${ext}`;
      const stored = await putWebPhoto(filename, compressed.blob);

      if (stored) {
        return {
          uri: makeWebIdbPhotoUri(filename),
          base64: compressed.base64,
          mimeType: compressed.mimeType,
        };
      }

      // 极端隐私模式禁用 IndexedDB 时降级为压缩后的 DataURL
      const fallbackDataBase64 =
        compressed.base64 || options?.fallbackBase64 || undefined;
      if (fallbackDataBase64) {
        return {
          uri: `data:${compressed.mimeType};base64,${fallbackDataBase64}`,
          base64: fallbackDataBase64,
          mimeType: compressed.mimeType,
        };
      }
    } catch (err) {
      console.warn('[LabNotes] Web photo persistence failed, falling back:', err);
    }

    if (options?.fallbackBase64) {
      return {
        uri: `data:${safeInputMime};base64,${options.fallbackBase64}`,
        base64: options.fallbackBase64,
        mimeType: safeInputMime,
      };
    }
    return {
      uri: sourceUri,
      base64: options?.fallbackBase64 ?? undefined,
      mimeType: safeInputMime,
    };
  }

  const config = await loadImageCompressionConfig();
  const photosDir = getPhotosDirectory();

  // 原图直存模式：不经重编码，直接保留原文件
  if (config.preset === 'original') {
    try {
      const ext = safeInputMime.includes('png') ? 'png' : 'jpg';
      const destination = new File(photosDir, `${makeImgId()}.${ext}`);
      const sourceFile = new File(sourceUri);
      await sourceFile.copy(destination);
      let base64 = options?.fallbackBase64 ?? undefined;
      if (options?.needBase64 && !base64) {
        base64 = await destination.base64();
      }
      return {
        uri: destination.uri,
        base64,
        mimeType: ext === 'png' ? 'image/png' : 'image/jpeg',
      };
    } catch (error) {
      console.warn('[LabNotes] Original photo copy failed, keeping source URI:', error);
      return {
        uri: sourceUri,
        base64: options?.fallbackBase64 ?? undefined,
        mimeType: safeInputMime,
      };
    }
  }

  // 高画质 / 均衡压缩模式（绝不裁剪，仅在明确配置 maxLongEdgePx 时等比限制最大边）
  let tempOutputUri: string | null = null;
  try {
    const loadOpts =
      config.maxLongEdgePx !== null
        ? {
            maxWidth: config.maxLongEdgePx,
            maxHeight: config.maxLongEdgePx,
          }
        : undefined;

    const context = ImageManipulator.manipulate(sourceUri, loadOpts);
    const rendered = await context.renderAsync();
    const saved = await rendered.saveAsync({
      format: SaveFormat.JPEG,
      compress: config.jpegQuality,
      base64: Boolean(options?.needBase64),
    });
    tempOutputUri = saved.uri;

    const destination = new File(photosDir, `${makeImgId()}.jpg`);
    const savedFile = new File(saved.uri);
    await savedFile.copy(destination);

    // 尝试清理 ImageManipulator 在缓存目录生成的临时文件
    if (tempOutputUri && tempOutputUri !== sourceUri && tempOutputUri !== destination.uri) {
      try {
        const tmpFile = new File(tempOutputUri);
        if (tmpFile.exists) tmpFile.delete();
      } catch {
        // ignore temp cleanup error
      }
    }

    return {
      uri: destination.uri,
      base64: saved.base64 ?? options?.fallbackBase64 ?? undefined,
      mimeType: 'image/jpeg',
    };
  } catch (error) {
    console.warn(
      '[LabNotes] ImageManipulator failed, falling back to direct copy:',
      error
    );
    try {
      const ext = safeInputMime.includes('png') ? 'png' : 'jpg';
      const destination = new File(photosDir, `${makeImgId()}.${ext}`);
      const sourceFile = new File(sourceUri);
      await sourceFile.copy(destination);
      return {
        uri: destination.uri,
        base64: options?.fallbackBase64 ?? undefined,
        mimeType: safeInputMime,
      };
    } catch {
      return {
        uri: sourceUri,
        base64: options?.fallbackBase64 ?? undefined,
        mimeType: safeInputMime,
      };
    }
  }
}

/**
 * 删除单张照片、步骤或整个实验后，安全删除不再被任何剩余实验引用的本地照片文件。
 */
export async function deletePhotoFilesIfUnreferenced(
  candidateUris: string[],
  remainingExperiments: Experiment[]
): Promise<number> {
  if (candidateUris.length === 0) return 0;

  const stillReferenced = collectAllReferencedPhotoNames(remainingExperiments);
  let deleted = 0;

  if (Platform.OS === 'web') {
    for (const uri of Array.from(new Set(candidateUris))) {
      if (!isManagedPhotoUri(uri)) continue;
      const filename = extractPhotoFilename(uri);
      if (!filename || stillReferenced.has(filename)) continue;
      const ok = await deleteWebPhoto(filename);
      if (ok) deleted += 1;
    }
    return deleted;
  }

  const photosDir = getPhotosDirectory();

  for (const uri of Array.from(new Set(candidateUris))) {
    if (!isManagedPhotoUri(uri)) continue;
    const filename = extractPhotoFilename(uri);
    if (!filename || stillReferenced.has(filename)) continue;

    try {
      const file = new File(photosDir, filename);
      if (file.exists) {
        file.delete();
        deleted += 1;
      }
    } catch (error) {
      console.warn('[LabNotes] Failed to delete unreferenced photo:', filename, error);
    }
  }

  return deleted;
}

/**
 * 统计本地 labnotes-photos 目录（或 Web IndexedDB）的文件数量、空间占用与孤儿图片情况。
 */
export async function getPhotoStorageStats(
  experiments: Experiment[]
): Promise<PhotoStorageStats> {
  if (Platform.OS === 'web') {
    try {
      const items = await listWebPhotos();
      const referencedNames = collectAllReferencedPhotoNames(experiments);
      let totalFiles = 0;
      let totalBytes = 0;
      let referencedFiles = 0;
      let orphanFiles = 0;
      let orphanBytes = 0;

      for (const item of items) {
        totalFiles += 1;
        totalBytes += item.size;
        if (referencedNames.has(item.filename)) {
          referencedFiles += 1;
        } else {
          orphanFiles += 1;
          orphanBytes += item.size;
        }
      }

      return {
        totalFiles,
        totalBytes,
        referencedFiles,
        orphanFiles,
        orphanBytes,
      };
    } catch (error) {
      console.warn('[LabNotes] Failed to scan web photo stats:', error);
      return {
        totalFiles: 0,
        totalBytes: 0,
        referencedFiles: 0,
        orphanFiles: 0,
        orphanBytes: 0,
      };
    }
  }

  try {
    const photosDir = getPhotosDirectory();
    const entries = photosDir.list();
    const referencedNames = collectAllReferencedPhotoNames(experiments);

    let totalFiles = 0;
    let totalBytes = 0;
    let referencedFiles = 0;
    let orphanFiles = 0;
    let orphanBytes = 0;

    for (const entry of entries) {
      if (entry instanceof File) {
        const size = typeof entry.size === 'number' && entry.size > 0 ? entry.size : 0;
        totalFiles += 1;
        totalBytes += size;
        const filename = extractPhotoFilename(entry.uri);
        if (filename && referencedNames.has(filename)) {
          referencedFiles += 1;
        } else {
          orphanFiles += 1;
          orphanBytes += size;
        }
      }
    }

    return {
      totalFiles,
      totalBytes,
      referencedFiles,
      orphanFiles,
      orphanBytes,
    };
  } catch (error) {
    console.warn('[LabNotes] Failed to scan photo storage stats:', error);
    return {
      totalFiles: 0,
      totalBytes: 0,
      referencedFiles: 0,
      orphanFiles: 0,
      orphanBytes: 0,
    };
  }
}

/**
 * 扫描并清理 labnotes-photos 中所有不再被任何实验引用的孤儿图片文件。
 */
export async function cleanupOrphanPhotos(
  experiments: Experiment[]
): Promise<OrphanCleanupResult> {
  if (Platform.OS === 'web') {
    try {
      const items = await listWebPhotos();
      const referencedNames = collectAllReferencedPhotoNames(experiments);
      let deletedCount = 0;
      let freedBytes = 0;

      for (const item of items) {
        if (referencedNames.has(item.filename)) continue;
        const ok = await deleteWebPhoto(item.filename);
        if (ok) {
          deletedCount += 1;
          freedBytes += item.size;
        }
      }
      return { deletedCount, freedBytes };
    } catch (error) {
      console.warn('[LabNotes] Failed to cleanup web orphan photos:', error);
      return { deletedCount: 0, freedBytes: 0 };
    }
  }

  try {
    const photosDir = getPhotosDirectory();
    const entries = photosDir.list();
    const referencedNames = collectAllReferencedPhotoNames(experiments);

    let deletedCount = 0;
    let freedBytes = 0;

    for (const entry of entries) {
      if (!(entry instanceof File)) continue;
      const filename = extractPhotoFilename(entry.uri);
      if (filename && referencedNames.has(filename)) continue;

      const size = typeof entry.size === 'number' && entry.size > 0 ? entry.size : 0;
      try {
        entry.delete();
        deletedCount += 1;
        freedBytes += size;
      } catch (err) {
        console.warn('[LabNotes] Failed to delete orphan photo:', filename, err);
      }
    }

    return { deletedCount, freedBytes };
  } catch (error) {
    console.warn('[LabNotes] Failed to cleanup orphan photos:', error);
    return { deletedCount: 0, freedBytes: 0 };
  }
}
