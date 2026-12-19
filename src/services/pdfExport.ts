import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { readPhotoBase64 } from '../storage/storage';
import { Experiment, PersonalSop } from '../types/lab';
import { captionSourceLabel, formatDateTime, formatShortTime } from '../utils/format';
import { isWebIdbPhotoUri, readWebPhotoBase64 } from './webPhotoStore';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatParagraphHtml(text: string): string {
  return escapeHtml(text).replace(/\r?\n/g, '<br/>');
}

function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\r\n]+/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 40);
  return cleaned || 'LabNotes_Report';
}

async function resolveImageDataUrl(uri: string): Promise<string | null> {
  if (!uri) return null;
  if (uri.startsWith('data:')) return uri;
  if (Platform.OS === 'web') {
    if (isWebIdbPhotoUri(uri)) {
      const res = await readWebPhotoBase64(uri);
      if (!res) return null;
      return `data:${res.mimeType};base64,${res.base64}`;
    }
    return uri;
  }

  const base64 = await readPhotoBase64(uri);
  if (!base64) return null;
  const mime = uri.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg';
  return `data:${mime};base64,${base64}`;
}

async function buildReportHtml(
  experiment: Experiment,
  projectName?: string
): Promise<string> {
  const report = experiment.report;
  const doneCount = experiment.steps.filter((s) => s.completed).length;

  const allFigures = experiment.steps.flatMap((step) =>
    step.photos.map((photo) => ({
      stepOrder: step.order,
      stepTitle: step.title,
      photo,
    }))
  );

  const figureHtmlParts = await Promise.all(
    allFigures.map(async (fig, idx) => {
      const imgSrc = await resolveImageDataUrl(fig.photo.uri);
      const imgTag = imgSrc
        ? `<img src="${imgSrc}" class="figure-img" />`
        : `<div class="figure-missing">（图片文件未找到）</div>`;
      const diag = fig.photo.diagnosis;
      const diagHtml = diag
        ? `<div class="figure-diag ${diag.assessment}">
            <strong>AI 质检诊断（${
              diag.assessment === 'normal'
                ? '结果正常'
                : diag.assessment === 'issue'
                ? '检测到异常'
                : '需留意细节'
            }）：</strong>${escapeHtml(diag.summary)}
            ${
              diag.suggestions.length > 0
                ? `<div class="figure-diag-sub">建议：${escapeHtml(diag.suggestions.join('；'))}</div>`
                : ''
            }
          </div>`
        : '';

      return `
        <div class="figure-card">
          ${imgTag}
          <div class="figure-meta">
            <div class="figure-header">
              <strong>图 ${idx + 1} · 第 ${fig.stepOrder} 步 ${escapeHtml(fig.stepTitle)}</strong>
              <span class="pill">${escapeHtml(captionSourceLabel(fig.photo.captionSource))}</span>
            </div>
            <div class="figure-caption">${formatParagraphHtml(fig.photo.caption)}</div>
            ${diagHtml}
            ${
              fig.photo.userNote
                ? `<div class="figure-raw">现场碎字：${escapeHtml(fig.photo.userNote)}</div>`
                : ''
            }
          </div>
        </div>
      `;
    })
  );

  const rawStepsHtml = experiment.steps
    .map((step) => {
      const notesHtml =
        step.rawNotes.length > 0
          ? `<ul class="raw-list">${step.rawNotes
              .map(
                (n) =>
                  `<li><span class="time">[${escapeHtml(formatShortTime(n.createdAt))}]</span> ${escapeHtml(n.rawText)}</li>`
              )
              .join('')}</ul>`
          : `<div class="muted">无原始碎字备注</div>`;

      return `
        <div class="raw-step">
          <div class="raw-step-title">
            ${step.order}. ${escapeHtml(step.title)}
            <span class="status-tag ${step.completed ? 'done' : 'pending'}">
              ${step.completed ? '已完成' : '未勾选'}
            </span>
          </div>
          ${
            step.aiRefinedDescription
              ? `<div class="raw-refined">规范记录：${formatParagraphHtml(step.aiRefinedDescription)}</div>`
              : ''
          }
          ${notesHtml}
        </div>
      `;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(experiment.title)} - LabNotes 实验报告</title>
  <style>
    @page {
      size: A4;
      margin: 16mm 14mm;
    }
    * {
      box-sizing: border-box;
    }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif;
      color: #132226;
      background: #ffffff;
      margin: 0;
      padding: 0;
      font-size: 13px;
      line-height: 1.65;
    }
    .doc-header {
      border-bottom: 2px solid #0D7A6F;
      padding-bottom: 12px;
      margin-bottom: 18px;
    }
    .brand {
      font-size: 10px;
      letter-spacing: 1.2px;
      font-weight: 700;
      color: #0D7A6F;
      text-transform: uppercase;
      margin-bottom: 4px;
    }
    h1 {
      margin: 0 0 8px 0;
      font-size: 21px;
      line-height: 1.3;
      color: #132226;
    }
    .meta-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 14px;
      font-size: 11.5px;
      color: #4B6066;
    }
    .meta-badge {
      display: inline-block;
      background: #E3F4F1;
      color: #095B53;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 4px;
    }
    .project-badge {
      display: inline-block;
      background: #EEF2FF;
      color: #3730A3;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 4px;
    }
    .section {
      margin-bottom: 16px;
      padding: 12px 14px;
      border: 1px solid #D8E3E0;
      border-radius: 8px;
      background: #FAFDFC;
      page-break-inside: avoid;
    }
    .section.allow-break {
      page-break-inside: auto;
    }
    .section.anomaly {
      background: #FFFBF4;
      border-color: #F5D099;
    }
    .section-title {
      font-size: 14px;
      font-weight: 700;
      color: #095B53;
      margin: 0 0 8px 0;
      padding-bottom: 4px;
      border-bottom: 1px solid #E4ECEA;
    }
    .section.anomaly .section-title {
      color: #B45309;
      border-bottom-color: #F5DFB8;
    }
    .body-text {
      color: #132226;
      word-break: break-word;
    }
    .figures-grid {
      margin-top: 12px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .figure-card {
      border: 1px solid #D8E3E0;
      border-radius: 8px;
      overflow: hidden;
      background: #ffffff;
      page-break-inside: avoid;
    }
    .figure-img {
      display: block;
      width: 100%;
      max-height: 290px;
      object-fit: contain;
      background: #101A1D;
    }
    .figure-missing {
      padding: 24px;
      text-align: center;
      color: #788C91;
      background: #F4F7F6;
    }
    .figure-meta {
      padding: 10px 12px;
    }
    .figure-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      margin-bottom: 4px;
      font-size: 12px;
    }
    .pill {
      background: #E3F4F1;
      color: #095B53;
      padding: 1px 7px;
      border-radius: 999px;
      font-size: 10.5px;
      font-weight: 600;
    }
    .figure-caption {
      font-size: 12.5px;
      color: #24383E;
    }
    .figure-raw {
      margin-top: 5px;
      font-size: 11px;
      color: #788C91;
    }
    .figure-diag {
      margin-top: 7px;
      padding: 7px 9px;
      border-radius: 6px;
      font-size: 11.5px;
      line-height: 1.5;
      border: 1px solid #D8E3E0;
      background: #F4F7F6;
    }
    .figure-diag.normal {
      background: #E6F6EE;
      border-color: #B4E4CA;
      color: #165B39;
    }
    .figure-diag.warning {
      background: #FEF3E2;
      border-color: #F5D099;
      color: #8C4D04;
    }
    .figure-diag.issue {
      background: #FDECEB;
      border-color: #F3C0BD;
      color: #9A2620;
    }
    .figure-diag-sub {
      margin-top: 3px;
      font-size: 11px;
    }
    .raw-step {
      padding: 8px 0;
      border-bottom: 1px dashed #DCE4E2;
      page-break-inside: avoid;
    }
    .raw-step:last-child {
      border-bottom: none;
    }
    .raw-step-title {
      font-weight: 700;
      font-size: 12.5px;
      margin-bottom: 3px;
    }
    .status-tag {
      display: inline-block;
      font-size: 10px;
      padding: 1px 6px;
      border-radius: 999px;
      margin-left: 6px;
      font-weight: 600;
    }
    .status-tag.done {
      background: #E6F6EE;
      color: #16794B;
    }
    .status-tag.pending {
      background: #F1F5F4;
      color: #64748B;
    }
    .raw-refined {
      font-size: 12px;
      color: #095B53;
      margin-bottom: 3px;
    }
    .raw-list {
      margin: 3px 0 0 0;
      padding-left: 18px;
      font-size: 11.5px;
      color: #4B6066;
    }
    .time {
      color: #788C91;
    }
    .muted {
      font-size: 11.5px;
      color: #8CA0A5;
    }
    .footer {
      margin-top: 20px;
      text-align: center;
      font-size: 10.5px;
      color: #8CA0A5;
    }
  </style>
