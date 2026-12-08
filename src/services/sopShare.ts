import * as Clipboard from 'expo-clipboard';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform, Share } from 'react-native';

import { createId } from '../storage/storage';
import { PersonalSop, SopRecipe, SopStepTemplate } from '../types/lab';
import { formatDateTime } from '../utils/format';

export interface LabNotesSopSharePayload {
  format: 'labnotes-sop';
  schemaVersion: 1;
  sharedBy?: string;
  sharedNote?: string;
  exportedAt: string;
  sop: {
    name: string;
    category: string;
    version: number;
    summary: string;
    keyParameters: string[];
    pitfalls: string[];
    recipes: SopRecipe[];
    steps: Array<{
      title: string;
      instruction: string;
      caution?: string;
      photoRequired: boolean;
      photoPrompt?: string;
      durationMinutes?: number;
    }>;
  };
}

export interface ParsedSharedSopResult {
  sop: PersonalSop;
  sharedBy?: string;
  sharedNote?: string;
  formatDetected: 'passcode' | 'markdown' | 'json';
}

const PASSCODE_PREFIX = '[[LABNOTES_SOP_V1:';
const PASSCODE_SUFFIX = ']]';
const MD_COMMENT_START = '<!-- LABNOTES_SOP_V1';
const MD_COMMENT_END = '-->';

// ============================================================================
// Pure JS UTF-8 <-> Base64 (Works identically on Hermes Android, iOS & Web)
// ============================================================================

const B64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function utf8ToBytes(str: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < str.length; i += 1) {
    let codePoint = str.charCodeAt(i);
    if (codePoint >= 0xd800 && codePoint <= 0xdbff && i + 1 < str.length) {
      const next = str.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        codePoint = ((codePoint - 0xd800) << 10) + (next - 0xdc00) + 0x10000;
        i += 1;
      }
    }
    if (codePoint < 0x80) {
      bytes.push(codePoint);
    } else if (codePoint < 0x800) {
      bytes.push(0xc0 | (codePoint >> 6), 0x80 | (codePoint & 0x3f));
    } else if (codePoint < 0x10000) {
      bytes.push(
        0xe0 | (codePoint >> 12),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f)
      );
    } else {
      bytes.push(
        0xf0 | (codePoint >> 18),
        0x80 | ((codePoint >> 12) & 0x3f),
        0x80 | ((codePoint >> 6) & 0x3f),
        0x80 | (codePoint & 0x3f)
      );
    }
  }
  return bytes;
}

function bytesToUtf8(bytes: number[]): string {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const c = bytes[i++];
    if (c < 0x80) {
      out += String.fromCharCode(c);
    } else if (c >= 0xc0 && c < 0xe0) {
      const c2 = bytes[i++];
      out += String.fromCharCode(((c & 0x1f) << 6) | (c2 & 0x3f));
    } else if (c >= 0xe0 && c < 0xf0) {
      const c2 = bytes[i++];
      const c3 = bytes[i++];
      out += String.fromCharCode(
        ((c & 0x0f) << 12) | ((c2 & 0x3f) << 6) | (c3 & 0x3f)
      );
    } else {
      const c2 = bytes[i++];
      const c3 = bytes[i++];
      const c4 = bytes[i++];
      const cp =
        (((c & 0x07) << 18) |
          ((c2 & 0x3f) << 12) |
          ((c3 & 0x3f) << 6) |
          (c4 & 0x3f)) -
        0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
  }
  return out;
}

function encodeBase64Utf8(str: string): string {
  const bytes = utf8ToBytes(str);
  let output = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (a << 16) | (b << 8) | c;
    output += B64_CHARS[(triple >> 18) & 0x3f];
    output += B64_CHARS[(triple >> 12) & 0x3f];
    output += i + 1 < bytes.length ? B64_CHARS[(triple >> 6) & 0x3f] : '=';
    output += i + 2 < bytes.length ? B64_CHARS[triple & 0x3f] : '=';
  }
  return output;
}

