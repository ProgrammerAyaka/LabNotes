import AsyncStorage from '@react-native-async-storage/async-storage';

export type ImageQualityPreset = 'high' | 'balanced' | 'original';

export interface ImageCompressionConfig {
  preset: ImageQualityPreset;
  /** JPEG 压缩质量（0.5 ~ 1.0），在 preset !== 'original' 时生效；绝不裁剪画面 */
  jpegQuality: number;
  /** 可选最大长边限制（像素）；null 表示保持原始分辨率不缩放 */
  maxLongEdgePx: number | null;
}

const IMAGE_CONFIG_KEY = '@labnotes/image_compression_config_v1';

export const IMAGE_QUALITY_PRESETS: Record<
  ImageQualityPreset,
  ImageCompressionConfig & { label: string; description: string }
> = {
  high: {
    preset: 'high',
    jpegQuality: 0.85,
    maxLongEdgePx: null,
    label: '高画质保真（推荐）',
    description: '不裁剪、保留原分辨率，以高画质 JPEG 保存（约省 50–70% 体积）',
  },
  balanced: {
    preset: 'balanced',
    jpegQuality: 0.78,
    maxLongEdgePx: 2048,
    label: '均衡省空间',
    description: '不裁剪，长边超过 2048px 时等比缩放并压缩，适合长期大量拍照留档',
  },
  original: {
    preset: 'original',
    jpegQuality: 1.0,
    maxLongEdgePx: null,
    label: '原图直存（不压缩）',
    description: '完全保留相机/相册原文件，画质零损失但占用空间较大',
  },
};

export const DEFAULT_IMAGE_CONFIG: ImageCompressionConfig = {
  preset: 'high',
  jpegQuality: IMAGE_QUALITY_PRESETS.high.jpegQuality,
  maxLongEdgePx: IMAGE_QUALITY_PRESETS.high.maxLongEdgePx,
};

let cachedConfig: ImageCompressionConfig | null = null;

export function clampJpegQuality(q: number): number {
  if (!Number.isFinite(q)) return DEFAULT_IMAGE_CONFIG.jpegQuality;
  return Math.round(Math.min(1, Math.max(0.5, q)) * 100) / 100;
}

export async function loadImageCompressionConfig(): Promise<ImageCompressionConfig> {
  if (cachedConfig) return cachedConfig;
  try {
    const raw = await AsyncStorage.getItem(IMAGE_CONFIG_KEY);
    if (!raw) {
      cachedConfig = { ...DEFAULT_IMAGE_CONFIG };
      return cachedConfig;
    }
    const parsed = JSON.parse(raw) as Partial<ImageCompressionConfig>;
    const preset: ImageQualityPreset =
      parsed.preset === 'high' ||
      parsed.preset === 'balanced' ||
      parsed.preset === 'original'
        ? parsed.preset
        : 'high';
    const base = IMAGE_QUALITY_PRESETS[preset];
    cachedConfig = {
      preset,
      jpegQuality:
        typeof parsed.jpegQuality === 'number'
          ? clampJpegQuality(parsed.jpegQuality)
          : base.jpegQuality,
      maxLongEdgePx:
        parsed.maxLongEdgePx === null ||
        (typeof parsed.maxLongEdgePx === 'number' && parsed.maxLongEdgePx >= 800)
          ? parsed.maxLongEdgePx
          : base.maxLongEdgePx,
    };
    return cachedConfig;
  } catch (error) {
    console.warn('[LabNotes] Failed to load image compression config:', error);
    cachedConfig = { ...DEFAULT_IMAGE_CONFIG };
    return cachedConfig;
  }
}

export async function saveImageCompressionConfig(
  config: ImageCompressionConfig
): Promise<ImageCompressionConfig> {
  const sanitized: ImageCompressionConfig = {
    preset: config.preset,
    jpegQuality:
      config.preset === 'original' ? 1.0 : clampJpegQuality(config.jpegQuality),
    maxLongEdgePx:
      config.preset === 'original' ? null : config.maxLongEdgePx,
  };
  cachedConfig = sanitized;
  try {
    await AsyncStorage.setItem(IMAGE_CONFIG_KEY, JSON.stringify(sanitized));
  } catch (error) {
    console.warn('[LabNotes] Failed to save image compression config:', error);
  }
  return sanitized;
}
