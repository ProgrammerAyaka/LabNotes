export function formatDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return iso;
  }
}

export function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return '';
  }
}

export function captionSourceLabel(
  source: 'vision' | 'context' | 'mock' | 'manual'
): string {
  switch (source) {
    case 'vision':
      return 'AI 识图图注';
    case 'context':
      return 'AI 上下文图注';
    case 'mock':
      return '演示模式图注';
    case 'manual':
      return '手动编辑';
  }
}
