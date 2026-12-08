import { ExperimentStep } from '../types/lab';

/**
 * 从步骤的 durationMinutes 或步骤标题/说明文本中智能识别建议倒计时（返回秒数）。
 * 支持：如 "5–10 分钟"（取前者 5min）、"30 min"、"1.5 小时"、"90 秒" 等常见湿实验写法。
 */
export function detectStepDurationSeconds(step: ExperimentStep): number | null {
  if (step.durationMinutes && step.durationMinutes > 0) {
    return Math.round(step.durationMinutes * 60);
  }

  const text = `${step.title} ${step.instruction}`;

  // 匹配分钟：如 "20–30 min"、"10分钟"、"5-10分钟"、"15 mins"
  const minMatch = text.match(
    /(\d+(?:\.\d+)?)\s*(?:[-~–—至到]\s*\d+(?:\.\d+)?)?\s*(?:分钟|分(?!离|子|层|装|析|类)|mins?|minutes?)/i
  );
  if (minMatch) {
    const val = Number.parseFloat(minMatch[1]);
    if (Number.isFinite(val) && val > 0 && val <= 600) {
      return Math.round(val * 60);
    }
  }

  // 匹配小时：如 "1.5 小时"、"2 h"、"1-2小时"
  const hourMatch = text.match(
    /(\d+(?:\.\d+)?)\s*(?:[-~–—至到]\s*\d+(?:\.\d+)?)?\s*(?:小时|hrs?|hours?|h(?![a-z]))/i
  );
  if (hourMatch) {
    const val = Number.parseFloat(hourMatch[1]);
    if (Number.isFinite(val) && val > 0 && val <= 24) {
      return Math.round(val * 3600);
    }
  }

  // 匹配秒：如 "30 秒"、"45 s"、"60 sec"
  const secMatch = text.match(
    /(\d+(?:\.\d+)?)\s*(?:[-~–—至到]\s*\d+(?:\.\d+)?)?\s*(?:秒|secs?|seconds?|s(?![a-z]))/i
  );
  if (secMatch) {
    const val = Number.parseFloat(secMatch[1]);
    if (Number.isFinite(val) && val >= 5 && val <= 3600) {
      return Math.round(val);
    }
  }

  return null;
}

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.ceil(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

export function formatDurationLabel(totalSeconds: number): string {
  if (totalSeconds >= 3600 && totalSeconds % 3600 === 0) {
    return `${totalSeconds / 3600} 小时`;
  }
  if (totalSeconds >= 60) {
    const mins = Math.round((totalSeconds / 60) * 10) / 10;
    return `${mins} 分钟`;
  }
  return `${totalSeconds} 秒`;
}
