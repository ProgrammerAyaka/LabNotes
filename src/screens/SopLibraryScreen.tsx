import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { ImportSopModal } from '../components/ImportSopModal';
import { RecipeCalculatorModal } from '../components/RecipeCalculatorModal';
import { ShareSopModal } from '../components/ShareSopModal';
import { distillPersonalSop } from '../services/aiClient';
import { createId } from '../storage/storage';
import { colors, radii, spacing } from '../theme/colors';
import { AISettings, Experiment, PersonalSop } from '../types/lab';
import { showNotice } from '../utils/confirm';
import { formatDateTime } from '../utils/format';

interface SopLibraryScreenProps {
  sops: PersonalSop[];
  archivedExperiments: Experiment[];
  settings: AISettings;
  onAddSop: (sop: PersonalSop, startImmediately?: boolean) => void;
  onUpdateSop: (sop: PersonalSop) => void;
  onOpenSopDetail: (sopId: string) => void;
  onStartFromSop: (sop: PersonalSop) => void;
}

interface CategoryCluster {
  category: string;
  experiments: Experiment[];
  matchingSop: PersonalSop | null;
  unabsorbedCount: number;
}

export function SopLibraryScreen({
  sops,
  archivedExperiments,
  settings,
  onAddSop,
  onUpdateSop,
  onOpenSopDetail,
  onStartFromSop,
}: SopLibraryScreenProps) {
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [calculatorOpen, setCalculatorOpen] = useState(false);
  const [sharingSop, setSharingSop] = useState<PersonalSop | null>(null);
  const [customDistillOpen, setCustomDistillOpen] = useState(false);
  const [selectedExpIds, setSelectedExpIds] = useState<string[]>([]);
  const [targetSopId, setTargetSopId] = useState<string | null>(null);
  const [distillingKey, setDistillingKey] = useState<string | null>(null);

  // 自动按实验分类归类历史归档记录，发现可沉淀或可升级的 SOP 候选
  const clusters = useMemo<CategoryCluster[]>(() => {
    const map = new Map<string, Experiment[]>();
    archivedExperiments.forEach((exp) => {
      const cat = (exp.category || '生物湿实验').trim();
      const arr = map.get(cat) ?? [];
      arr.push(exp);
      map.set(cat, arr);
    });

    return Array.from(map.entries())
      .map(([category, list]) => {
        const matchingSop =
          sops.find((s) => s.category.trim() === category) ?? null;
        const absorbed = new Set(matchingSop?.sourceExperimentIds ?? []);
        const unabsorbedCount = list.filter((e) => !absorbed.has(e.id)).length;
        return {
          category,
          experiments: list,
          matchingSop,
          unabsorbedCount,
        };
      })
      .sort((a, b) => b.unabsorbedCount - a.unabsorbedCount);
  }, [archivedExperiments, sops]);

  const handleQuickDistillCluster = async (cluster: CategoryCluster) => {
    const targetSop = cluster.matchingSop;
    const absorbed = new Set(targetSop?.sourceExperimentIds ?? []);
    const toProcess = targetSop
      ? cluster.experiments.filter((e) => !absorbed.has(e.id))
      : cluster.experiments;

    if (toProcess.length === 0) {
      showNotice(
        '该分类已全部沉淀',
        `「${cluster.category}」下的归档记录已全部融入现有 SOP，做完新实验后再来升级吧。`
      );
      return;
    }

    setDistillingKey(cluster.category);
    try {
      const res = await distillPersonalSop(toProcess, targetSop, settings);
      const now = new Date().toISOString();
      if (targetSop) {
        const updated: PersonalSop = {
          ...res.sopDraft,
          id: targetSop.id,
          createdAt: targetSop.createdAt,
          updatedAt: now,
        };
        onUpdateSop(updated);
        showNotice(
          `SOP 已升级至 v${updated.version}`,
          res.fallbackReason ||
            `已吸收「${cluster.category}」的 ${toProcess.length} 条新记录，更新了成功参数与避坑经验。`
        );
      } else {
        const created: PersonalSop = {
          ...res.sopDraft,
          id: createId('sop'),
          createdAt: now,
          updatedAt: now,
        };
        onAddSop(created, false);
        showNotice(
          '已沉淀新 SOP Skill',
          res.fallbackReason ||
            `已从「${cluster.category}」的 ${toProcess.length} 次历史实验提炼出「${created.name}」。`
        );
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('沉淀 SOP 失败', msg);
    } finally {
      setDistillingKey(null);
    }
  };

  const handleCustomDistill = async () => {
    const picked = archivedExperiments.filter((e) =>
      selectedExpIds.includes(e.id)
    );
    if (picked.length === 0) {
      showNotice('请勾选至少 1 次归档实验', '选好要提炼的历史实验后点击开始沉淀。');
      return;
    }

    const existing = targetSopId
      ? sops.find((s) => s.id === targetSopId) ?? null
      : null;

    setDistillingKey('__custom__');
    try {
      const res = await distillPersonalSop(picked, existing, settings);
      const now = new Date().toISOString();
      if (existing) {
        const updated: PersonalSop = {
          ...res.sopDraft,
          id: existing.id,
          createdAt: existing.createdAt,
          updatedAt: now,
        };
        onUpdateSop(updated);
        setCustomDistillOpen(false);
        setSelectedExpIds([]);
        setTargetSopId(null);
        showNotice(
          `SOP 已升级至 v${updated.version}`,
          res.fallbackReason || `已融合 ${picked.length} 次实验经验更新「${updated.name}」。`
        );
      } else {
        const created: PersonalSop = {
          ...res.sopDraft,
          id: createId('sop'),
          createdAt: now,
          updatedAt: now,
        };
        onAddSop(created, false);
        setCustomDistillOpen(false);
        setSelectedExpIds([]);
        setTargetSopId(null);
        showNotice(
          '新 SOP Skill 已沉淀',
          res.fallbackReason || `已为你生成「${created.name}」，下次实验可直接一键调用。`
        );
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('沉淀 SOP 失败', msg);
    } finally {
      setDistillingKey(null);
    }
  };

  const toggleSelectExp = (id: string) => {
    setSelectedExpIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          <View style={styles.headerTitleCol}>
            <Text style={styles.kicker}>SOP SKILLS · 个人实验技能库</Text>
            <Text style={styles.heading}>我的标准 SOP 库</Text>
          </View>
          <Pressable
            style={({ pressed }) => [
              styles.calcBtn,
              pressed && styles.pressed,
            ]}
            onPress={() => setCalculatorOpen(true)}
          >
            <Ionicons name="calculator-outline" size={16} color={colors.primaryDark} />
            <Text style={styles.calcBtnText}>配液计算</Text>
          </Pressable>
        </View>
        <Text style={styles.subtitle}>
          导入外部 Protocol 或课题组 SOP，或让 AI 像 Agent 沉淀 Skill 一样，从你做过的历史实验里持续提炼成功配方与避坑清单。
        </Text>

        {/* Primary P1-1 & P1-3 Actions */}
        <View style={styles.actionRow}>
          <Pressable
            style={({ pressed }) => [styles.primaryAction, pressed && styles.pressed]}
            onPress={() => setImportModalOpen(true)}
          >
            <Ionicons name="document-attach-outline" size={17} color="#FFFFFF" />
            <Text style={styles.primaryActionText}>导入外部 SOP</Text>
          </Pressable>

          <Pressable
            style={({ pressed }) => [
              styles.secondaryAction,
              archivedExperiments.length === 0 && styles.disabled,
              pressed && styles.pressed,
            ]}
            onPress={() => {
              if (archivedExperiments.length === 0) {
                showNotice(
                  '还没有归档实验',
                  '先完成并归档至少 1 次实验，再来这里让 AI 帮你沉淀个人标准 SOP。'
                );
                return;
              }
              setSelectedExpIds(archivedExperiments.slice(0, 3).map((e) => e.id));
              setTargetSopId(null);
              setCustomDistillOpen(true);
            }}
          >
            <Ionicons name="sparkles-outline" size={17} color={colors.primaryDark} />
            <Text style={styles.secondaryActionText}>自由挑选实验沉淀</Text>
          </Pressable>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Smart Auto-Clustered Distillation Suggestions */}
        {clusters.some((c) => c.unabsorbedCount > 0) && (
          <View style={styles.smartBox}>
            <View style={styles.smartHeader}>
              <Ionicons name="sparkles" size={16} color="#2B3A8A" />
              <Text style={styles.smartTitle}>AI 发现可沉淀 / 可升级的同类实验</Text>
            </View>
            {clusters
              .filter((c) => c.unabsorbedCount > 0)
              .map((cluster) => {
                const isBusy = distillingKey === cluster.category;
                return (
                  <View key={cluster.category} style={styles.clusterRow}>
                    <View style={styles.clusterMeta}>
                      <Text style={styles.clusterName}>
                        {cluster.matchingSop
                          ? `升级「${cluster.matchingSop.name}」→ v${cluster.matchingSop.version + 1}`
                          : `从「${cluster.category}」沉淀新 SOP`}
                      </Text>
                      <Text style={styles.clusterSub}>
                        {cluster.matchingSop
                          ? `新增 ${cluster.unabsorbedCount} 次同类归档记录可吸收`
                          : `已归类 ${cluster.experiments.length} 次同类归档记录`}
                      </Text>
                    </View>
                    <Pressable
                      style={[
                        styles.clusterBtn,
                        isBusy && styles.disabled,
                      ]}
                      onPress={() => handleQuickDistillCluster(cluster)}
                      disabled={Boolean(distillingKey)}
                    >
                      {isBusy ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <Text style={styles.clusterBtnText}>
                          {cluster.matchingSop ? '一键升级' : '一键沉淀'}
                        </Text>
                      )}
                    </Pressable>
                  </View>
                );
              })}
          </View>
        )}

        {/* Saved SOP Skills List */}
        {sops.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconWrap}>
              <Ionicons name="library-outline" size={30} color={colors.primary} />
            </View>
            <Text style={styles.emptyTitle}>你的 SOP 技能库还是空的</Text>
            <Text style={styles.emptyDesc}>
              • 点上方「导入外部 SOP」，粘贴文本或拍纸质 Protocol 即可立刻转成带拍照打卡点的执行清单；{'\n'}
              • 或归档 1–2 次实验后点「一键沉淀」，AI 会自动总结你的专属配方与避坑经验。
            </Text>
          </View>
        ) : (
          sops.map((sop) => {
            const photoCheckpoints = sop.steps.filter((s) => s.photoRequired).length;
            return (
              <Pressable
                key={sop.id}
                style={({ pressed }) => [styles.sopCard, pressed && styles.pressed]}
                onPress={() => onOpenSopDetail(sop.id)}
              >
                <View style={styles.sopTopRow}>
                  <View style={styles.sopBadges}>
                    <View style={styles.versionPill}>
                      <Text style={styles.versionPillText}>v{sop.version}</Text>
                    </View>
                    <View style={styles.categoryPill}>
                      <Text style={styles.categoryPillText}>{sop.category}</Text>
                    </View>
                    <Text style={styles.originBadge}>
                      {sop.sharedBy
                        ? `来自 ${sop.sharedBy}`
                        : sop.origin === 'distilled'
                        ? `沉淀自 ${sop.sourceExperimentIds.length} 次实验`
                        : '导入 SOP'}
                    </Text>
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={17}
                    color={colors.inkMuted}
                  />
                </View>

                <Text style={styles.sopName}>{sop.name}</Text>
                <Text style={styles.sopSummary} numberOfLines={2}>
                  {sop.summary}
                </Text>

                {sop.pitfalls.length > 0 && (
                  <View style={styles.pitfallPreview}>
                    <Ionicons name="shield-outline" size={13} color={colors.amber} />
                    <Text style={styles.pitfallPreviewText} numberOfLines={1}>
                      避坑：{sop.pitfalls[0]}
                    </Text>
                  </View>
                )}

                <View style={styles.sopFooter}>
                  <Text style={styles.sopMetaStat}>
                    {sop.steps.length} 步 · {photoCheckpoints} 必拍
                    {sop.recipes.length > 0 ? ` · ${sop.recipes.length} 配方` : ''}
                    {sop.pitfalls.length > 0 ? ` · ${sop.pitfalls.length} 避坑` : ''}
                  </Text>
                  <View style={styles.sopFooterActions}>
                    <Pressable
                      style={styles.quickShareBtn}
                      onPress={(e) => {
                        e.stopPropagation?.();
                        setSharingSop(sop);
                      }}
                    >
                      <Ionicons
                        name="share-social-outline"
                        size={13}
                        color={colors.primaryDark}
                      />
                      <Text style={styles.quickShareText}>分享</Text>
                    </Pressable>
                    <Pressable
                      style={styles.quickStartBtn}
                      onPress={(e) => {
                        e.stopPropagation?.();
                        onStartFromSop(sop);
                      }}
                    >
                      <Ionicons name="play" size={12} color="#FFFFFF" />
                      <Text style={styles.quickStartText}>照此开做</Text>
                    </Pressable>
                  </View>
                </View>
              </Pressable>
            );
          })
        )}
      </ScrollView>

      {/* P1-1 Import Senior SOP Modal */}
      <ImportSopModal
        visible={importModalOpen}
        settings={settings}
        onClose={() => setImportModalOpen(false)}
        onSopCreated={(sop, startImmediately) => onAddSop(sop, startImmediately)}
      />

      {/* P2-3 Recipe & Dilution Calculator Modal */}
      <RecipeCalculatorModal
        visible={calculatorOpen}
        sops={sops}
        onClose={() => setCalculatorOpen(false)}
      />

      {/* SOP Share Modal (Dual-Mode .md / WeChat Passcode / .json) */}
      <ShareSopModal
        visible={Boolean(sharingSop)}
        sop={sharingSop}
        onClose={() => setSharingSop(null)}
      />

      {/* P1-3 Custom Multi-Experiment Distill Modal */}
      <Modal
        visible={customDistillOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCustomDistillOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>选择历史实验沉淀 SOP</Text>
              <Pressable
                style={styles.closeBtn}
                onPress={() => setCustomDistillOpen(false)}
              >
                <Ionicons name="close" size={20} color={colors.ink} />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={styles.modalBody}>
              <Text style={styles.modalLabel}>1. 沉淀方式</Text>
              <View style={styles.targetChipWrap}>
                <Pressable
                  style={[
                    styles.targetChip,
                    targetSopId === null && styles.targetChipActive,
                  ]}
                  onPress={() => setTargetSopId(null)}
                >
                  <Text
                    style={[
                      styles.targetChipText,
                      targetSopId === null && styles.targetChipTextActive,
                    ]}
                  >
                    生成全新 SOP (v1)
                  </Text>
                </Pressable>
                {sops.map((s) => (
                  <Pressable
                    key={s.id}
                    style={[
                      styles.targetChip,
                      targetSopId === s.id && styles.targetChipActive,
                    ]}
                    onPress={() => setTargetSopId(s.id)}
                  >
                    <Text
                      style={[
                        styles.targetChipText,
                        targetSopId === s.id && styles.targetChipTextActive,
                      ]}
                    >
                      升级「{s.name}」→ v{s.version + 1}
                    </Text>
                  </Pressable>
                ))}
              </View>

              <Text style={styles.modalLabel}>
                2. 勾选要融合的归档实验（已选 {selectedExpIds.length} 项）
              </Text>
              {archivedExperiments.map((exp) => {
                const checked = selectedExpIds.includes(exp.id);
                return (
                  <Pressable
                    key={exp.id}
                    style={[
                      styles.pickRow,
                      checked && styles.pickRowActive,
                    ]}
                    onPress={() => toggleSelectExp(exp.id)}
                  >
                    <Ionicons
                      name={checked ? 'checkbox' : 'square-outline'}
                      size={18}
                      color={checked ? colors.primary : colors.inkMuted}
                    />
                    <View style={styles.pickRowMeta}>
                      <Text style={styles.pickRowTitle} numberOfLines={1}>
                        {exp.title}
                      </Text>
                      <Text style={styles.pickRowSub}>
                        {exp.category} ·{' '}
                        {formatDateTime(exp.completedAt || exp.updatedAt)}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}

              <Pressable
                style={[
                  styles.confirmDistillBtn,
                  (distillingKey === '__custom__' || selectedExpIds.length === 0) &&
                    styles.disabled,
                ]}
                onPress={handleCustomDistill}
                disabled={
                  distillingKey === '__custom__' || selectedExpIds.length === 0
                }
              >
                {distillingKey === '__custom__' ? (
                  <>
                    <ActivityIndicator size="small" color="#FFFFFF" />
                    <Text style={styles.confirmDistillText}>
                      AI 正在归纳成功配方与避坑经验...
                    </Text>
                  </>
                ) : (
                  <>
                    <Ionicons name="sparkles" size={16} color="#FFFFFF" />
                    <Text style={styles.confirmDistillText}>开始 AI 沉淀 SOP</Text>
                  </>
                )}
              </Pressable>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
    gap: 8,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerTitleCol: {
    flex: 1,
  },
  calcBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: '#C5E6E0',
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: radii.md,
  },
  calcBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  kicker: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.1,
    color: colors.primary,
  },
  heading: {
    fontSize: 23,
    fontWeight: '800',
    color: colors.ink,
    marginTop: -2,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkSecondary,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  primaryAction: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: radii.md,
  },
  primaryActionText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  secondaryAction: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: '#C5E6E0',
    paddingVertical: 12,
    borderRadius: radii.md,
  },
  secondaryActionText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  content: {
    padding: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl + 24,
    gap: spacing.md,
  },
  smartBox: {
    backgroundColor: '#F2F6FF',
    borderRadius: radii.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#D6E0FA',
    gap: spacing.sm,
  },
  smartHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  smartTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#2B3A8A',
  },
  clusterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: spacing.sm + 2,
    borderWidth: 1,
    borderColor: '#DCE5FA',
  },
  clusterMeta: {
    flex: 1,
    gap: 2,
  },
  clusterName: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  clusterSub: {
    fontSize: 11,
    color: colors.inkSecondary,
  },
  clusterBtn: {
    backgroundColor: '#3730A3',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.md,
    minWidth: 74,
    alignItems: 'center',
  },
  clusterBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  emptyIconWrap: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
  },
  emptyDesc: {
    fontSize: 13,
    lineHeight: 20,
    color: colors.inkSecondary,
  },
  sopCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  sopTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sopBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  versionPill: {
    backgroundColor: colors.primary,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radii.sm,
  },
  versionPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  categoryPill: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radii.sm,
  },
  categoryPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  originBadge: {
    fontSize: 11,
    color: colors.inkMuted,
  },
  sopName: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.ink,
  },
  sopSummary: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkSecondary,
  },
  pitfallPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.amberSoft,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radii.sm,
  },
  pitfallPreviewText: {
    flex: 1,
    fontSize: 11,
    fontWeight: '600',
    color: '#8C4D04',
  },
  sopFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
    marginTop: 2,
  },
  sopMetaStat: {
    fontSize: 12,
    color: colors.inkMuted,
    fontWeight: '600',
  },
  sopFooterActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  quickShareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: radii.pill,
  },
  quickShareText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  quickStartBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radii.pill,
  },
  quickStartText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(13, 24, 28, 0.58)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    maxHeight: '86%',
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.ink,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBody: {
    padding: spacing.lg,
    gap: spacing.md,
    paddingBottom: spacing.xxl,
  },
  modalLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  targetChipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  targetChip: {
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  targetChipActive: {
    backgroundColor: '#EEF2FF',
    borderColor: '#4F46E5',
  },
  targetChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  targetChipTextActive: {
    color: '#3730A3',
    fontWeight: '700',
  },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.bg,
    padding: spacing.sm + 2,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pickRowActive: {
    borderColor: colors.primary,
    backgroundColor: '#F3FBF9',
  },
  pickRowMeta: {
    flex: 1,
  },
  pickRowTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  pickRowSub: {
    fontSize: 11,
    color: colors.inkMuted,
  },
  confirmDistillBtn: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    paddingVertical: 14,
    borderRadius: radii.md,
  },
  confirmDistillText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  disabled: {
    opacity: 0.55,
  },
  pressed: {
    opacity: 0.82,
  },
});