function decodeBase64Utf8(b64: string): string {
  const clean = b64.replace(/[^A-Za-z0-9+/=]/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i += 4) {
    const c1 = B64_CHARS.indexOf(clean[i]);
    const c2 = B64_CHARS.indexOf(clean[i + 1]);
    const c3 = clean[i + 2] === '=' ? -1 : B64_CHARS.indexOf(clean[i + 2]);
    const c4 = clean[i + 3] === '=' ? -1 : B64_CHARS.indexOf(clean[i + 3]);
    if (c1 < 0 || c2 < 0) break;
    bytes.push((c1 << 2) | (c2 >> 4));
    if (c3 >= 0) bytes.push(((c2 & 0x0f) << 4) | (c3 >> 2));
    if (c4 >= 0) bytes.push(((c3 & 0x03) << 6) | c4);
  }
  return bytesToUtf8(bytes);
}

// ============================================================================
// Payload Construction & Dual-Mode Builders
// ============================================================================

function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\r\n]+/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 40);
  return cleaned || 'LabNotes_SOP';
}

export function buildSopSharePayload(
  sop: PersonalSop,
  sharedBy?: string,
  sharedNote?: string
): LabNotesSopSharePayload {
  return {
    format: 'labnotes-sop',
    schemaVersion: 1,
    sharedBy: sharedBy?.trim() || undefined,
    sharedNote: sharedNote?.trim() || undefined,
    exportedAt: new Date().toISOString(),
    sop: {
      name: sop.name,
      category: sop.category,
      version: sop.version,
      summary: sop.summary,
      keyParameters: sop.keyParameters,
      pitfalls: sop.pitfalls,
      recipes: sop.recipes,
      steps: sop.steps.map((s) => ({
        title: s.title,
        instruction: s.instruction,
        caution: s.caution,
        photoRequired: s.photoRequired,
        photoPrompt: s.photoPrompt,
        durationMinutes: s.durationMinutes,
      })),
    },
  };
}

/**
 * 方案 B：生成人类可读 + LabNotes 0-Token 无损可导入的双模 Markdown 文档。
 */
export function buildDualModeSopMarkdown(
  sop: PersonalSop,
  sharedBy?: string,
  sharedNote?: string
): string {
  const payload = buildSopSharePayload(sop, sharedBy, sharedNote);
  const encoded = encodeBase64Utf8(JSON.stringify(payload));

  const lines: string[] = [
    `# ${sop.name} (v${sop.version})`,
    '',
    `- **实验分类**：${sop.category}`,
    `- **更新时间**：${formatDateTime(sop.updatedAt)}`,
  ];

  if (sharedBy?.trim()) {
    lines.push(`- **分享署名**：${sharedBy.trim()}`);
  }
  if (sharedNote?.trim()) {
    lines.push(`- **分享备注**：${sharedNote.trim()}`);
  }

  lines.push('', `> ${sop.summary}`, '');

  if (sop.keyParameters.length > 0) {
    lines.push('## 关键参数', '');
    sop.keyParameters.forEach((p) => lines.push(`- ${p}`));
    lines.push('');
  }

  if (sop.pitfalls.length > 0) {
    lines.push('## 避坑清单', '');
    sop.pitfalls.forEach((p) => lines.push(`- ⚠️ ${p}`));
    lines.push('');
  }

  if (sop.recipes.length > 0) {
    lines.push('## 试剂配方', '');
    sop.recipes.forEach((recipe) => {
      lines.push(`### ${recipe.name}（基准体积：${recipe.baseVolume}）`, '');
      lines.push('| 组分 | 用量 | 备注 |');
      lines.push('| :--- | :--- | :--- |');
      recipe.ingredients.forEach((ing) => {
        lines.push(
          `| ${ing.name} | ${ing.amount} ${ing.unit} | ${ing.note || '-'} |`
        );
      });
      lines.push('');
    });
  }

  lines.push('## 标准执行步骤', '');
  sop.steps.forEach((step) => {
    const durationTag = step.durationMinutes
      ? `（约 ${step.durationMinutes} 分钟）`
      : '';
    lines.push(`### ${step.order}. ${step.title}${durationTag}`);
    lines.push(step.instruction);
    if (step.caution) {
      lines.push(`- **注意**：${step.caution}`);
    }
    if (step.photoRequired) {
      lines.push(
        `- **📷 必拍打卡点**：${step.photoPrompt || '拍摄本步骤关键状态留档'}`
      );
    }
    lines.push('');
  });

  lines.push(
    '---',
    '*本文件由 LabNotes 生成，可直接阅读；在 LabNotes App 中选择此 `.md` 文件即可 0 Token 无损导入为可执行 SOP。*',
    '',
    MD_COMMENT_START,
    encoded,
    MD_COMMENT_END
  );

  return lines.join('\n');
}