</head>
<body>
  <div class="doc-header">
    <div class="brand">LABNOTES · STRUCTURED LAB REPORT</div>
    <h1>${escapeHtml(experiment.title)}</h1>
    <div class="meta-grid">
      ${projectName ? `<span class="project-badge">所属项目：${escapeHtml(projectName)}</span>` : ''}
      <span class="meta-badge">${escapeHtml(experiment.category)}</span>
      <span>归档时间：${escapeHtml(formatDateTime(experiment.completedAt || experiment.updatedAt))}</span>
      <span>步骤完成：${doneCount}/${experiment.steps.length}</span>
      <span>实验图表：${allFigures.length} 张</span>
    </div>
  </div>

  <div class="section">
    <h2 class="section-title">一、实验目的</h2>
    <div class="body-text">${formatParagraphHtml(report?.purpose || experiment.purpose)}</div>
  </div>

  <div class="section allow-break">
    <h2 class="section-title">二、操作流程回顾</h2>
    <div class="body-text">${formatParagraphHtml(report?.procedureSummary || '暂无流程总结。')}</div>
  </div>

  <div class="section allow-break">
    <h2 class="section-title">三、结果与图表记录</h2>
    <div class="body-text">${formatParagraphHtml(report?.resultsOverview || '暂无结果综述。')}</div>
    ${
      figureHtmlParts.length > 0
        ? `<div class="figures-grid">${figureHtmlParts.join('')}</div>`
        : ''
    }
  </div>

  <div class="section anomaly">
    <h2 class="section-title">四、异常情况与备注</h2>
    <div class="body-text">${formatParagraphHtml(report?.anomaliesAndNotes || '未记录显著异常。')}</div>
  </div>

  ${
    report?.nextSteps
      ? `<div class="section">
          <h2 class="section-title">五、后续建议与复盘提醒</h2>
          <div class="body-text">${formatParagraphHtml(report.nextSteps)}</div>
        </div>`
      : ''
  }

  <div class="section allow-break">
    <h2 class="section-title">附：原始台前步骤与碎字留痕</h2>
    ${rawStepsHtml}
  </div>

  <div class="footer">由 LabNotes 生成 · ${escapeHtml(formatDateTime(new Date().toISOString()))}</div>
