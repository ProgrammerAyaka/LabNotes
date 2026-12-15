import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import {
  clampJpegQuality,
  DEFAULT_IMAGE_CONFIG,
  IMAGE_QUALITY_PRESETS,
  ImageCompressionConfig,
  ImageQualityPreset,
  loadImageCompressionConfig,
  saveImageCompressionConfig,
} from '../../config/imageConfig';
import {
  executeBackupRestore,
  exportFullBackupZip,
  exportLightweightBackup,
  InspectedBackupFile,
  pickAndInspectBackup,
  RestoredBackupPayload,
  RestoreStrategy,
} from '../../services/backupService';
import {
  cleanupOrphanPhotos,
  formatBytes,
  getPhotoStorageStats,
  PhotoStorageStats,
} from '../../services/imageManager';
import { colors, radii, spacing } from '../../theme/colors';
import {
  AISettings,
  Experiment,
  LabProject,
  PersonalSop,
} from '../../types/lab';
import { confirmAction, showNotice } from '../../utils/confirm';
import { formatDateTime } from '../../utils/format';
import { CollapsibleSection } from './CollapsibleSection';

interface DataAndStorageCardsProps {
  projects: LabProject[];
  sops: PersonalSop[];
  experiments: Experiment[];
  settings: AISettings;
  backupExpanded: boolean;
  storageExpanded: boolean;
  onToggleBackup: () => void;
  onToggleStorage: () => void;
  onRestoreComplete: (payload: RestoredBackupPayload) => Promise<void>;
}

const PRESET_ORDER: ImageQualityPreset[] = ['high', 'balanced', 'original'];