/**
 * 方案 C：生成适合微信私聊粘贴的「极简摘要 + 紧凑口令」文本。
 */
export function buildWeChatSopPasscode(
  sop: PersonalSop,
  sharedBy?: string,
  sharedNote?: string
): string {
  const payload = buildSopSharePayload(sop, sharedBy, sharedNote);
  const encoded = encodeBase64Utf8(JSON.stringify(payload));
  const photoCount = sop.steps.filter((s) => s.photoRequired).length;

  const metaParts = [`${sop.steps.length}步`, `${photoCount}必拍`];
  if (sop.recipes.length > 0) metaParts.push(`${sop.recipes.length}配方`);
  if (sop.pitfalls.length > 0) metaParts.push(`${sop.pitfalls.length}避坑`);

  const lines: string[] = [
    `🧪 【LabNotes 实验 SOP 分享】`,
    `📌 ${sop.name}（v${sop.version} · ${sop.category}）`,
    `📋 包含：${metaParts.join(' · ')}`,
  ];
  if (sharedBy?.trim() || sharedNote?.trim()) {
    lines.push(
      `👤 ${[sharedBy?.trim(), sharedNote?.trim()].filter(Boolean).join('：')}`
    );
  }
  lines.push(
    `💡 复制整条消息，打开 LabNotes「SOP 技能 → 导入」即可 0 Token 一键无损导入：`,
    `${PASSCODE_PREFIX}${encoded}${PASSCODE_SUFFIX}`
  );

  return lines.join('\n');
}

// ============================================================================
// System Share & Clipboard Actions
// ============================================================================

async function shareTextFileToSystem(
  content: string,
  filename: string,
  mimeType: string,
  uti: string,
  dialogTitle: string
): Promise<{ ok: boolean; message: string }> {
  if (Platform.OS === 'web') {
    if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
      const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      return { ok: true, message: `已下载分享文件：${filename}` };
    }
    return { ok: false, message: '当前浏览器不支持自动下载。' };
  }

  const target = new File(Paths.cache, filename);
  target.create({ intermediates: true, overwrite: true });
  await target.write(content, { encoding: 'utf8' });

  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(target.uri, {
      mimeType,
      dialogTitle,
      UTI: uti,
    });
    return {
      ok: true,
      message: `已通过系统分享发送 ${filename}（对方可直接阅读或在 LabNotes 中 0 Token 导入）。`,
    };
  }

  return { ok: true, message: `文件已保存至：${target.uri}` };
}

export async function shareSopAsDualMarkdown(
  sop: PersonalSop,
  sharedBy?: string,
  sharedNote?: string
): Promise<{ ok: boolean; message: string }> {
  const md = buildDualModeSopMarkdown(sop, sharedBy, sharedNote);
  const filename = `LabNotes_SOP_${sanitizeFilename(sop.name)}_v${sop.version}.md`;
  return shareTextFileToSystem(
    md,
    filename,
    'text/markdown',
    'net.daringfireball.markdown',
    `分享 SOP（可读且可导入）：${sop.name}`
  );
}

export async function shareSopAsJsonFile(
  sop: PersonalSop,
  sharedBy?: string,
  sharedNote?: string
): Promise<{ ok: boolean; message: string }> {
  const payload = buildSopSharePayload(sop, sharedBy, sharedNote);
  const json = JSON.stringify(payload, null, 2);
  const filename = `LabNotes_SOP_${sanitizeFilename(sop.name)}_v${sop.version}.labnotes.json`;
  return shareTextFileToSystem(
    json,
    filename,
    'application/json',
    'public.json',
    `分享 SOP JSON 数据包：${sop.name}`
  );
}