</body>
</html>`;
}

export async function exportReportToPdf(
  experiment: Experiment,
  projectName?: string
): Promise<{ ok: boolean; message: string }> {
  const html = await buildReportHtml(experiment, projectName);

  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') {
      const popup = window.open('', '_blank');
      if (popup) {
        popup.document.open();
        popup.document.write(html);
        popup.document.close();
        popup.focus();
        setTimeout(() => {
          popup.print();
        }, 350);
        return {
          ok: true,
          message: '已打开 PDF 打印预览窗口，请在浏览器打印对话框中选择「另存为 PDF」。',
        };
      }
    }
    await Print.printAsync({ html });
    return { ok: true, message: '已唤起浏览器打印/保存 PDF。' };
  }

  const { uri, base64 } = await Print.printToFileAsync({ html, base64: true });

  const dateStamp = (experiment.completedAt || experiment.updatedAt)
    .slice(0, 10)
    .replace(/-/g, '');
  const niceName = `LabNotes_${sanitizeFilename(experiment.title)}_${dateStamp}.pdf`;

  let shareUri = uri;

  // 通过 base64 直接把 PDF 写入本 App 自身沙箱缓存目录（Paths.cache）：
  // 1) 彻底绕开 Expo Go 下 expo-print 写入宿主共享 Print 目录导致的 READ 权限报错；
  // 2) 在 Expo Go 和独立 APK 中都能自动得到规范的中文文件名。
  if (base64) {
    const target = new File(Paths.cache, niceName);
    target.create({ intermediates: true, overwrite: true });
    await target.write(base64, { encoding: 'base64' });
    shareUri = target.uri;
  } else if (
    uri.startsWith(Paths.cache.uri) ||
    uri.startsWith(Paths.document.uri)
  ) {
    try {
      const target = new File(Paths.cache, niceName);
      if (target.exists) {
        target.delete();
      }
      const generated = new File(uri);
      await generated.copy(target);
      shareUri = target.uri;
    } catch {
      // keep original uri
    }
  }

  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    try {
      await Sharing.shareAsync(shareUri, {
        mimeType: 'application/pdf',
        dialogTitle: `导出实验报告：${experiment.title}`,
        UTI: 'com.adobe.pdf',
      });
      return { ok: true, message: 'PDF 已生成，可通过系统分享菜单保存或发送。' };
    } catch {
      // 极端设备若系统分享受限，自动降级为安卓/iOS 系统原生打印对话框（支持「另存为 PDF」）
      await Print.printAsync({ html });
      return {
        ok: true,
        message: '已打开系统打印预览，请选择「另存为 PDF」保存报告。',
      };
    }
  }

  await Print.printAsync({ html });
  return {
    ok: true,
    message: '已打开系统打印预览，请选择「另存为 PDF」保存报告。',
  };
}

function buildSopHtml(sop: PersonalSop): string {
  const paramsHtml =
    sop.keyParameters.length > 0
      ? `<div class="section">
          <h2 class="section-title">一、验证有效的关键参数</h2>
          <ul>${sop.keyParameters.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}</ul>
        </div>`
      : '';

  const pitfallsHtml =
    sop.pitfalls.length > 0
      ? `<div class="section anomaly">
          <h2 class="section-title">二、个人专属避坑清单</h2>
          <ul>${sop.pitfalls.map((p) => `<li>⚠️ ${escapeHtml(p)}</li>`).join('')}</ul>
        </div>`
      : '';

  const recipesHtml =
    sop.recipes.length > 0
      ? `<div class="section allow-break">
          <h2 class="section-title">三、沉淀试剂配方</h2>
          ${sop.recipes
            .map(
              (r) => `<div class="recipe-card">
                <div class="recipe-header">
                  <strong>${escapeHtml(r.name)}</strong>
                  <span class="pill">基准：${escapeHtml(r.baseVolume)}</span>
                </div>
                <table>
                  <thead><tr><th>组分</th><th>用量</th><th>备注</th></tr></thead>
                  <tbody>
                    ${r.ingredients
                      .map(
                        (ing) =>
                          `<tr><td>${escapeHtml(ing.name)}</td><td><strong>${escapeHtml(ing.amount)} ${escapeHtml(ing.unit)}</strong></td><td>${escapeHtml(ing.note || '-')}</td></tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
            )
            .join('')}
        </div>`
      : '';

  const stepsHtml = sop.steps
    .map(
      (s) => `<div class="step-item">
        <div class="step-head">
          <span class="step-num">${s.order}</span>
          <strong>${escapeHtml(s.title)}</strong>
          ${s.durationMinutes ? `<span class="pill">⏱ ${s.durationMinutes} min</span>` : ''}
        </div>
        <div class="step-inst">${formatParagraphHtml(s.instruction)}</div>
        ${s.caution ? `<div class="step-caution">注意：${escapeHtml(s.caution)}</div>` : ''}
        ${
          s.photoRequired
            ? `<div class="step-photo">📷 必拍打卡点：${escapeHtml(s.photoPrompt || '拍摄本步骤关键状态留档')}</div>`
            : ''
        }
      </div>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(sop.name)} (v${sop.version}) - LabNotes SOP</title>
  <style>
    @page { size: A4; margin: 16mm 14mm; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
      color: #132226; margin: 0; padding: 0; font-size: 13px; line-height: 1.65;
    }
    .doc-header { border-bottom: 2px solid #0D7A6F; padding-bottom: 12px; margin-bottom: 16px; }
    .brand { font-size: 10px; letter-spacing: 1.2px; font-weight: 700; color: #0D7A6F; margin-bottom: 4px; }
    h1 { margin: 0 0 8px 0; font-size: 21px; color: #132226; }
    .meta { display: flex; flex-wrap: wrap; gap: 8px 12px; font-size: 11.5px; color: #4B6066; }
    .pill { background: #E3F4F1; color: #095B53; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 700; }
    .ver { background: #0D7A6F; color: #FFFFFF; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 700; }
    .summary { margin-top: 10px; padding: 10px 12px; background: #F4F7F6; border-left: 3px solid #0D7A6F; border-radius: 4px; }
    .section { margin-bottom: 15px; padding: 12px 14px; border: 1px solid #D8E3E0; border-radius: 8px; background: #FAFDFC; page-break-inside: avoid; }
    .section.allow-break { page-break-inside: auto; }
    .section.anomaly { background: #FFFBF4; border-color: #F5D099; }
    .section-title { font-size: 14px; font-weight: 700; color: #095B53; margin: 0 0 8px 0; padding-bottom: 4px; border-bottom: 1px solid #E4ECEA; }
    .section.anomaly .section-title { color: #B45309; border-bottom-color: #F5DFB8; }
    ul { margin: 0; padding-left: 18px; }
    li { margin-bottom: 4px; }
    .recipe-card { background: #FFFFFF; border: 1px solid #D8E3E0; border-radius: 6px; padding: 10px; margin-bottom: 10px; page-break-inside: avoid; }
    .recipe-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { text-align: left; padding: 5px 8px; border-bottom: 1px solid #EDF3F1; }
    th { background: #F4F7F6; color: #4B6066; }
    .step-item { padding: 9px 0; border-bottom: 1px dashed #DCE4E2; page-break-inside: avoid; }
    .step-item:last-child { border-bottom: none; }
    .step-head { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
    .step-num { display: inline-flex; width: 22px; height: 22px; border-radius: 11px; background: #0D7A6F; color: #FFF; font-size: 11px; font-weight: 700; align-items: center; justify-content: center; }
    .step-inst { margin-left: 30px; color: #24383E; }
    .step-caution { margin-left: 30px; margin-top: 4px; font-size: 12px; color: #9A5506; }
    .step-photo { margin-left: 30px; margin-top: 4px; display: inline-block; background: #FEF3E2; color: #B45309; padding: 2px 8px; border-radius: 4px; font-size: 11.5px; font-weight: 600; }
    .footer { margin-top: 18px; text-align: center; font-size: 10.5px; color: #8CA0A5; }
  </style>
</head>
<body>
  <div class="doc-header">
    <div class="brand">LABNOTES · PERSONAL SOP SKILL</div>
    <h1>${escapeHtml(sop.name)}</h1>
    <div class="meta">
      <span class="ver">v${sop.version}</span>
      <span class="pill">${escapeHtml(sop.category)}</span>
      <span>更新时间：${escapeHtml(formatDateTime(sop.updatedAt))}</span>
      <span>共 ${sop.steps.length} 步</span>
    </div>
    <div class="summary">${formatParagraphHtml(sop.summary)}</div>
  </div>
  ${paramsHtml}
  ${pitfallsHtml}
  ${recipesHtml}
  <div class="section allow-break">
    <h2 class="section-title">标准执行步骤</h2>
    ${stepsHtml}
  </div>
  <div class="footer">由 LabNotes SOP 技能库生成 · ${escapeHtml(formatDateTime(new Date().toISOString()))}</div>
</body>
</html>`;
}

export async function exportSopToPdf(
  sop: PersonalSop
): Promise<{ ok: boolean; message: string }> {
  const html = buildSopHtml(sop);

  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') {
      const popup = window.open('', '_blank');
      if (popup) {
        popup.document.open();
        popup.document.write(html);
        popup.document.close();
        popup.focus();
        setTimeout(() => popup.print(), 350);
        return {
          ok: true,
          message: '已打开 SOP 打印预览窗口，请选择「另存为 PDF」。',
        };
      }
    }
    await Print.printAsync({ html });
    return { ok: true, message: '已唤起浏览器打印/保存 PDF。' };
  }

  const { uri, base64 } = await Print.printToFileAsync({ html, base64: true });
  const niceName = `LabNotes_SOP_${sanitizeFilename(sop.name)}_v${sop.version}.pdf`;
  let shareUri = uri;

  if (base64) {
    const target = new File(Paths.cache, niceName);
    target.create({ intermediates: true, overwrite: true });
    await target.write(base64, { encoding: 'base64' });
    shareUri = target.uri;
  }

  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    try {
      await Sharing.shareAsync(shareUri, {
        mimeType: 'application/pdf',
        dialogTitle: `导出 SOP PDF：${sop.name}`,
        UTI: 'com.adobe.pdf',
      });
      return { ok: true, message: 'SOP PDF 已生成，可通过系统分享保存或发送。' };
    } catch {
      await Print.printAsync({ html });
      return { ok: true, message: '已打开系统打印预览，请选择「另存为 PDF」。' };
    }
  }

  await Print.printAsync({ html });
  return { ok: true, message: '已打开系统打印预览，请选择「另存为 PDF」。' };
}