export function DataAndStorageCards({
  projects,
  sops,
  experiments,
  settings,
  backupExpanded,
  storageExpanded,
  onToggleBackup,
  onToggleStorage,
  onRestoreComplete,
}: DataAndStorageCardsProps) {
  const [imageConfig, setImageConfig] =
    useState<ImageCompressionConfig>(DEFAULT_IMAGE_CONFIG);
  const [stats, setStats] = useState<PhotoStorageStats | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [exportingMode, setExportingMode] = useState<'lite' | 'full' | null>(null);
  const [inspectingBackup, setInspectingBackup] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<InspectedBackupFile | null>(
    null
  );

  const refreshStats = useCallback(async () => {
    setLoadingStats(true);
    try {
      const next = await getPhotoStorageStats(experiments);
      setStats(next);
    } finally {
      setLoadingStats(false);
    }
  }, [experiments]);

  useEffect(() => {
    void loadImageCompressionConfig().then(setImageConfig);
  }, []);

  useEffect(() => {
    void refreshStats();
  }, [refreshStats]);

  const handleSelectPreset = async (preset: ImageQualityPreset) => {
    const base = IMAGE_QUALITY_PRESETS[preset];
    const saved = await saveImageCompressionConfig({
      preset: base.preset,
      jpegQuality: base.jpegQuality,
      maxLongEdgePx: base.maxLongEdgePx,
    });
    setImageConfig(saved);
  };

  const handleNudgeQuality = async (delta: number) => {
    if (imageConfig.preset === 'original') return;
    const nextQuality = clampJpegQuality(imageConfig.jpegQuality + delta);
    const saved = await saveImageCompressionConfig({
      ...imageConfig,
      jpegQuality: nextQuality,
    });
    setImageConfig(saved);
  };

  const handleCleanupOrphans = async () => {
    if (!stats || stats.orphanFiles === 0) {
      showNotice('存储很干净', '当前没有检测到未被引用的孤儿图片文件。');
      return;
    }

    const ok = await confirmAction(
      '清理孤儿图片',
      `检测到 ${stats.orphanFiles} 张未被任何实验引用的旧图片，预计可释放 ${formatBytes(
        stats.orphanBytes
      )} 空间。\n\n确认清理吗？（不会影响任何现有实验记录与照片）`,
      '立即清理',
      '取消'
    );
    if (!ok) return;

    setCleaning(true);
    try {
      const res = await cleanupOrphanPhotos(experiments);
      await refreshStats();
      showNotice(
        '清理完成',
        `已清理 ${res.deletedCount} 张孤儿图片，释放 ${formatBytes(res.freedBytes)} 空间。`
      );
    } finally {
      setCleaning(false);
    }
  };

  const handleExportLite = async () => {
    setExportingMode('lite');
    try {
      const res = await exportLightweightBackup({
        projects,
        sops,
        experiments,
        settings,
      });
      showNotice(res.ok ? '轻量备份已生成' : '导出失败', res.message);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('导出轻量备份失败', msg);
    } finally {
      setExportingMode(null);
    }
  };

  const handleExportFull = async () => {
    setExportingMode('full');
    try {
      const res = await exportFullBackupZip({
        projects,
        sops,
        experiments,
        settings,
      });
      showNotice(res.ok ? '完整备份已生成' : '导出失败', res.message);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('导出完整备份失败', msg);
    } finally {
      setExportingMode(null);
    }
  };

  const handlePickBackup = async () => {
    setInspectingBackup(true);
    try {
      const picked = await pickAndInspectBackup();
      if (picked.canceled) return;
      setPendingRestore(picked.backup);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('无法读取备份文件', msg);
    } finally {
      setInspectingBackup(false);
    }
  };

  const handleExecuteRestore = async (strategy: RestoreStrategy) => {
    if (!pendingRestore) return;

    if (strategy === 'replace') {
      const ok = await confirmAction(
        '确认完整覆盖恢复',
        '完整覆盖将用备份文件替换当前设备上的所有项目、SOP 与实验记录（本机 API Key 会安全保留）。确定继续吗？',
        '确认覆盖',
        '取消'
      );
      if (!ok) return;
    }

    setRestoring(true);
    try {
      const restored = await executeBackupRestore(
        { projects, sops, experiments, settings },
        pendingRestore,
        strategy
      );
      await onRestoreComplete(restored);
      setPendingRestore(null);
      const loadedConfig = await loadImageCompressionConfig();
      setImageConfig(loadedConfig);
      await refreshStats();
      showNotice(
        '数据恢复成功',
        `已按「${strategy === 'merge' ? '安全合并' : '完整覆盖'}」模式恢复：当前共 ${
          restored.projects.length
        } 个项目、${restored.sops.length} 份 SOP、${
          restored.experiments.length
        } 份实验记录${
          restored.restoredPhotos > 0
            ? `，并还原了 ${restored.restoredPhotos} 张本地照片`
            : ''
        }。`
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('恢复失败', msg);
    } finally {
      setRestoring(false);
    }
  };

  const backupSummary = `${projects.length} 个项目 · ${sops.length} 份 SOP · ${experiments.length} 份实验`;
  const qualitySummary =
    imageConfig.preset === 'original'
      ? '原图直存'
      : `${IMAGE_QUALITY_PRESETS[imageConfig.preset].label.replace('（推荐）', '')} ${Math.round(
          imageConfig.jpegQuality * 100
        )}%`;
  const storageSummary =
    Platform.OS !== 'web' && stats
      ? `${qualitySummary} · ${stats.totalFiles} 张 (${formatBytes(stats.totalBytes)})`
      : qualitySummary;

  return (
    <>
      {/* 1. Data Backup & Restore Section */}
      <CollapsibleSection
        icon="shield-checkmark-outline"
        title="本地数据备份与恢复"
        subtitle={backupSummary}
        expanded={backupExpanded}
        onToggle={onToggleBackup}
      >
        <Text style={styles.sectionDesc}>
          所有备份均默认剔除 API Key，可安全存至微信收藏、网盘或电脑，换机一键还原。
        </Text>

        <View style={styles.backupActionStack}>
          <Pressable
            style={({ pressed }) => [
              styles.secondaryActionBtn,
              exportingMode !== null && styles.disabled,
              pressed && styles.pressed,
            ]}
            onPress={handleExportLite}
            disabled={exportingMode !== null || inspectingBackup}
          >
            {exportingMode === 'lite' ? (
              <ActivityIndicator size="small" color={colors.primaryDark} />
            ) : (
              <Ionicons name="document-text-outline" size={17} color={colors.primaryDark} />
            )}
            <View style={styles.actionTextCol}>
              <Text style={styles.secondaryActionTitle}>
                快速导出轻量备份（仅 SOP 与文字，.json）
              </Text>
              <Text style={styles.actionSub}>体积仅几十 KB，适合日常高频防丢备份</Text>
            </View>
          </Pressable>

          <Pressable
            style={({ pressed }) => [
              styles.primaryActionBtn,
              exportingMode !== null && styles.disabled,
              pressed && styles.pressed,
            ]}
            onPress={handleExportFull}
            disabled={exportingMode !== null || inspectingBackup}
          >
            {exportingMode === 'full' ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Ionicons name="archive-outline" size={17} color="#FFFFFF" />
            )}
            <View style={styles.actionTextCol}>
              <Text style={styles.primaryActionTitle}>
                导出完整备份包（数据 + 全部照片，.zip）
              </Text>
              <Text style={styles.primaryActionSub}>
                换机、重装或长期归档首选，可 100% 还原原图
              </Text>
            </View>
          </Pressable>

          <Pressable
            style={({ pressed }) => [
              styles.outlineActionBtn,
              inspectingBackup && styles.disabled,
              pressed && styles.pressed,
            ]}
            onPress={handlePickBackup}
            disabled={exportingMode !== null || inspectingBackup}
          >
            {inspectingBackup ? (
              <ActivityIndicator size="small" color={colors.ink} />
            ) : (
              <Ionicons name="cloud-upload-outline" size={17} color={colors.ink} />
            )}
            <Text style={styles.outlineActionTitle}>
              从本地备份恢复（支持 .json / .zip）
            </Text>
          </Pressable>
        </View>
      </CollapsibleSection>

      {/* 2. Photo Quality & Storage Management Section */}
      <CollapsibleSection
        icon="images-outline"
        title="照片画质与存储管理"
        subtitle={storageSummary}
        badgeText={
          stats && stats.orphanFiles > 0 ? `${stats.orphanFiles} 张可清理` : undefined
        }
        badgeTone="amber"
        expanded={storageExpanded}
        onToggle={onToggleStorage}
      >
        <Text style={styles.sectionDesc}>
          拍照与选图均坚持「绝不裁剪」以保留全部实验细节；可在下方调整保存画质，之后也能随时微调。
        </Text>

        {/* Preset Selector */}
        <View style={styles.presetGrid}>
          {PRESET_ORDER.map((presetKey) => {
            const preset = IMAGE_QUALITY_PRESETS[presetKey];
            const active = imageConfig.preset === presetKey;
            return (
              <Pressable
                key={presetKey}
                style={[styles.qualityOption, active && styles.qualityOptionActive]}
                onPress={() => void handleSelectPreset(presetKey)}
              >
                <View style={styles.qualityOptionTop}>
                  <Ionicons
                    name={active ? 'radio-button-on' : 'radio-button-off'}
                    size={16}
                    color={active ? colors.primary : colors.inkMuted}
                  />
                  <Text
                    style={[
                      styles.qualityOptionTitle,
                      active && { color: colors.primaryDark },
                    ]}
                  >
                    {preset.label}
                  </Text>
                </View>
                <Text style={styles.qualityOptionDesc}>{preset.description}</Text>
              </Pressable>
            );
          })}
        </View>

        {/* Fine-tune JPEG Quality */}
        {imageConfig.preset !== 'original' && (
          <View style={styles.fineTuneRow}>
            <View style={styles.fineTuneMeta}>
              <Text style={styles.fineTuneLabel}>
                JPEG 画质精细调节：{Math.round(imageConfig.jpegQuality * 100)}%
              </Text>
              <Text style={styles.fineTuneHint}>
                {imageConfig.maxLongEdgePx
                  ? `不裁剪 · 长边上限 ${imageConfig.maxLongEdgePx}px`
                  : '不裁剪 · 保留原始分辨率'}
              </Text>
            </View>
            <View style={styles.stepperGroup}>
              <Pressable
                style={styles.stepperBtn}
                onPress={() => void handleNudgeQuality(-0.05)}
              >
                <Ionicons name="remove" size={16} color={colors.ink} />
              </Pressable>
              <Pressable
                style={styles.stepperBtn}
                onPress={() => void handleNudgeQuality(0.05)}
              >
                <Ionicons name="add" size={16} color={colors.ink} />
              </Pressable>
            </View>
          </View>
        )}

        {/* Storage Stats & Orphan Cleanup */}
        {Platform.OS !== 'web' && (
          <View style={styles.storageBox}>
            <View style={styles.storageHeader}>
              <Text style={styles.storageTitle}>本机实验照片空间统计</Text>
              <Pressable onPress={() => void refreshStats()} hitSlop={8}>
                {loadingStats ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Text style={styles.refreshText}>刷新</Text>
                )}
              </Pressable>
            </View>

            {stats ? (
              <>
                <Text style={styles.storageMetrics}>
                  共 {stats.totalFiles} 张文件（占用 {formatBytes(stats.totalBytes)}）·
                  有效引用 {stats.referencedFiles} 张 · 孤儿文件{' '}
                  <Text
                    style={{
                      fontWeight: '700',
                      color:
                        stats.orphanFiles > 0 ? colors.amber : colors.success,
                    }}
                  >
                    {stats.orphanFiles} 张（{formatBytes(stats.orphanBytes)}）
                  </Text>
                </Text>

                <Pressable
                  style={({ pressed }) => [
                    styles.cleanupBtn,
                    (cleaning || stats.orphanFiles === 0) && styles.disabled,
                    pressed && styles.pressed,
                  ]}
                  onPress={handleCleanupOrphans}
                  disabled={cleaning || stats.orphanFiles === 0}
                >
                  {cleaning ? (
                    <ActivityIndicator size="small" color={colors.primaryDark} />
                  ) : (
                    <Ionicons
                      name="sparkles-outline"
                      size={15}
                      color={colors.primaryDark}
                    />
                  )}
                  <Text style={styles.cleanupBtnText}>
                    {stats.orphanFiles > 0
                      ? `一键清理 ${stats.orphanFiles} 张孤儿图片（释放 ${formatBytes(
                          stats.orphanBytes
                        )}）`
                      : '当前无未引用孤儿图片'}
                  </Text>
                </Pressable>
              </>
            ) : null}
          </View>
        )}
      </CollapsibleSection>

      {/* Restore Preview & Strategy Modal */}
      <Modal
        visible={Boolean(pendingRestore)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!restoring) setPendingRestore(null);
        }}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>确认恢复备份</Text>
            {pendingRestore && (
              <>
                <Text style={styles.modalSubtitle}>
                  文件：{pendingRestore.fileName}
                </Text>
                <View style={styles.previewBox}>
                  <Text style={styles.previewLine}>
                    • 备份类型：
                    {pendingRestore.mode === 'full-zip'
                      ? '完整备份包（含照片）'
                      : '轻量备份（仅文字与 SOP）'}
                  </Text>
                  <Text style={styles.previewLine}>
                    • 导出时间：{formatDateTime(pendingRestore.exportedAt)}
                  </Text>
                  <Text style={styles.previewLine}>
                    • 内容摘要：{pendingRestore.projectCount} 个项目 ·{' '}
                    {pendingRestore.sopCount} 份 SOP ·{' '}
                    {pendingRestore.experimentCount} 份实验记录
                    {pendingRestore.photoCount > 0
                      ? ` · ${pendingRestore.photoCount} 张照片`
                      : ''}
                  </Text>
                </View>

                <Text style={styles.modalHint}>
                  请选择恢复方式（你的本机 API Key 不会被覆盖）：
                </Text>

                <View style={styles.modalActions}>
                  <Pressable
                    style={({ pressed }) => [
                      styles.modalPrimaryBtn,
                      restoring && styles.disabled,
                      pressed && styles.pressed,
                    ]}
                    onPress={() => void handleExecuteRestore('merge')}
                    disabled={restoring}
                  >
                    {restoring ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Text style={styles.modalPrimaryText}>
                        安全合并（推荐：保留本机已有数据）
                      </Text>
                    )}
                  </Pressable>

                  <Pressable
                    style={({ pressed }) => [
                      styles.modalDangerBtn,
                      restoring && styles.disabled,
                      pressed && styles.pressed,
                    ]}
                    onPress={() => void handleExecuteRestore('replace')}
                    disabled={restoring}
                  >
                    <Text style={styles.modalDangerText}>
                      完整覆盖（用此备份替换本机数据）
                    </Text>
                  </Pressable>

                  <Pressable
                    style={styles.modalCancelBtn}
                    onPress={() => setPendingRestore(null)}
                    disabled={restoring}
                  >
                    <Text style={styles.modalCancelText}>取消</Text>
                  </Pressable>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  sectionDesc: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.inkSecondary,
  },
  backupActionStack: {
    gap: 10,
  },
  primaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radii.md,
  },
  secondaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: '#C5E6E0',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radii.md,
  },
  outlineActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radii.md,
  },
  actionTextCol: {
    flex: 1,
    gap: 2,
  },
  primaryActionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  primaryActionSub: {
    fontSize: 11,
    color: 'rgba(255,255,255,0.85)',
  },
  secondaryActionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  actionSub: {
    fontSize: 11,
    color: colors.inkSecondary,
  },
  outlineActionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  presetGrid: {
    gap: 8,
  },
  qualityOption: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: 12,
    gap: 4,
  },
  qualityOptionActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  qualityOptionTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  qualityOptionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  qualityOptionDesc: {
    fontSize: 11,
    lineHeight: 16,
    color: colors.inkSecondary,
    paddingLeft: 23,
  },
  fineTuneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radii.md,
  },
  fineTuneMeta: {
    flex: 1,
    gap: 2,
  },
  fineTuneLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
  },
  fineTuneHint: {
    fontSize: 11,
    color: colors.inkSecondary,
  },
  stepperGroup: {
    flexDirection: 'row',
    gap: 6,
  },
  stepperBtn: {
    width: 32,
    height: 32,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  storageBox: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  storageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  storageTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
  },
  refreshText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  storageMetrics: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.inkSecondary,
  },
  cleanupBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primarySoft,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radii.sm,
  },
  cleanupBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 26, 29, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: spacing.lg,
    gap: spacing.md,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.ink,
  },
  modalSubtitle: {
    fontSize: 12,
    color: colors.inkSecondary,
    marginTop: -6,
  },
  previewBox: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 6,
  },
  previewLine: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.ink,
  },
  modalHint: {
    fontSize: 12,
    color: colors.inkSecondary,
  },
  modalActions: {
    gap: 8,
  },
  modalPrimaryBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: radii.md,
    alignItems: 'center',
  },
  modalPrimaryText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  modalDangerBtn: {
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: '#F3C0BD',
    paddingVertical: 11,
    borderRadius: radii.md,
    alignItems: 'center',
  },
  modalDangerText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.danger,
  },
  modalCancelBtn: {
    paddingVertical: 10,
    alignItems: 'center',
  },
  modalCancelText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  disabled: {
    opacity: 0.55,
  },
  pressed: {
    opacity: 0.82,
  },
});