export async function copySopPasscode(
  sop: PersonalSop,
  sharedBy?: string,
  sharedNote?: string
): Promise<{ ok: boolean; message: string; passcodeText: string }> {
  const passcodeText = buildWeChatSopPasscode(sop, sharedBy, sharedNote);
  await Clipboard.setStringAsync(passcodeText);
  return {
    ok: true,
    passcodeText,
    message: '已复制 SOP 分享口令到剪贴板！直接去微信粘贴发送给同学即可。',
  };
}

export async function shareSopPasscodeNative(
  sop: PersonalSop,
  sharedBy?: string,
  sharedNote?: string
): Promise<{ ok: boolean; message: string }> {
  const passcodeText = buildWeChatSopPasscode(sop, sharedBy, sharedNote);
  if (Platform.OS === 'web') {
    await Clipboard.setStringAsync(passcodeText);
    return {
      ok: true,
      message: '已复制 SOP 分享口令到剪贴板，可直接粘贴到微信发送。',
    };
  }
  await Share.share({
    title: `分享实验 SOP：${sop.name}`,
    message: passcodeText,
  });
  return { ok: true, message: '已唤起系统文本分享。' };
}

// ============================================================================
// Zero-Token Lossless Importer (Passcode / Dual-Mode .md / .json)
// ============================================================================

function hydratePayloadToSop(
  rawObj: unknown,
  formatDetected: ParsedSharedSopResult['formatDetected']
): ParsedSharedSopResult | null {
  if (!rawObj || typeof rawObj !== 'object') return null;
  const obj = rawObj as Record<string, unknown>;

  let sopData: Record<string, unknown> | null = null;
  let sharedBy: string | undefined;
  let sharedNote: string | undefined;

  if (obj.format === 'labnotes-sop' && obj.sop && typeof obj.sop === 'object') {
    sopData = obj.sop as Record<string, unknown>;
    sharedBy = typeof obj.sharedBy === 'string' ? obj.sharedBy.trim() || undefined : undefined;
    sharedNote =
      typeof obj.sharedNote === 'string' ? obj.sharedNote.trim() || undefined : undefined;
  } else if (typeof obj.name === 'string' && Array.isArray(obj.steps)) {
    // 兼容直接导出的裸 SOP JSON 对象
    sopData = obj;
  }

  if (!sopData || typeof sopData.name !== 'string' || !Array.isArray(sopData.steps)) {
    return null;
  }

  const rawSteps = sopData.steps as Array<Record<string, unknown>>;
  if (rawSteps.length === 0) return null;

  const steps: SopStepTemplate[] = rawSteps.map((s, idx) => ({
    id: createId(`sop_step_${idx + 1}`),
    order: idx + 1,
    title: typeof s.title === 'string' && s.title.trim() ? s.title.trim() : `步骤 ${idx + 1}`,
    instruction:
      typeof s.instruction === 'string' && s.instruction.trim()
        ? s.instruction.trim()
        : '按 SOP 要求执行本步骤。',
    caution:
      typeof s.caution === 'string' && s.caution.trim() ? s.caution.trim() : undefined,
    photoRequired: Boolean(s.photoRequired),
    photoPrompt:
      Boolean(s.photoRequired) && typeof s.photoPrompt === 'string' && s.photoPrompt.trim()
        ? s.photoPrompt.trim()
        : Boolean(s.photoRequired)
        ? '拍摄本步骤关键操作或结果留档。'
        : undefined,
    durationMinutes:
      typeof s.durationMinutes === 'number' && s.durationMinutes > 0
        ? Math.round(s.durationMinutes)
        : undefined,
  }));

  const recipes: SopRecipe[] = Array.isArray(sopData.recipes)
    ? (sopData.recipes as Array<Record<string, unknown>>)
        .filter((r) => r && typeof r.name === 'string' && Array.isArray(r.ingredients))
        .map((r) => ({
          name: String(r.name).trim(),
          baseVolume:
            typeof r.baseVolume === 'string' && r.baseVolume.trim()
              ? r.baseVolume.trim()
              : '100 mL',
          ingredients: (r.ingredients as Array<Record<string, unknown>>)
            .filter((ing) => ing && typeof ing.name === 'string')
            .map((ing) => ({
              name: String(ing.name).trim(),
              amount: String(ing.amount ?? '').trim(),
              unit: String(ing.unit ?? '').trim(),
              note:
                typeof ing.note === 'string' && ing.note.trim()
                  ? ing.note.trim()
                  : undefined,
            })),
        }))
    : [];

  const toStringList = (v: unknown): string[] =>
    Array.isArray(v)
      ? v.map((item) => (typeof item === 'string' ? item.trim() : '')).filter(Boolean)
      : [];

  const now = new Date().toISOString();
  const baseSummary =
    typeof sopData.summary === 'string' && sopData.summary.trim()
      ? sopData.summary.trim()
      : '通过 LabNotes 分享导入的标准实验 SOP。';
  const finalSummary = sharedNote
    ? `${baseSummary}\n（分享备注：${sharedNote}）`
    : baseSummary;

  const sop: PersonalSop = {
    id: createId('sop'),
    name: sopData.name.trim(),
    category:
      typeof sopData.category === 'string' && sopData.category.trim()
        ? sopData.category.trim()
        : '导入 SOP',
    version:
      typeof sopData.version === 'number' && sopData.version >= 1
        ? Math.round(sopData.version)
        : 1,
    summary: finalSummary,
    origin: 'imported',
    sharedBy,
    sourceExperimentIds: [],
    keyParameters: toStringList(sopData.keyParameters),
    pitfalls: toStringList(sopData.pitfalls),
    recipes,
    steps,
    createdAt: now,
    updatedAt: now,
  };

  return { sop, sharedBy, sharedNote, formatDetected };
}

