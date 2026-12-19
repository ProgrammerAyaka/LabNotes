import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { LabImage } from '../components/LabImage';
import { diagnosisMeta, PhotoViewerModal } from '../components/PhotoViewerModal';
import { useHardwareBack } from '../hooks/useHardwareBack';
import {
  diagnoseResultPhoto,
  distillPersonalSop,
  generateStructuredReport,
} from '../services/aiClient';
import { exportReportToMarkdown } from '../services/markdownExport';
import { exportReportToPdf } from '../services/pdfExport';
import { createId, readPhotoBase64 } from '../storage/storage';
import { colors, radii, spacing } from '../theme/colors';
import {
  AISettings,
  Experiment,
  LabProject,
  PersonalSop,
  StepPhoto,
} from '../types/lab';
import { showNotice } from '../utils/confirm';
import { captionSourceLabel, formatDateTime, formatShortTime } from '../utils/format';

interface ReportDetailScreenProps {
  experiment: Experiment;
  projects: LabProject[];
  sops: PersonalSop[];
  settings: AISettings;
  onUpdateExperiment: (updated: Experiment) => void;
  onUpsertSop: (sop: PersonalSop, isNew: boolean) => void;
  onBack: () => void;
}

export function ReportDetailScreen({
  experiment,
  projects,
  sops,
  settings,
  onUpdateExperiment,
  onUpsertSop,
  onBack,
}: ReportDetailScreenProps) {
  const [showRawTimeline, setShowRawTimeline] = useState(false);
  const [showProjectPicker, setShowProjectPicker] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingMd, setExportingMd] = useState(false);
  const [distillingSop, setDistillingSop] = useState(false);
  const [diagnosingPhotoId, setDiagnosingPhotoId] = useState<string | null>(null);
  const [viewerPhoto, setViewerPhoto] = useState<{
    stepId: string;
    stepTitle: string;
    photo: StepPhoto;
  } | null>(null);

  // 适配系统级返回：优先关闭项目选择浮层，否则返回档案列表
  useHardwareBack(() => {
    if (showProjectPicker) {
      setShowProjectPicker(false);
      return true;
    }
    onBack();
    return true;
  });

  const currentProject = useMemo(
    () => projects.find((p) => p.id === experiment.projectId) ?? null,
    [projects, experiment.projectId]
  );

  const matchingSop = useMemo(() => {
    if (experiment.sourceSopId) {
      const direct = sops.find((s) => s.id === experiment.sourceSopId);
      if (direct) return direct;
    }
    return sops.find((s) => s.category.trim() === experiment.category.trim()) ?? null;
  }, [sops, experiment.sourceSopId, experiment.category]);

  const alreadyAbsorbedInMatch = Boolean(
    matchingSop?.sourceExperimentIds.includes(experiment.id)
  );

  const allFigures = experiment.steps.flatMap((step) =>
    step.photos.map((photo) => ({
      stepId: step.id,
      stepOrder: step.order,
      stepTitle: step.title,
      photo,
    }))
  );

  const handleRegenerateReport = async () => {
    setRegenerating(true);
    try {
      const { report, fallbackReason } = await generateStructuredReport(
        experiment,
        settings
      );
      onUpdateExperiment({
        ...experiment,
        updatedAt: new Date().toISOString(),
        report,
      });
      if (fallbackReason) {
        showNotice('重新总结提示', fallbackReason);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('重新生成报告失败', msg);
    } finally {
      setRegenerating(false);
    }
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      const res = await exportReportToPdf(experiment, currentProject?.name);
      if (res.ok && res.message) {
        showNotice('PDF 导出完成', res.message);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('导出 PDF 失败', msg);
    } finally {
      setExportingPdf(false);
    }
  };

  const handleExportMd = async () => {
    setExportingMd(true);
    try {
      const res = await exportReportToMarkdown(experiment, currentProject?.name);
      if (res.ok && res.message) {
        showNotice('Markdown 导出完成', res.message);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('导出 Markdown 失败', msg);
    } finally {
      setExportingMd(false);
    }
  };

  const handleAssignProject = (projectId: string | undefined) => {
    onUpdateExperiment({
      ...experiment,
      projectId,
      updatedAt: new Date().toISOString(),
    });
    setShowProjectPicker(false);
  };

  const handleDiagnoseArchivedPhoto = async (stepId: string, photoId: string) => {
    const step = experiment.steps.find((s) => s.id === stepId);
    const photo = step?.photos.find((p) => p.id === photoId);
    if (!step || !photo) return;

    setDiagnosingPhotoId(photoId);
    try {
      const base64 = await readPhotoBase64(photo.uri);
      const mime = photo.uri.toLowerCase().endsWith('.png')
        ? 'image/png'
        : 'image/jpeg';
      const { diagnosis, fallbackReason } = await diagnoseResultPhoto(
        experiment,
        step,
        photo,
        base64,
        mime,
        settings
      );

      const nextSteps = experiment.steps.map((s) =>
        s.id === stepId
          ? {
              ...s,
              photos: s.photos.map((p) =>
                p.id === photoId ? { ...p, diagnosis } : p
              ),
            }
          : s
      );
      onUpdateExperiment({
        ...experiment,
        updatedAt: new Date().toISOString(),
        steps: nextSteps,
      });
      setViewerPhoto((prev) =>
        prev && prev.photo.id === photoId
          ? { ...prev, photo: { ...prev.photo, diagnosis } }
          : prev
      );
      if (fallbackReason) {
        showNotice('AI 质检提示', fallbackReason);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('照片质检失败', msg);
    } finally {
      setDiagnosingPhotoId(null);
    }
  };

  const handleDistillFromReport = async (upgradeExisting: boolean) => {
    const target = upgradeExisting ? matchingSop : null;
    setDistillingSop(true);
    try {
      const res = await distillPersonalSop([experiment], target, settings);
      const now = new Date().toISOString();
      if (target) {
        const updated: PersonalSop = {
          ...res.sopDraft,
          id: target.id,
          createdAt: target.createdAt,
          updatedAt: now,
        };
        onUpsertSop(updated, false);
        showNotice(
          `SOP 已升级至 v${updated.version}`,
          res.fallbackReason ||
            `已把本次实验的实测参数与避坑经验融入「${updated.name}」，可去底部「SOP 技能」查看。`
        );
      } else {
        const created: PersonalSop = {
          ...res.sopDraft,
          id: createId('sop'),
          createdAt: now,
          updatedAt: now,
        };
        onUpsertSop(created, true);
        showNotice(
          '已沉淀新 SOP Skill',
          res.fallbackReason ||
            `已生成「${created.name}（v1）」，下次做同类实验时可在首页一键调用！`
        );
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('沉淀 SOP 失败', msg);
    } finally {
      setDistillingSop(false);
    }
  };

  const report = experiment.report;

  return (
    <View style={styles.container}>
      {/* Top Bar */}
      <View style={styles.header}>
        <Pressable style={styles.backBtn} onPress={onBack} hitSlop={10}>
          <Ionicons name="chevron-back" size={22} color={colors.ink} />
        </Pressable>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            结构化实验报告
          </Text>
          <Text style={styles.headerSub}>
            归档于 {formatDateTime(experiment.completedAt || experiment.updatedAt)}
          </Text>
        </View>
        <Pressable
          style={styles.regenBtn}
          onPress={handleRegenerateReport}
          disabled={regenerating || exportingPdf || exportingMd}
        >
          {regenerating ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Ionicons name="refresh" size={16} color={colors.primaryDark} />
          )}
        </Pressable>
        <Pressable
          style={({ pressed }) => [
            styles.mdBtn,
            exportingMd && styles.disabled,
            pressed && !exportingMd && styles.pressed,
          ]}
          onPress={handleExportMd}
          disabled={exportingMd || exportingPdf}
        >
          {exportingMd ? (
            <ActivityIndicator size="small" color={colors.primaryDark} />
          ) : (
            <Text style={styles.mdBtnText}>MD</Text>
          )}
        </Pressable>
        <Pressable
          style={({ pressed }) => [
            styles.pdfBtn,
            exportingPdf && styles.disabled,
            pressed && !exportingPdf && styles.pressed,
          ]}
          onPress={handleExportPdf}
          disabled={exportingPdf || exportingMd}
        >
          {exportingPdf ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <>
              <Ionicons name="document-text-outline" size={15} color="#FFFFFF" />
              <Text style={styles.pdfBtnText}>PDF</Text>
            </>
          )}
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Title & Project Assignment Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroTop}>
            <View style={styles.tagRow}>
              <Pressable
                style={styles.projectBadge}
                onPress={() => setShowProjectPicker((v) => !v)}
              >
                <Ionicons name="folder-outline" size={12} color="#3730A3" />
                <Text style={styles.projectBadgeText}>
                  {currentProject ? currentProject.name : '归类到项目'}
                </Text>
                <Ionicons name="chevron-down" size={12} color="#3730A3" />
              </Pressable>
              <View style={styles.categoryBadge}>
                <Text style={styles.categoryText}>{experiment.category}</Text>
              </View>
            </View>
            <Text style={styles.sourceBadge}>
              {report?.source === 'ai' ? 'AI 结构化归档' : '本地汇总归档'}
            </Text>
          </View>

          {showProjectPicker && (
            <View style={styles.projectPickerBox}>
              <Text style={styles.pickerTitle}>修改此实验归属的项目：</Text>
              <View style={styles.pickerChipWrap}>
                <Pressable
                  style={[
                    styles.pickerChip,
                    !experiment.projectId && styles.pickerChipActive,
                  ]}
                  onPress={() => handleAssignProject(undefined)}
                >
                  <Text style={styles.pickerChipText}>不归属项目</Text>
                </Pressable>
                {projects.map((p) => (
                  <Pressable
                    key={p.id}
                    style={[
                      styles.pickerChip,
                      experiment.projectId === p.id && styles.pickerChipActive,
                    ]}
                    onPress={() => handleAssignProject(p.id)}
                  >
                    <Text style={styles.pickerChipText}>{p.name}</Text>
                  </Pressable>
                ))}
              </View>
            </View>
          )}

          <Text style={styles.expTitle}>{experiment.title}</Text>
          <Text style={styles.metaLine}>
            原始记录标题：{experiment.rawTitle} · 共 {experiment.steps.length} 步 ·{' '}
            {allFigures.length} 张图表
          </Text>
        </View>

        {/* Section 1: 实验目的 */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <Ionicons name="flag-outline" size={17} color={colors.primary} />
            <Text style={styles.sectionTitle}>一、实验目的</Text>
          </View>
          <Text style={styles.bodyText}>{report?.purpose || experiment.purpose}</Text>
        </View>

        {/* Section 2: 操作流程 */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <Ionicons name="list-outline" size={17} color={colors.primary} />
            <Text style={styles.sectionTitle}>二、操作流程回顾</Text>
          </View>
          <Text style={styles.bodyText}>
            {report?.procedureSummary || '暂无流程总结。'}
          </Text>
        </View>

        {/* Section 3: 结果图表 */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <Ionicons name="images-outline" size={17} color={colors.primary} />
            <Text style={styles.sectionTitle}>三、结果与图表记录</Text>
          </View>
          <Text style={styles.bodyText}>
            {report?.resultsOverview || '暂无结果综述。'}
          </Text>

          {allFigures.length > 0 && (
            <View style={styles.figuresWrap}>
              {allFigures.map((fig, index) => {
                const diag = fig.photo.diagnosis;
                const diagUi = diag ? diagnosisMeta(diag.assessment) : null;
                return (
                  <Pressable
                    key={fig.photo.id}
                    style={({ pressed }) => [
                      styles.figureCard,
                      pressed && styles.pressed,
                    ]}
                    onPress={() =>
                      setViewerPhoto({
                        stepId: fig.stepId,
                        stepTitle: `图 ${index + 1} · 第 ${fig.stepOrder} 步 ${fig.stepTitle}`,
                        photo: fig.photo,
                      })
                    }
                  >
                    <LabImage
                      source={{ uri: fig.photo.uri }}
                      style={styles.figureImage}
                      resizeMode="cover"
                    />
                    <View style={styles.figureBody}>
                      <View style={styles.figureHeader}>
                        <Text style={styles.figureIndex}>
                          图 {index + 1}（第 {fig.stepOrder} 步·{fig.stepTitle}）
                        </Text>
                        <Text style={styles.figureSource}>
                          {captionSourceLabel(fig.photo.captionSource)}
                        </Text>
                      </View>
                      <Text style={styles.figureCaption}>{fig.photo.caption}</Text>

                      {diag && diagUi ? (
                        <View
                          style={[
                            styles.figDiagBox,
                            {
                              backgroundColor: diagUi.bg,
                              borderColor: diagUi.border,
                            },
                          ]}
                        >
                          <Ionicons
                            name={diagUi.icon}
                            size={14}
                            color={diagUi.color}
                          />
                          <Text
                            style={[styles.figDiagText, { color: diagUi.color }]}
                            numberOfLines={2}
                          >
                            AI 质检（{diagUi.label}）：{diag.summary}
                          </Text>
                        </View>
                      ) : (
                        <Text style={styles.figDiagHint}>
                          点击图片可放大或发起 AI 结果质检排错
                        </Text>
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>

        {/* Section 4: 异常与备注 */}
        <View style={[styles.sectionCard, styles.anomalyCard]}>
          <View style={styles.sectionHeader}>
            <Ionicons name="warning-outline" size={17} color={colors.amber} />
            <Text style={styles.sectionTitle}>四、异常情况与备注</Text>
          </View>
          <Text style={styles.bodyText}>
            {report?.anomaliesAndNotes || '未记录显著异常。'}
          </Text>
        </View>

        {/* Section 5: 后续提醒 */}
        {report?.nextSteps ? (
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeader}>
              <Ionicons name="bulb-outline" size={17} color={colors.primary} />
              <Text style={styles.sectionTitle}>五、后续建议与复盘提醒</Text>
            </View>
            <Text style={styles.bodyText}>{report.nextSteps}</Text>
          </View>
        ) : null}

        {/* P1-3: Distill into Personal SOP Skill */}
        <View style={styles.distillCard}>
          <View style={styles.sectionHeader}>
            <Ionicons name="sparkles" size={17} color="#2B3A8A" />
            <Text style={[styles.sectionTitle, { color: '#2B3A8A' }]}>
              沉淀为个人专属 SOP Skill
            </Text>
          </View>
          <Text style={styles.distillDesc}>
            {matchingSop
              ? alreadyAbsorbedInMatch
                ? `本次实验经验已吸收到「${matchingSop.name}（v${matchingSop.version}）」中，如需再次融合或单独生成新 SOP 可点下方按钮。`
                : `检测到已有同类 SOP「${matchingSop.name}（v${matchingSop.version}）」，可直接把本次成功参数与避坑教训融合升级至 v${matchingSop.version + 1}。`
              : '将本次实验的实际步骤、实测参数与排错避坑经验沉淀为可复用的标准 SOP，下次直接一键开做。'}
          </Text>
          <View style={styles.distillBtnRow}>
            {matchingSop && (
              <Pressable
                style={[styles.distillPrimaryBtn, distillingSop && styles.disabled]}
                onPress={() => handleDistillFromReport(true)}
                disabled={distillingSop}
              >
                {distillingSop ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.distillPrimaryText}>
                    升级「{matchingSop.name.slice(0, 10)}」→ v{matchingSop.version + 1}
                  </Text>
                )}
              </Pressable>
            )}
            <Pressable
              style={[
                matchingSop ? styles.distillSecondaryBtn : styles.distillPrimaryBtn,
                distillingSop && styles.disabled,
              ]}
              onPress={() => handleDistillFromReport(false)}
              disabled={distillingSop}
            >
              {distillingSop && !matchingSop ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text
                  style={
                    matchingSop
                      ? styles.distillSecondaryText
                      : styles.distillPrimaryText
                  }
                >
                  {matchingSop ? '另存为新 SOP' : '一键沉淀为个人 SOP'}
                </Text>
              )}
            </Pressable>
          </View>
        </View>

        {/* Expandable Raw Bench Traceability */}
        <Pressable
          style={styles.rawToggleBtn}
          onPress={() => setShowRawTimeline((v) => !v)}
        >
          <Ionicons
            name={showRawTimeline ? 'chevron-up' : 'time-outline'}
            size={17}
            color={colors.inkSecondary}
          />
          <Text style={styles.rawToggleText}>
            {showRawTimeline ? '收起原始台前步骤流水' : '展开原始台前步骤与碎字留痕（可追溯）'}
          </Text>
        </Pressable>

        {showRawTimeline && (
          <View style={styles.rawSection}>
            {experiment.steps.map((step) => (
              <View key={step.id} style={styles.rawStepCard}>
                <Text style={styles.rawStepTitle}>
                  {step.order}. {step.title} {step.completed ? '✓' : '（未勾选）'}
                </Text>
                {step.aiRefinedDescription ? (
                  <Text style={styles.rawStepRefined}>
                    规范描述：{step.aiRefinedDescription}
                  </Text>
                ) : null}
                {step.rawNotes.length > 0 ? (
                  step.rawNotes.map((n) => (
                    <Text key={n.id} style={styles.rawStepLine}>
                      • [{formatShortTime(n.createdAt)}] {n.rawText}
                    </Text>
                  ))
                ) : (
                  <Text style={styles.rawStepEmpty}>无原始碎字记录</Text>
                )}
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      <PhotoViewerModal
        visible={Boolean(viewerPhoto)}
        photo={viewerPhoto?.photo ?? null}
        stepTitle={viewerPhoto?.stepTitle}
        editable={false}
        diagnosing={
          Boolean(viewerPhoto && diagnosingPhotoId === viewerPhoto.photo.id)
        }
        onClose={() => setViewerPhoto(null)}
        onRunDiagnosis={(photoId) => {
          if (!viewerPhoto) return;
          void handleDiagnoseArchivedPhoto(viewerPhoto.stepId, photoId);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 8,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
  },
  headerSub: {
    fontSize: 11,
    color: colors.inkMuted,
  },
  regenBtn: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mdBtn: {
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: '#C5E6E0',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radii.md,
  },
  mdBtnText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  pdfBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: radii.md,
  },
  pdfBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl + 32,
    gap: spacing.md,
  },
  heroCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  tagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  projectBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.sm,
  },
  projectBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#3730A3',
  },
  projectPickerBox: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    padding: spacing.sm + 2,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 6,
  },
  pickerTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.inkSecondary,
  },
  pickerChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  pickerChip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
  },
  pickerChipActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  pickerChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.ink,
  },
  categoryBadge: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radii.sm,
  },
  categoryText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  sourceBadge: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  expTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.ink,
    lineHeight: 27,
  },
  metaLine: {
    fontSize: 12,
    color: colors.inkSecondary,
  },
  sectionCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.md + 2,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  anomalyCard: {
    borderColor: colors.amberBorder,
    backgroundColor: '#FFFDF9',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
  },
  bodyText: {
    fontSize: 14,
    lineHeight: 22,
    color: colors.ink,
  },
  figuresWrap: {
    marginTop: spacing.xs,
    gap: spacing.md,
  },
  figureCard: {
    borderRadius: radii.md,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  figureImage: {
    width: '100%',
    height: 190,
    backgroundColor: '#0F1A1D',
  },
  figureBody: {
    padding: spacing.md,
    gap: 5,
  },
  figureHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  figureIndex: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
  },
  figureSource: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primaryDark,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.pill,
  },
  figureCaption: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkSecondary,
  },
  figDiagBox: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: radii.sm,
    borderWidth: 1,
  },
  figDiagText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '700',
  },
  figDiagHint: {
    fontSize: 11,
    color: colors.inkMuted,
    marginTop: 2,
  },
  distillCard: {
    backgroundColor: '#F2F6FF',
    borderRadius: radii.lg,
    padding: spacing.md + 2,
    borderWidth: 1,
    borderColor: '#D6E0FA',
    gap: spacing.sm,
  },
  distillDesc: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkSecondary,
  },
  distillBtnRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  distillPrimaryBtn: {
    flex: 1,
    backgroundColor: '#3730A3',
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  distillPrimaryText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  distillSecondaryBtn: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: '#C4D2F7',
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  distillSecondaryText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#2B3A8A',
  },
  rawToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceMuted,
  },
  rawToggleText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  rawSection: {
    gap: spacing.sm,
  },
  rawStepCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  rawStepTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  rawStepRefined: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.primaryDark,
  },
  rawStepLine: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.inkSecondary,
  },
  rawStepEmpty: {
    fontSize: 12,
    color: colors.inkMuted,
  },
  disabled: {
    opacity: 0.65,
  },
  pressed: {
    opacity: 0.84,
  },
});
