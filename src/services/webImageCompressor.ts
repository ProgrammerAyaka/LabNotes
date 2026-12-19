import { ImageCompressionConfig } from '../config/imageConfig';
import { blobToBase64 } from './webPhotoStore';

export interface CompressedWebPhoto {
  blob: Blob;
  base64?: string;
  mimeType: string;
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('浏览器无法解码所选图片'));
    img.src = src;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('Canvas 导出图片失败'));
        }
      },
      mimeType,
      quality
    );
  });
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const clean = base64.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

/**
 * 浏览器端无裁剪图片压缩：
 * - original 档位：直接保留原始 Blob；
 * - high / balanced 档位：用 HTML5 Canvas 按配置等比缩放（不裁剪）并以 JPEG 压缩。
 */
export async function compressWebImage(
  sourceUri: string,
  config: ImageCompressionConfig,
  options?: {
    fallbackBase64?: string | null;
    mimeType?: string | null;
    needBase64?: boolean;
  }
): Promise<CompressedWebPhoto> {
  const safeInputMime = options?.mimeType || 'image/jpeg';

  const getOriginalBlob = async (): Promise<Blob> => {
    if (options?.fallbackBase64) {
      return base64ToBlob(options.fallbackBase64, safeInputMime);
    }
    const resp = await fetch(sourceUri);
    return await resp.blob();
  };

  if (config.preset === 'original' || typeof document === 'undefined') {
    const blob = await getOriginalBlob();
    const mimeType = blob.type || safeInputMime;
    const base64 = options?.needBase64
      ? options.fallbackBase64 || (await blobToBase64(blob))
      : undefined;
    return { blob, base64, mimeType };
  }

  let objectUrlToRevoke: string | null = null;
  try {
    let imgSrc = sourceUri;
    if (!imgSrc && options?.fallbackBase64) {
      imgSrc = `data:${safeInputMime};base64,${options.fallbackBase64}`;
    } else if (imgSrc.startsWith('blob:') || imgSrc.startsWith('data:')) {
      // use directly
    } else {
      const origBlob = await getOriginalBlob();
      objectUrlToRevoke = URL.createObjectURL(origBlob);
      imgSrc = objectUrlToRevoke;
    }

    const img = await loadHtmlImage(imgSrc);
    const naturalW = img.naturalWidth || img.width;
    const naturalH = img.naturalHeight || img.height;

    if (!naturalW || !naturalH) {
      throw new Error('图片尺寸无效');
    }

    let targetW = naturalW;
    let targetH = naturalH;

    // Web 端即使在 high 档位，对超高像素手机原图（> 3200px）也做温和上限保护以防移动端 Canvas OOM
    const maxEdge = config.maxLongEdgePx ?? 3200;
    const longEdge = Math.max(naturalW, naturalH);
    if (longEdge > maxEdge) {
      const ratio = maxEdge / longEdge;
      targetW = Math.max(1, Math.round(naturalW * ratio));
      targetH = Math.max(1, Math.round(naturalH * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('浏览器 Canvas 上下文不可用');
    }

    // 填充白底，防止透明 PNG 转 JPEG 变黑底
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const blob = await canvasToBlob(canvas, 'image/jpeg', config.jpegQuality);
    const base64 = options?.needBase64 ? await blobToBase64(blob) : undefined;
    return { blob, base64, mimeType: 'image/jpeg' };
  } catch (err) {
    console.warn('[LabNotes] Web canvas compression failed, keeping original:', err);
    const blob = await getOriginalBlob();
    const mimeType = blob.type || safeInputMime;
    const base64 = options?.needBase64
      ? options.fallbackBase64 || (await blobToBase64(blob))
      : undefined;
    return { blob, base64, mimeType };
  } finally {
    if (objectUrlToRevoke && typeof URL !== 'undefined') {
      URL.revokeObjectURL(objectUrlToRevoke);
    }
  }
}
