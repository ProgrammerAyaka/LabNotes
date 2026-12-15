import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { RecipeCalculatorModal } from '../components/RecipeCalculatorModal';
import { ShareSopModal } from '../components/ShareSopModal';
import { useHardwareBack } from '../hooks/useHardwareBack';
import { distillPersonalSop } from '../services/aiClient';
import { exportSopToMarkdown } from '../services/markdownExport';
import { exportSopToPdf } from '../services/pdfExport';
import { createId } from '../storage/storage';
import { colors, radii, spacing } from '../theme/colors';
import {
  AISettings,
  Experiment,
  LabProject,
  PersonalSop,
  SopRecipe,
  SopStepTemplate,
} from '../types/lab';
import { confirmAction, showNotice } from '../utils/confirm';
import { formatDateTime } from '../utils/format';

interface SopStepDraft {
  stepId: string | null; // null 表示新建步骤
  insertAfterId?: string | null;
  title: string;
  instruction: string;
  caution: string;
  durationMinutes: string;
  photoRequired: boolean;
  photoPrompt: string;
}

function renumberSopSteps(steps: SopStepTemplate[]): SopStepTemplate[] {
  return steps.map((s, idx) => ({ ...s, order: idx + 1 }));
}

interface SopDetailScreenProps {
  sop: PersonalSop;
  allSops: PersonalSop[];
  projects: LabProject[];
  archivedExperiments: Experiment[];
  settings: AISettings;
  onUpdateSop: (updated: PersonalSop) => void;
  onDeleteSop: (sopId: string) => void;
  onStartFromSop: (sop: PersonalSop, projectId?: string) => void;
  onBack: () => void;
}

