export interface WebPickedImageAsset {
  uri: string;
  mimeType: string;
  fileName: string;
  size: number;
}

/**
 * Web / 移动端 PWA 专用选图与后置相机调用：
 * - source === 'camera'：设置 capture="environment"，在 iOS Safari 与 Android Chrome 中直接唤起后置摄像头拍照；
 * - source === 'library'：打开系统相册/文件选择器，支持多选。
 */
export function pickWebImages(
  source: 'camera' | 'library',
  options?: { multiple?: boolean; maxCount?: number }
): Promise<WebPickedImageAsset[]> {
  if (typeof document === 'undefined') {
    return Promise.resolve([]);
  }

  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.top = '-9999px';
    input.style.opacity = '0';

    if (source === 'camera') {
      input.setAttribute('capture', 'environment');
    } else if (options?.multiple) {
      input.multiple = true;
    }

    let settled = false;
    const cleanup = () => {
      if (input.parentNode) {
        input.parentNode.removeChild(input);
      }
      window.removeEventListener('focus', handleWindowFocus);
    };

    const finish = (assets: WebPickedImageAsset[]) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(assets);
    };

    const handleWindowFocus = () => {
      // 用户关闭系统相机/相册未选择任何文件时，焦点回到窗口后延迟释放 Promise
      setTimeout(() => {
        if (!settled && (!input.files || input.files.length === 0)) {
          finish([]);
        }
      }, 600);
    };

    input.addEventListener('change', () => {
      const files = Array.from(input.files || []);
      const limited =
        options?.maxCount && options.maxCount > 0
          ? files.slice(0, options.maxCount)
          : files;

      const assets: WebPickedImageAsset[] = limited.map((file) => ({
        uri: URL.createObjectURL(file),
        mimeType: file.type || 'image/jpeg',
        fileName: file.name || `photo_${Date.now()}.jpg`,
        size: file.size,
      }));
      finish(assets);
    });

    input.addEventListener('cancel', () => finish([]));

    document.body.appendChild(input);
    window.addEventListener('focus', handleWindowFocus);
    input.click();
  });
}