/**
 * 0-Token 自动识别并无损解析：微信口令 / 双模 .md 文件 / .json 文件。
 * 若不是 LabNotes 标准分享格式，返回 null（调用方可平滑降级到 AI 解析）。
 */
export function tryParseSharedSop(rawInput: string): ParsedSharedSopResult | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // 1. 识别微信分享口令 [[LABNOTES_SOP_V1:...]]
  const passStart = trimmed.indexOf(PASSCODE_PREFIX);
  if (passStart >= 0) {
    const afterStart = passStart + PASSCODE_PREFIX.length;
    const passEnd = trimmed.indexOf(PASSCODE_SUFFIX, afterStart);
    if (passEnd > afterStart) {
      const encoded = trimmed.slice(afterStart, passEnd).trim();
      try {
        const jsonStr = decodeBase64Utf8(encoded);
        const parsed = JSON.parse(jsonStr);
        const hydrated = hydratePayloadToSop(parsed, 'passcode');
        if (hydrated) return hydrated;
      } catch {
        // continue trying other formats
      }
    }
  }

  // 2. 识别双模 Markdown 文件末尾的 <!-- LABNOTES_SOP_V1 ... -->
  const mdStart = trimmed.indexOf(MD_COMMENT_START);
  if (mdStart >= 0) {
    const afterStart = mdStart + MD_COMMENT_START.length;
    const mdEnd = trimmed.indexOf(MD_COMMENT_END, afterStart);
    if (mdEnd > afterStart) {
      const encoded = trimmed.slice(afterStart, mdEnd).trim();
      try {
        const jsonStr = decodeBase64Utf8(encoded);
        const parsed = JSON.parse(jsonStr);
        const hydrated = hydratePayloadToSop(parsed, 'markdown');
        if (hydrated) return hydrated;
      } catch {
        // continue
      }
    }
  }

  // 3. 识别纯 JSON 文件或粘贴的 JSON 字符串
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed);
      const hydrated = hydratePayloadToSop(parsed, 'json');
      if (hydrated) return hydrated;
    } catch {
      return null;
    }
  }

  return null;
}

export async function pickSopDocumentFile(): Promise<{
  canceled: boolean;
  fileName?: string;
  content?: string;
}> {
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (result.canceled || !result.assets?.[0]) {
    return { canceled: true };
  }

  const asset = result.assets[0];
  let content = '';

  if (Platform.OS === 'web') {
    if (asset.file) {
      content = await asset.file.text();
    } else if (asset.uri) {
      const res = await fetch(asset.uri);
      content = await res.text();
    }
  } else {
    try {
      const file = new File(asset.uri);
      content = await file.text();
    } catch {
      const res = await fetch(asset.uri);
      content = await res.text();
    }
  }

  return {
    canceled: false,
    fileName: asset.name,
    content,
  };
}
