import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { Experiment, PersonalSop } from '../types/lab';
import { captionSourceLabel, formatDateTime, formatShortTime } from '../utils/format';
import { buildDualModeSopMarkdown } from './sopShare';

function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\r\n]+/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 40);
  return cleaned || 'LabNotes_Export';
}

export function buildReportMarkdown(
  experiment: Experiment,
  projectName?: string
): string {
  const report = experiment.report;
  const doneCount = experiment.steps.filter((s) => s.completed).length;
  const allFigures = experiment.steps.flatMap((step) =>
    step.photos.map((photo) => ({
      stepOrder: step.order,
      stepTitle: step.title,
      photo,
    }))
  );

  const lines: string[] = [
    `# ${experiment.title}`,
    '',
    `- **所属项目**：${projectName || '未归属项目'}`,
    `- **实验分类**：${experiment.category}`,
    `- **归档时间**：${formatDateTime(experiment.completedAt || experiment.updatedAt)}`,
    `- **完成进度**：${doneCount}/${experiment.steps.length} 步 · ${allFigures.length} 张实验图`,
    '',
    '## 一、实验目的',
    '',
    report?.purpose || experiment.purpose,
    '',
    '## 二、操作流程回顾',
    '',
    report?.procedureSummary || '暂无流程总结。',
    '',
    '## 三、结果与图表记录',
    '',
    report?.resultsOverview || '暂无结果综述。',
  ];

  if (allFigures.length > 0) {
    lines.push('');
    allFigures.forEach((fig, idx) => {
      lines.push(
        `### 图 ${idx + 1}（第 ${fig.stepOrder} 步 · ${fig.stepTitle}）`
      );
      lines.push(
        `- **图注**（${captionSourceLabel(fig.photo.captionSource)}）：${fig.photo.caption}`
      );
      if (fig.photo.userNote) {
        lines.push(`- **现场碎字**：${fig.photo.userNote}`);
      }
      if (fig.photo.diagnosis) {
        const d = fig.photo.diagnosis;
        const level =
          d.assessment === 'normal'
            ? '结果正常'
            : d.assessment === 'issue'
            ? '检测到异常'
            : '需留意细节';
        lines.push(`- **AI 质检诊断（${level}）**：${d.summary}`);
        if (d.possibleCauses.length > 0) {
          lines.push(`  - 可能原因：${d.possibleCauses.join('；')}`);
        }
        if (d.suggestions.length > 0) {
          lines.push(`  - 改进建议：${d.suggestions.join('；')}`);
        }
      }
      lines.push('');
    });
  }

  lines.push(
    '## 四、异常情况与备注',
    '',
    report?.anomaliesAndNotes || '未记录显著异常。',
    ''
  );

  if (report?.nextSteps) {
    lines.push('## 五、后续建议与复盘提醒', '', report.nextSteps, '');
  }

  lines.push('## 附：原始台前步骤与碎字留痕', '');
  experiment.steps.forEach((step) => {
    lines.push(
      `### ${step.order}. ${step.title} [${step.completed ? '已完成' : '未勾选'}]`
    );
    if (step.aiRefinedDescription) {
      lines.push(`- 规范记录：${step.aiRefinedDescription}`);
    }
    if (step.rawNotes.length > 0) {
      step.rawNotes.forEach((n) => {
        lines.push(`- [${formatShortTime(n.createdAt)}] ${n.rawText}`);
      });
    } else {
      lines.push('- （无原始碎字记录）');
    }
    lines.push('');
  });

  lines.push(`---`, `*由 LabNotes 导出于 ${formatDateTime(new Date().toISOString())}*`);
  return lines.join('\n');
}

export function buildSopMarkdown(sop: PersonalSop): string {
  return buildDualModeSopMarkdown(sop, sop.sharedBy);
}

async function shareMarkdownDocument(
  markdown: string,
  filenameBase: string,
  dialogTitle: string
): Promise<{ ok: boolean; message: string }> {
  const filename = `${sanitizeFilename(filenameBase)}.md`;

  if (Platform.OS === 'web') {
    if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
      const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      return { ok: true, message: `已下载 Markdown 文件：${filename}` };
    }
    return { ok: false, message: '当前浏览器环境不支持自动下载。' };
  }

  const target = new File(Paths.cache, filename);
  target.create({ intermediates: true, overwrite: true });
  await target.write(markdown, { encoding: 'utf8' });

  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(target.uri, {
      mimeType: 'text/markdown',
      dialogTitle,
      UTI: 'net.daringfireball.markdown',
    });
    return { ok: true, message: `Markdown 文件（${filename}）已生成并唤起系统分享。` };
  }

  return { ok: true, message: `Markdown 已生成至本地路径：${target.uri}` };
}

export async function exportReportToMarkdown(
  experiment: Experiment,
  projectName?: string
): Promise<{ ok: boolean; message: string }> {
  const md = buildReportMarkdown(experiment, projectName);
  const dateStamp = (experiment.completedAt || experiment.updatedAt)
    .slice(0, 10)
    .replace(/-/g, '');
  return shareMarkdownDocument(
    md,
    `LabNotes_${experiment.title}_${dateStamp}`,
    `导出实验报告 Markdown：${experiment.title}`
  );
}

export async function exportSopToMarkdown(
  sop: PersonalSop
): Promise<{ ok: boolean; message: string }> {
  const md = buildSopMarkdown(sop);
  return shareMarkdownDocument(
    md,
    `LabNotes_SOP_${sop.name}_v${sop.version}`,
    `导出个人 SOP Markdown：${sop.name}`
  );
}