export function SopDetailScreen({
  sop,
  allSops,
  projects,
  archivedExperiments,
  settings,
  onUpdateSop,
  onDeleteSop,
  onStartFromSop,
  onBack,
}: SopDetailScreenProps) {
  const [selectedProjectId, setSelectedProjectId] = useState<string | undefined>(
    undefined
  );
  const [showEvolvePicker, setShowEvolvePicker] = useState(false);
  const [pickedExpIds, setPickedExpIds] = useState<string[]>([]);
  const [evolving, setEvolving] = useState(false);
  const [exporting, setExporting] = useState<'pdf' | 'md' | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [calcRecipe, setCalcRecipe] = useState<SopRecipe | null>(null);
  const [calcOpen, setCalcOpen] = useState(false);
  const [editingMeta, setEditingMeta] = useState(false);
  const [draftName, setDraftName] = useState(sop.name);
  const [draftSummary, setDraftSummary] = useState(sop.summary);
  const [draftParamsText, setDraftParamsText] = useState(
    sop.keyParameters.join('\n')
  );
  const [draftPitfallsText, setDraftPitfallsText] = useState(
    sop.pitfalls.join('\n')
  );
  const [stepDraft, setStepDraft] = useState<SopStepDraft | null>(null);

  // 适配系统级返回：优先退出步骤编辑 / 元信息编辑 / 进化选择面板，否则返回 SOP 库
  useHardwareBack(() => {
    if (stepDraft) {
      setStepDraft(null);
      return true;
    }
    if (editingMeta) {
      setEditingMeta(false);
      return true;
    }
    if (showEvolvePicker) {
      setShowEvolvePicker(false);
      return true;
    }
    onBack();
    return true;
  });

  const unabsorbedExperiments = useMemo(() => {
    const absorbed = new Set(sop.sourceExperimentIds);
    return archivedExperiments.filter((e) => !absorbed.has(e.id));
  }, [archivedExperiments, sop.sourceExperimentIds]);

  const togglePickExp = (id: string) => {
    setPickedExpIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleEvolveSop = async () => {
    const selected = unabsorbedExperiments.filter((e) =>
      pickedExpIds.includes(e.id)
    );
    if (selected.length === 0) {
      showNotice('请先勾选实验记录', '至少勾选 1 次未吸收的历史实验来升级本 SOP。');
      return;
    }

    setEvolving(true);
    try {
      const res = await distillPersonalSop(selected, sop, settings);
      const updated: PersonalSop = {
        ...res.sopDraft,
        id: sop.id,
        createdAt: sop.createdAt,
        updatedAt: new Date().toISOString(),
      };
      onUpdateSop(updated);
      setPickedExpIds([]);
      setShowEvolvePicker(false);
      showNotice(
        `SOP 已升级至 v${updated.version}`,
        res.fallbackReason ||
          `已融合 ${selected.length} 次新实验的参数与避坑经验，下次做实验可直接按新版执行。`
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('SOP 迭代升级失败', msg);
    } finally {
      setEvolving(false);
    }
  };

  const handleSaveMeta = () => {
    if (!draftName.trim()) return;
    onUpdateSop({
      ...sop,
      name: draftName.trim(),
      summary: draftSummary.trim() || sop.summary,
      keyParameters: draftParamsText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
      pitfalls: draftPitfallsText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
      updatedAt: new Date().toISOString(),
    });
    setEditingMeta(false);
  };

  const commitSopSteps = (nextSteps: SopStepTemplate[]) => {
    onUpdateSop({
      ...sop,
      steps: renumberSopSteps(nextSteps),
      updatedAt: new Date().toISOString(),
    });
  };

  const handleOpenEditStep = (step: SopStepTemplate) => {
    setStepDraft({
      stepId: step.id,
      title: step.title,
      instruction: step.instruction,
      caution: step.caution ?? '',
      durationMinutes: step.durationMinutes ? String(step.durationMinutes) : '',
      photoRequired: step.photoRequired,
      photoPrompt: step.photoPrompt ?? '',
    });
  };

  const handleOpenAddStep = (insertAfterId: string | null = null) => {
    setStepDraft({
      stepId: null,
      insertAfterId,
      title: '',
      instruction: '',
      caution: '',
      durationMinutes: '',
      photoRequired: false,
      photoPrompt: '',
    });
  };

  const handleSaveStepDraft = () => {
    if (!stepDraft) return;
    const trimmedTitle = stepDraft.title.trim();
    if (!trimmedTitle) {
      showNotice('步骤标题不能为空', '请输入清晰的步骤短标题。');
      return;
    }

    const parsedMin = Number.parseInt(stepDraft.durationMinutes.trim(), 10);
    const durationMinutes =
      Number.isFinite(parsedMin) && parsedMin > 0 ? parsedMin : undefined;

    if (stepDraft.stepId) {
      const next = sop.steps.map((s) =>
        s.id === stepDraft.stepId
          ? {
              ...s,
              title: trimmedTitle,
              instruction:
                stepDraft.instruction.trim() || '按实验室标准操作执行本步骤。',
              caution: stepDraft.caution.trim() || undefined,
              durationMinutes,
              photoRequired: stepDraft.photoRequired,
              photoPrompt: stepDraft.photoRequired
                ? stepDraft.photoPrompt.trim() || '拍摄本步骤关键操作或结果留档。'
                : undefined,
            }
          : s
      );
      commitSopSteps(next);
    } else {
      const created: SopStepTemplate = {
        id: createId('sop_step'),
        order: sop.steps.length + 1,
        title: trimmedTitle,
        instruction:
          stepDraft.instruction.trim() || '按实验室标准操作执行本步骤。',
        caution: stepDraft.caution.trim() || undefined,
        durationMinutes,
        photoRequired: stepDraft.photoRequired,
        photoPrompt: stepDraft.photoRequired
          ? stepDraft.photoPrompt.trim() || '拍摄本步骤关键操作或结果留档。'
          : undefined,
      };
      if (stepDraft.insertAfterId) {
        const idx = sop.steps.findIndex((s) => s.id === stepDraft.insertAfterId);
        if (idx >= 0) {
          const next = [...sop.steps];
          next.splice(idx + 1, 0, created);
          commitSopSteps(next);
        } else {
          commitSopSteps([...sop.steps, created]);
        }
      } else {
        commitSopSteps([...sop.steps, created]);
      }
    }
    setStepDraft(null);
  };

  const handleMoveSopStep = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= sop.steps.length) return;
    const copy = [...sop.steps];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    commitSopSteps(copy);
  };

  const handleDeleteSopStep = async (step: SopStepTemplate) => {
    if (sop.steps.length <= 1) {
      showNotice('至少保留 1 个步骤', '可以直接编辑该步骤内容，或新增步骤后再删除。');
      return;
    }
    const ok = await confirmAction(
      '删除 SOP 步骤',
      `确定删除第 ${step.order} 步「${step.title}」吗？`,
      '确认删除',
      '取消'
    );
    if (!ok) return;
    commitSopSteps(sop.steps.filter((s) => s.id !== step.id));
    if (stepDraft?.stepId === step.id) {
      setStepDraft(null);
    }
  };

  const handleDelete = async () => {
    const ok = await confirmAction(
      '删除个人 SOP',
      `确定删除「${sop.name}」吗？历史实验记录不会被删除。`,
      '确认删除',
      '取消'
    );
    if (ok) {
      onDeleteSop(sop.id);
    }
  };

  const handleExportSop = async (format: 'pdf' | 'md') => {
    setExporting(format);
    try {
      const res =
        format === 'pdf'
          ? await exportSopToPdf(sop)
          : await exportSopToMarkdown(sop);
      if (res.ok && res.message) {
        showNotice(
          format === 'pdf' ? 'SOP PDF 导出完成' : 'SOP Markdown 导出完成',
          res.message
        );
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('导出 SOP 失败', msg);
    } finally {
      setExporting(null);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Top Bar */}
      <View style={styles.header}>
        <Pressable style={styles.backBtn} onPress={onBack} hitSlop={10}>
          <Ionicons name="chevron-back" size={22} color={colors.ink} />
        </Pressable>
        <View style={styles.headerCenter}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {sop.name}
          </Text>
          <Text style={styles.headerSub}>
            v{sop.version} · 更新于 {formatDateTime(sop.updatedAt)}
          </Text>
        </View>
        <Pressable
          style={styles.shareHeaderBtn}
          onPress={() => setShareOpen(true)}
          hitSlop={6}
        >
          <Ionicons name="share-social-outline" size={16} color="#FFFFFF" />
          <Text style={styles.shareHeaderText}>分享</Text>
        </Pressable>
        <Pressable
          style={styles.iconBtn}
          onPress={() => {
            setDraftName(sop.name);
            setDraftSummary(sop.summary);
            setDraftParamsText(sop.keyParameters.join('\n'));
            setDraftPitfallsText(sop.pitfalls.join('\n'));
            setEditingMeta((v) => !v);
          }}
          hitSlop={8}
        >
          <Ionicons name="create-outline" size={18} color={colors.primaryDark} />
        </Pressable>
        <Pressable
          style={[styles.iconBtn, styles.dangerIconBtn]}
          onPress={handleDelete}
          hitSlop={8}
        >
          <Ionicons name="trash-outline" size={17} color={colors.danger} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Hero Card & One-Tap Launch */}
        <View style={styles.heroCard}>
          <View style={styles.badgeRow}>
            <View style={styles.versionBadge}>
              <Text style={styles.versionText}>Skill v{sop.version}</Text>
            </View>
            <View style={styles.categoryBadge}>
              <Text style={styles.categoryText}>{sop.category}</Text>
            </View>
            <Text style={styles.originText}>
              {sop.sharedBy
                ? `来自：${sop.sharedBy}`
                : sop.origin === 'distilled'
                ? `已吸收 ${sop.sourceExperimentIds.length} 次实战`
                : sop.origin === 'imported'
                ? '外部 SOP 导入'
                : '手动创建'}
            </Text>
          </View>

          {editingMeta ? (
            <View style={styles.editBlock}>
              <Text style={styles.editLabel}>SOP 名称</Text>
              <TextInput
                style={styles.editInput}
                value={draftName}
                onChangeText={setDraftName}
              />
              <Text style={styles.editLabel}>简介</Text>
              <TextInput
                style={[styles.editInput, styles.editMulti]}
                value={draftSummary}
                onChangeText={setDraftSummary}
                multiline
              />
              <Text style={styles.editLabel}>关键参数（每行一条）</Text>
              <TextInput
                style={[styles.editInput, styles.editMulti]}
                value={draftParamsText}
                onChangeText={setDraftParamsText}
                placeholder="例如：浓缩胶 80V 25min，分离胶 120V 45min"
                placeholderTextColor={colors.inkMuted}
                multiline
              />
              <Text style={styles.editLabel}>个人避坑经验（每行一条）</Text>
              <TextInput
                style={[styles.editInput, styles.editMulti]}
                value={draftPitfallsText}
                onChangeText={setDraftPitfallsText}
                multiline
              />
              <View style={styles.editActions}>
                <Pressable
                  style={styles.cancelSmallBtn}
                  onPress={() => setEditingMeta(false)}
                >
                  <Text style={styles.cancelSmallText}>取消</Text>
                </Pressable>
                <Pressable style={styles.saveSmallBtn} onPress={handleSaveMeta}>
                  <Text style={styles.saveSmallText}>保存修改</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Text style={styles.summaryText}>{sop.summary}</Text>
          )}

          {/* Optional Project binding before starting */}
          {projects.length > 0 && (
            <View style={styles.projectSelectWrap}>
              <Text style={styles.projectSelectLabel}>启动实验时关联项目（可选）：</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.projectChipRow}
              >
                <Pressable
                  style={[
                    styles.projectChip,
                    !selectedProjectId && styles.projectChipActive,
                  ]}
                  onPress={() => setSelectedProjectId(undefined)}
                >
                  <Text
                    style={[
                      styles.projectChipText,
                      !selectedProjectId && styles.projectChipTextActive,
                    ]}
                  >
                    不指定项目
                  </Text>
                </Pressable>
                {projects.map((p) => (
                  <Pressable
                    key={p.id}
                    style={[
                      styles.projectChip,
                      selectedProjectId === p.id && styles.projectChipActive,
                    ]}
                    onPress={() => setSelectedProjectId(p.id)}
                  >
                    <Text
                      style={[
                        styles.projectChipText,
                        selectedProjectId === p.id && styles.projectChipTextActive,
                      ]}
                    >
                      {p.name}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          )}

          <Pressable
            style={({ pressed }) => [styles.launchBtn, pressed && styles.pressed]}
            onPress={() => onStartFromSop(sop, selectedProjectId)}
          >
            <Ionicons name="play-circle" size={19} color="#FFFFFF" />
            <Text style={styles.launchBtnText}>一键照此 SOP 开始今天实验</Text>
          </Pressable>

          {/* P2-2 Export SOP as PDF or Markdown */}
          <View style={styles.exportRow}>
            <Pressable
              style={[styles.exportPillBtn, Boolean(exporting) && styles.disabled]}
              onPress={() => handleExportSop('pdf')}
              disabled={Boolean(exporting)}
            >
              {exporting === 'pdf' ? (
                <ActivityIndicator size="small" color={colors.primaryDark} />
              ) : (
                <>
                  <Ionicons
                    name="document-text-outline"
                    size={15}
                    color={colors.primaryDark}
                  />
                  <Text style={styles.exportPillText}>导出 SOP (PDF)</Text>
                </>
              )}
            </Pressable>
            <Pressable
              style={[styles.exportPillBtn, Boolean(exporting) && styles.disabled]}
              onPress={() => handleExportSop('md')}
              disabled={Boolean(exporting)}
            >
              {exporting === 'md' ? (
                <ActivityIndicator size="small" color={colors.primaryDark} />
              ) : (
                <>
                  <Ionicons
                    name="code-slash-outline"
                    size={15}
                    color={colors.primaryDark}
                  />
                  <Text style={styles.exportPillText}>导出 Markdown</Text>
                </>
              )}
            </Pressable>
          </View>
        </View>

        {/* Evolve / Upgrade SOP Panel (vN -> vN+1) */}
        <View style={styles.evolveCard}>
          <Pressable
            style={styles.evolveHeader}
            onPress={() => setShowEvolvePicker((v) => !v)}
          >
            <View style={styles.evolveHeaderLeft}>
              <Ionicons name="trending-up" size={17} color="#2B3A8A" />
              <View>
                <Text style={styles.evolveTitle}>
                  吸收新实验记录，迭代升级至 v{sop.version + 1}
                </Text>
                <Text style={styles.evolveSub}>
                  {unabsorbedExperiments.length > 0
                    ? `有 ${unabsorbedExperiments.length} 条未吸收的归档记录可融合`
                    : '所有归档记录均已吸收完毕，做完新实验后再来升级'}
                </Text>
              </View>
            </View>
            <Ionicons
              name={showEvolvePicker ? 'chevron-up' : 'chevron-down'}
              size={18}
              color="#2B3A8A"
            />
          </Pressable>

          {showEvolvePicker && (
            <View style={styles.evolveBody}>
              {unabsorbedExperiments.length === 0 ? (
                <Text style={styles.emptySmall}>暂无新的归档实验记录。</Text>
              ) : (
                <>
                  {unabsorbedExperiments.map((exp) => {
                    const checked = pickedExpIds.includes(exp.id);
                    return (
                      <Pressable
                        key={exp.id}
                        style={[
                          styles.pickRow,
                          checked && styles.pickRowActive,
                        ]}
                        onPress={() => togglePickExp(exp.id)}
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
                            {(exp.completedAt || exp.updatedAt).slice(0, 10)}
                          </Text>
                        </View>
                      </Pressable>
                    );
                  })}

                  <Pressable
                    style={[
                      styles.evolveRunBtn,
                      (evolving || pickedExpIds.length === 0) && styles.disabled,
                    ]}
                    onPress={handleEvolveSop}
                    disabled={evolving || pickedExpIds.length === 0}
                  >
                    {evolving ? (
                      <>
                        <ActivityIndicator size="small" color="#FFFFFF" />
                        <Text style={styles.evolveRunText}>
                          AI 正在提炼新经验并升级 SOP...
                        </Text>
                      </>
                    ) : (
                      <>
                        <Ionicons name="sparkles" size={16} color="#FFFFFF" />
                        <Text style={styles.evolveRunText}>
                          融合已选的 {pickedExpIds.length} 条记录，升级为 v
                          {sop.version + 1}
                        </Text>
                      </>
                    )}
                  </Pressable>
                </>
              )}
            </View>
          )}
        </View>

        {/* Key Parameters */}
        {sop.keyParameters.length > 0 && (
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeader}>
              <Ionicons name="options-outline" size={17} color={colors.primary} />
              <Text style={styles.sectionTitle}>验证有效的关键参数</Text>
            </View>
            {sop.keyParameters.map((param, idx) => (
              <Text key={`p_${idx}`} style={styles.bulletText}>
                • {param}
              </Text>
            ))}
          </View>
        )}

        {/* Pitfalls */}
        {sop.pitfalls.length > 0 && (
          <View style={[styles.sectionCard, styles.pitfallCard]}>
            <View style={styles.sectionHeader}>
              <Ionicons name="shield-checkmark-outline" size={17} color={colors.amber} />
              <Text style={styles.sectionTitle}>个人专属避坑清单</Text>
            </View>
            {sop.pitfalls.map((pitfall, idx) => (
              <Text key={`pit_${idx}`} style={styles.pitfallText}>
                ⚠️ {pitfall}
              </Text>
            ))}
          </View>
        )}

        {/* Recipes (Linked with P2 Calculator!) */}
        {sop.recipes.length > 0 && (
          <View style={styles.sectionCard}>
            <View style={styles.sectionHeader}>
              <Ionicons name="beaker-outline" size={17} color={colors.primary} />
              <Text style={styles.sectionTitle}>沉淀试剂配方</Text>
            </View>
            {sop.recipes.map((recipe, rIdx) => (
              <View key={`rec_${rIdx}`} style={styles.recipeBox}>
                <View style={styles.recipeHeader}>
                  <View style={styles.recipeTitleCol}>
                    <Text style={styles.recipeName}>{recipe.name}</Text>
                    <Text style={styles.recipeBase}>基准：{recipe.baseVolume}</Text>
                  </View>
                  <Pressable
                    style={styles.calcRecipeBtn}
                    onPress={() => {
                      setCalcRecipe(recipe);
                      setCalcOpen(true);
                    }}
                  >
                    <Ionicons
                      name="calculator-outline"
                      size={13}
                      color="#FFFFFF"
                    />
                    <Text style={styles.calcRecipeBtnText}>按体积换算</Text>
                  </Pressable>
                </View>
                {recipe.ingredients.map((ing, iIdx) => (
                  <View key={`ing_${iIdx}`} style={styles.ingredientRow}>
                    <Text style={styles.ingName}>
                      {ing.name}
                      {ing.note ? `（${ing.note}）` : ''}
                    </Text>
                    <Text style={styles.ingAmount}>
                      {ing.amount} {ing.unit}
                    </Text>
                  </View>
                ))}
              </View>
            ))}
          </View>
        )}

        {/* Standard Steps (Full Inline Edit / Reorder / Insert / Delete) */}
        <View style={styles.sectionCard}>
          <View style={styles.stepsHeaderRow}>
            <View style={styles.sectionHeader}>
              <Ionicons name="list-outline" size={17} color={colors.primary} />
              <Text style={styles.sectionTitle}>
                标准执行步骤（共 {sop.steps.length} 步）
              </Text>
            </View>
            <Pressable
              style={styles.addStepHeaderBtn}
              onPress={() => handleOpenAddStep(null)}
            >
              <Ionicons name="add" size={15} color={colors.primaryDark} />
              <Text style={styles.addStepHeaderText}>新增步骤</Text>
            </Pressable>
          </View>

          {sop.steps.map((step, index) => {
            const isEditingThis = stepDraft?.stepId === step.id;
            const isInsertingAfter =
              stepDraft !== null &&
              stepDraft.stepId === null &&
              stepDraft.insertAfterId === step.id;

            return (
              <View key={step.id} style={styles.stepBlock}>
                <View style={styles.stepRow}>
                  <View style={styles.stepNumCircle}>
                    <Text style={styles.stepNumText}>{step.order}</Text>
                  </View>
                  <View style={styles.stepContent}>
                    {isEditingThis && stepDraft ? (
                      <View style={styles.stepEditorCard}>
                        <Text style={styles.editLabel}>步骤标题 *</Text>
                        <TextInput
                          style={styles.editInput}
                          value={stepDraft.title}
                          onChangeText={(val) =>
                            setStepDraft({ ...stepDraft, title: val })
                          }
                          placeholder="步骤短标题"
                          placeholderTextColor={colors.inkMuted}
                        />

                        <Text style={styles.editLabel}>具体操作说明</Text>
                        <TextInput
                          style={[styles.editInput, styles.editMulti]}
                          value={stepDraft.instruction}
                          onChangeText={(val) =>
                            setStepDraft({ ...stepDraft, instruction: val })
                          }
                          placeholder="详细步骤、体积、温度、时间..."
                          placeholderTextColor={colors.inkMuted}
                          multiline
                        />

                        <Text style={styles.editLabel}>防坑提醒（选填）</Text>
                        <TextInput
                          style={styles.editInput}
                          value={stepDraft.caution}
                          onChangeText={(val) =>
                            setStepDraft({ ...stepDraft, caution: val })
                          }
                          placeholder="新手容易出错的点"
                          placeholderTextColor={colors.inkMuted}
                        />

                        <Text style={styles.editLabel}>
                          建议倒计时时长（分钟，选填）
                        </Text>
                        <TextInput
                          style={styles.editInput}
                          value={stepDraft.durationMinutes}
                          onChangeText={(val) =>
                            setStepDraft({
                              ...stepDraft,
                              durationMinutes: val.replace(/[^\d]/g, ''),
                            })
                          }
                          placeholder="如：30（留空表示不预设计时）"
                          placeholderTextColor={colors.inkMuted}
                          keyboardType="number-pad"
                        />

                        <Pressable
                          style={styles.toggleRow}
                          onPress={() =>
                            setStepDraft({
                              ...stepDraft,
                              photoRequired: !stepDraft.photoRequired,
                            })
                          }
                        >
                          <Ionicons
                            name={
                              stepDraft.photoRequired
                                ? 'checkbox'
                                : 'square-outline'
                            }
                            size={18}
                            color={colors.primary}
                          />
                          <Text style={styles.toggleText}>
                            设为「必拍照片打卡点」
                          </Text>
                        </Pressable>

                        {stepDraft.photoRequired && (
                          <TextInput
                            style={styles.editInput}
                            value={stepDraft.photoPrompt}
                            onChangeText={(val) =>
                              setStepDraft({ ...stepDraft, photoPrompt: val })
                            }
                            placeholder="拍照指引（如：拍蛋白胶全图并标泳道）"
                            placeholderTextColor={colors.inkMuted}
                          />
                        )}

                        <View style={styles.editActions}>
                          <Pressable
                            style={styles.cancelSmallBtn}
                            onPress={() => setStepDraft(null)}
                          >
                            <Text style={styles.cancelSmallText}>取消</Text>
                          </Pressable>
                          <Pressable
                            style={styles.saveSmallBtn}
                            onPress={handleSaveStepDraft}
                          >
                            <Text style={styles.saveSmallText}>保存步骤</Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : (
                      <>
                        <View style={styles.stepTitleLine}>
                          <Text style={styles.stepTitle}>{step.title}</Text>
                          {step.durationMinutes ? (
                            <Text style={styles.durationTag}>
                              ⏱ {step.durationMinutes} min
                            </Text>
                          ) : null}
                        </View>
                        <Text style={styles.stepInstruction}>
                          {step.instruction}
                        </Text>
                        {step.caution ? (
                          <Text style={styles.stepCaution}>
                            注意：{step.caution}
                          </Text>
                        ) : null}
                        {step.photoRequired ? (
                          <View style={styles.photoTag}>
                            <Ionicons name="camera" size={12} color={colors.amber} />
                            <Text style={styles.photoTagText}>
                              必拍打卡：{step.photoPrompt || '拍摄本步骤关键状态'}
                            </Text>
                          </View>
                        ) : null}

                        {/* Per-step edit / reorder / insert / delete toolbar */}
                        <View style={styles.stepActionsBar}>
                          <Pressable
                            style={styles.stepMiniBtn}
                            onPress={() => handleOpenEditStep(step)}
                          >
                            <Ionicons
                              name="create-outline"
                              size={13}
                              color={colors.primaryDark}
                            />
                            <Text style={styles.stepMiniText}>编辑</Text>
                          </Pressable>

                          <Pressable
                            style={styles.stepMiniBtn}
                            onPress={() => handleOpenAddStep(step.id)}
                          >
                            <Ionicons
                              name="add-outline"
                              size={14}
                              color={colors.primaryDark}
                            />
                            <Text style={styles.stepMiniText}>下方插入</Text>
                          </Pressable>

                          <Pressable
                            style={[
                              styles.stepMiniIconBtn,
                              index === 0 && styles.disabled,
                            ]}
                            onPress={() => handleMoveSopStep(index, -1)}
                            disabled={index === 0}
                          >
                            <Ionicons
                              name="arrow-up"
                              size={13}
                              color={colors.inkSecondary}
                            />
                          </Pressable>

                          <Pressable
                            style={[
                              styles.stepMiniIconBtn,
                              index === sop.steps.length - 1 && styles.disabled,
                            ]}
                            onPress={() => handleMoveSopStep(index, 1)}
                            disabled={index === sop.steps.length - 1}
                          >
                            <Ionicons
                              name="arrow-down"
                              size={13}
                              color={colors.inkSecondary}
                            />
                          </Pressable>

                          <Pressable
                            style={[styles.stepMiniIconBtn, styles.stepDelBtn]}
                            onPress={() => handleDeleteSopStep(step)}
                          >
                            <Ionicons
                              name="trash-outline"
                              size={13}
                              color={colors.danger}
                            />
                          </Pressable>
                        </View>
                      </>
                    )}
                  </View>
                </View>

                {/* Inline form when inserting right below this step */}
                {isInsertingAfter && stepDraft && (
                  <View style={styles.stepEditorCard}>
                    <Text style={styles.newStepHeading}>
                      在第 {step.order} 步下方插入新步骤
                    </Text>
                    <TextInput
                      style={styles.editInput}
                      value={stepDraft.title}
                      onChangeText={(val) =>
                        setStepDraft({ ...stepDraft, title: val })
                      }
                      placeholder="新步骤标题 *"
                      placeholderTextColor={colors.inkMuted}
                    />
                    <TextInput
                      style={[styles.editInput, styles.editMulti]}
                      value={stepDraft.instruction}
                      onChangeText={(val) =>
                        setStepDraft({ ...stepDraft, instruction: val })
                      }
                      placeholder="具体操作说明（选填）"
                      placeholderTextColor={colors.inkMuted}
                      multiline
                    />
                    <TextInput
                      style={styles.editInput}
                      value={stepDraft.durationMinutes}
                      onChangeText={(val) =>
                        setStepDraft({
                          ...stepDraft,
                          durationMinutes: val.replace(/[^\d]/g, ''),
                        })
                      }
                      placeholder="建议倒计时分钟数（选填）"
                      placeholderTextColor={colors.inkMuted}
                      keyboardType="number-pad"
                    />
                    <Pressable
                      style={styles.toggleRow}
                      onPress={() =>
                        setStepDraft({
                          ...stepDraft,
                          photoRequired: !stepDraft.photoRequired,
                        })
                      }
                    >
                      <Ionicons
                        name={
                          stepDraft.photoRequired ? 'checkbox' : 'square-outline'
                        }
                        size={18}
                        color={colors.primary}
                      />
                      <Text style={styles.toggleText}>设为「必拍照片打卡点」</Text>
                    </Pressable>
                    {stepDraft.photoRequired && (
                      <TextInput
                        style={styles.editInput}
                        value={stepDraft.photoPrompt}
                        onChangeText={(val) =>
                          setStepDraft({ ...stepDraft, photoPrompt: val })
                        }
                        placeholder="拍照指引（选填）"
                        placeholderTextColor={colors.inkMuted}
                      />
                    )}
                    <View style={styles.editActions}>
                      <Pressable
                        style={styles.cancelSmallBtn}
                        onPress={() => setStepDraft(null)}
                      >
                        <Text style={styles.cancelSmallText}>取消</Text>
                      </Pressable>
                      <Pressable
                        style={styles.saveSmallBtn}
                        onPress={handleSaveStepDraft}
                      >
                        <Text style={styles.saveSmallText}>确认插入</Text>
                      </Pressable>
                    </View>
                  </View>
                )}
              </View>
            );
          })}

          {/* Inline form when appending a new step at the bottom */}
          {stepDraft &&
            stepDraft.stepId === null &&
            !stepDraft.insertAfterId && (
              <View style={styles.stepEditorCard}>
                <Text style={styles.newStepHeading}>在末尾新增步骤</Text>
                <TextInput
                  style={styles.editInput}
                  value={stepDraft.title}
                  onChangeText={(val) =>
                    setStepDraft({ ...stepDraft, title: val })
                  }
                  placeholder="新步骤标题 *"
                  placeholderTextColor={colors.inkMuted}
                />
                <TextInput
                  style={[styles.editInput, styles.editMulti]}
                  value={stepDraft.instruction}
                  onChangeText={(val) =>
                    setStepDraft({ ...stepDraft, instruction: val })
                  }
                  placeholder="具体操作说明（选填）"
                  placeholderTextColor={colors.inkMuted}
                  multiline
                />
                <TextInput
                  style={styles.editInput}
                  value={stepDraft.caution}
                  onChangeText={(val) =>
                    setStepDraft({ ...stepDraft, caution: val })
                  }
                  placeholder="防坑提醒（选填）"
                  placeholderTextColor={colors.inkMuted}
                />
                <TextInput
                  style={styles.editInput}
                  value={stepDraft.durationMinutes}
                  onChangeText={(val) =>
                    setStepDraft({
                      ...stepDraft,
                      durationMinutes: val.replace(/[^\d]/g, ''),
                    })
                  }
                  placeholder="建议倒计时分钟数（选填）"
                  placeholderTextColor={colors.inkMuted}
                  keyboardType="number-pad"
                />
                <Pressable
                  style={styles.toggleRow}
                  onPress={() =>
                    setStepDraft({
                      ...stepDraft,
                      photoRequired: !stepDraft.photoRequired,
                    })
                  }
                >
                  <Ionicons
                    name={
                      stepDraft.photoRequired ? 'checkbox' : 'square-outline'
                    }
                    size={18}
                    color={colors.primary}
                  />
                  <Text style={styles.toggleText}>设为「必拍照片打卡点」</Text>
                </Pressable>
                {stepDraft.photoRequired && (
                  <TextInput
                    style={styles.editInput}
                    value={stepDraft.photoPrompt}
                    onChangeText={(val) =>
                      setStepDraft({ ...stepDraft, photoPrompt: val })
                    }
                    placeholder="拍照指引（选填）"
                    placeholderTextColor={colors.inkMuted}
                  />
                )}
                <View style={styles.editActions}>
                  <Pressable
                    style={styles.cancelSmallBtn}
                    onPress={() => setStepDraft(null)}
                  >
                    <Text style={styles.cancelSmallText}>取消</Text>
                  </Pressable>
                  <Pressable
                    style={styles.saveSmallBtn}
                    onPress={handleSaveStepDraft}
                  >
                    <Text style={styles.saveSmallText}>确认添加</Text>
                  </Pressable>
                </View>
              </View>
            )}
        </View>
      </ScrollView>

      <RecipeCalculatorModal
        visible={calcOpen}
        sops={allSops}
        initialRecipe={calcRecipe}
        onClose={() => setCalcOpen(false)}
      />

      <ShareSopModal
        visible={shareOpen}
        sop={sop}
        onClose={() => setShareOpen(false)}
      />
    </KeyboardAvoidingView>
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
    fontWeight: '800',
    color: colors.ink,
  },
  headerSub: {
    fontSize: 11,
    color: colors.inkMuted,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shareHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radii.md,
  },
  shareHeaderText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  dangerIconBtn: {
    backgroundColor: colors.dangerSoft,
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
    gap: spacing.sm + 2,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  versionBadge: {
    backgroundColor: colors.primary,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.sm,
  },
  versionText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  categoryBadge: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.sm,
  },
  categoryText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  originText: {
    marginLeft: 'auto',
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  summaryText: {
    fontSize: 14,
    lineHeight: 21,
    color: colors.ink,
  },
  editBlock: {
    gap: 8,
  },
  editLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.inkSecondary,
  },
  editInput: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 8,
    fontSize: 14,
    color: colors.ink,
  },
  editMulti: {
    minHeight: 68,
    textAlignVertical: 'top',
  },
  editActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  cancelSmallBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceMuted,
  },
  cancelSmallText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  saveSmallBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.sm,
    backgroundColor: colors.primary,
  },
  saveSmallText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  projectSelectWrap: {
    gap: 6,
  },
  projectSelectLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  projectChipRow: {
    gap: 6,
  },
  projectChip: {
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  projectChipActive: {
    backgroundColor: '#EEF2FF',
    borderColor: '#4F46E5',
  },
  projectChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  projectChipTextActive: {
    color: '#3730A3',
    fontWeight: '700',
  },
  launchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    paddingVertical: 14,
    borderRadius: radii.md,
  },
  launchBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  exportRow: {
    flexDirection: 'row',
    gap: 8,
  },
  exportPillBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: '#C5E6E0',
    paddingVertical: 10,
    borderRadius: radii.md,
  },
  exportPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  recipeTitleCol: {
    flex: 1,
    gap: 2,
  },
  calcRecipeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
  },
  calcRecipeBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  evolveCard: {
    backgroundColor: '#F2F6FF',
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: '#D6E0FA',
    overflow: 'hidden',
  },
  evolveHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.md,
    gap: 8,
  },
  evolveHeaderLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  evolveTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#2B3A8A',
  },
  evolveSub: {
    fontSize: 11,
    color: colors.inkSecondary,
    marginTop: 2,
  },
  evolveBody: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: '#DCE5FA',
    paddingTop: spacing.sm + 2,
  },
  emptySmall: {
    fontSize: 12,
    color: colors.inkMuted,
  },
  pickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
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
  evolveRunBtn: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#3730A3',
    paddingVertical: 12,
    borderRadius: radii.md,
  },
  evolveRunText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  sectionCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.md + 2,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  pitfallCard: {
    backgroundColor: '#FFFDF8',
    borderColor: colors.amberBorder,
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
  bulletText: {
    fontSize: 13,
    lineHeight: 20,
    color: colors.ink,
  },
  pitfallText: {
    fontSize: 13,
    lineHeight: 20,
    color: '#8C4D04',
  },
  recipeBox: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 6,
  },
  recipeHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingBottom: 6,
  },
  recipeName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
  },
  recipeBase: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  ingredientRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  ingName: {
    flex: 1,
    fontSize: 13,
    color: colors.inkSecondary,
  },
  ingAmount: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  stepsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  addStepHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
  },
  addStepHeaderText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  stepBlock: {
    gap: 8,
  },
  stepActionsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  stepMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  stepMiniText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  stepMiniIconBtn: {
    width: 26,
    height: 26,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepDelBtn: {
    marginLeft: 'auto',
    backgroundColor: colors.dangerSoft,
  },
  stepEditorCard: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.primary,
    gap: 8,
  },
  newStepHeading: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  toggleText: {
    fontSize: 13,
    color: colors.ink,
  },
  stepNumCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepNumText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  stepContent: {
    flex: 1,
    gap: 4,
  },
  stepTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  stepTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
  },
  durationTag: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radii.pill,
  },
  stepInstruction: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkSecondary,
  },
  stepCaution: {
    fontSize: 12,
    lineHeight: 17,
    color: '#8C4D04',
  },
  photoTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.amberSoft,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radii.sm,
    alignSelf: 'flex-start',
  },
  photoTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.amber,
  },
  disabled: {
    opacity: 0.55,
  },
  pressed: {
    opacity: 0.82,
  },
});
