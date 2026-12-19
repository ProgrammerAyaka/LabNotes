import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { LabImage } from '../components/LabImage';
import { ProjectModal } from '../components/ProjectModal';
import {
  canUseRealAI,
  extractSopContextFromImages,
  generateExperimentPlan,
  getCachedHostedAIConfig,
  ProjectPlanContext,
  resolveEffectiveAIMode,
  VisionImageInput,
} from '../services/aiClient';
import {
  deletePhotoFilesIfUnreferenced,
  processAndPersistPhoto,
} from '../services/imageManager';
import { pickWebImages } from '../services/webCameraPicker';
import { createId } from '../storage/storage';
import { colors, radii, spacing } from '../theme/colors';
import { AISettings, Experiment, LabProject, PersonalSop } from '../types/lab';
import { confirmAction, showNotice } from '../utils/confirm';
import { formatDateTime } from '../utils/format';

const MAX_SOP_PHOTOS = 10;

interface HomeScreenProps {
  settings: AISettings;
  projects: LabProject[];
  sops: PersonalSop[];
  selectedProjectId: string | null;
  allExperiments: Experiment[];
  inProgressExperiments: Experiment[];
  archivedCount: number;
  onSelectProject: (projectId: string | null) => void;
  onCreateProject: (name: string, description: string) => LabProject;
  onExperimentCreated: (experiment: Experiment) => void;
  onStartFromSop: (sop: PersonalSop, projectId?: string) => void;
  onOpenSopLibrary: () => void;
  onResumeExperiment: (experimentId: string) => void;
  onCancelExperiment: (experimentId: string) => void;
  onOpenSettings: () => void;
}

const QUICK_EXAMPLES = [
  '跑 SDS-PAGE 蛋白胶',
  'PCR 扩增与琼脂糖电泳',
  '细胞传代培养',
  '质粒提取 (Miniprep)',
];

export function HomeScreen({
  settings,
  projects,
  sops,
  selectedProjectId,
  allExperiments,
  inProgressExperiments,
  archivedCount,
  onSelectProject,
  onCreateProject,
  onExperimentCreated,
  onStartFromSop,
  onOpenSopLibrary,
  onResumeExperiment,
  onCancelExperiment,
  onOpenSettings,
}: HomeScreenProps) {
  const [rawTitle, setRawTitle] = useState('');
  const [verbalContext, setVerbalContext] = useState('');
  const [sopImageUris, setSopImageUris] = useState<string[]>([]);
  const [scanningSop, setScanningSop] = useState(false);
  const [scanningCount, setScanningCount] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [projectModalOpen, setProjectModalOpen] = useState(false);
  const [sopEditorModalOpen, setSopEditorModalOpen] = useState(false);

  const effectiveAiMode = resolveEffectiveAIMode(settings);
  const isRealAIReady = canUseRealAI(settings);
  const hostedDisplayName = getCachedHostedAIConfig().displayName || '内置 AI';

  const projectMap = useMemo(() => {
    const map = new Map<string, LabProject>();
    projects.forEach((p) => map.set(p.id, p));
    return map;
  }, [projects]);

  const selectedProject = selectedProjectId
    ? projectMap.get(selectedProjectId) ?? null
    : null;

  const selectedProjectHistory = useMemo(() => {
    if (!selectedProjectId) return [];
    return allExperiments
      .filter((e) => e.projectId === selectedProjectId)
      .sort((a, b) =>
        (b.completedAt || b.updatedAt).localeCompare(a.completedAt || a.updatedAt)
      );
  }, [allExperiments, selectedProjectId]);

  const latestProjectExperiment = selectedProjectHistory[0] ?? null;

  const handleScanSopPhoto = async (source: 'camera' | 'library') => {
    try {
      const remaining = MAX_SOP_PHOTOS - sopImageUris.length;
      if (remaining <= 0) {
        showNotice(
          '已达图片数量上限',
          `单次最多支持附带 ${MAX_SOP_PHOTOS} 张 SOP 照片，可先移除部分图片再添加。`
        );
        return;
      }

      let validAssets: Array<{
        uri: string;
        base64?: string | null;
        mimeType?: string | null;
        width?: number;
        height?: number;
      }> = [];
      let truncated = false;

      if (Platform.OS === 'web') {
        const webAssets = await pickWebImages(source, {
          multiple: source === 'library',
          maxCount: remaining,
        });
        validAssets = webAssets.map((a) => ({
          uri: a.uri,
          mimeType: a.mimeType,
        }));
      } else {
        if (source === 'camera') {
          const perm = await ImagePicker.requestCameraPermissionsAsync();
          if (!perm.granted) {
            showNotice('需要相机权限', '请在系统设置中允许 LabNotes 访问相机以拍摄 SOP 或笔记。');
            return;
          }
        } else {
          const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
          if (!perm.granted) {
            showNotice('需要相册权限', '请在系统设置中允许 LabNotes 读取相册图片。');
            return;
          }
        }

        const result =
          source === 'camera'
            ? await ImagePicker.launchCameraAsync({
                mediaTypes: ['images'],
                quality: 1,
                base64: false,
                allowsEditing: false,
              })
            : await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ['images'],
                quality: 1,
                base64: false,
                allowsEditing: false,
                allowsMultipleSelection: true,
                orderedSelection: true,
                selectionLimit: remaining,
              });

        if (result.canceled || !result.assets || result.assets.length === 0) {
          return;
        }
        truncated = result.assets.length > remaining;
        validAssets = result.assets
          .slice(0, remaining)
          .filter((asset) => Boolean(asset.uri));
      }

      if (validAssets.length === 0) {
        return;
      }

      setScanningSop(true);
      setScanningCount(validAssets.length);

      const persistedUris: string[] = [];
      const visionInputs: VisionImageInput[] = [];
      for (const asset of validAssets) {
        const processed = await processAndPersistPhoto(asset.uri, {
          fallbackBase64: asset.base64,
          mimeType: asset.mimeType,
          width: asset.width,
          height: asset.height,
          needBase64: true,
        });
        persistedUris.push(processed.uri);
        if (processed.base64) {
          visionInputs.push({
            base64: processed.base64,
            mimeType: processed.mimeType,
          });
        }
      }

      setSopImageUris((prev) => [...prev, ...persistedUris]);

      const extracted = await extractSopContextFromImages(visionInputs, settings);

      if (extracted.fallbackReason) {
        showNotice('SOP 识图提示', extracted.fallbackReason);
        return;
      }

      if (extracted.extractedText) {
        const headerTag =
          validAssets.length > 1
            ? `【拍照识别 ${validAssets.length} 张 SOP/笔记】`
            : '【拍照识别 SOP/笔记】';
        setVerbalContext((prev) =>
          prev.trim()
            ? `${prev.trim()}\n\n${headerTag}\n${extracted.extractedText}`
            : extracted.extractedText
        );
      }
      if (!rawTitle.trim() && extracted.suggestedTitle) {
        setRawTitle(extracted.suggestedTitle);
      }
      if (truncated) {
        showNotice(
          '已按上限截取图片',
          `最多支持附带 ${MAX_SOP_PHOTOS} 张 SOP 照片，已自动识别前 ${remaining} 张。`
        );
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('SOP 拍照识别失败', msg);
    } finally {
      setScanningSop(false);
      setScanningCount(0);
    }
  };

  const handleStartExperiment = async () => {
    const trimmed = rawTitle.trim();
    if (!trimmed) {
      showNotice(
        '先写一个大概标题',
        '比如“跑蛋白胶”“做PCR”或“细胞传代”，也可以直接拍一张实验室 SOP / 笔记照片自动识别。'
      );
      return;
    }

    setGenerating(true);
    try {
      const projectContext: ProjectPlanContext | undefined = selectedProject
        ? {
            projectName: selectedProject.name,
            projectDescription: selectedProject.description,
            recentHistory: selectedProjectHistory.slice(0, 4).map((e) => ({
              date: (e.completedAt || e.updatedAt).slice(0, 10),
              title: e.title,
              status: e.status === 'archived' ? '已归档' : '进行中',
              summary: e.report?.resultsOverview || e.purpose,
              nextSteps: e.report?.nextSteps,
            })),
          }
        : undefined;

      const plan = await generateExperimentPlan(
        trimmed,
        verbalContext,
        settings,
        projectContext
      );
      const now = new Date().toISOString();
      const newExperiment: Experiment = {
        id: createId('exp'),
        projectId: selectedProject?.id,
        rawTitle: trimmed,
        title: plan.title,
        category: plan.category,
        purpose: plan.purpose,
        verbalContext: verbalContext.trim() || undefined,
        sopImageUri: sopImageUris[0],
        sopImageUris: sopImageUris.length > 0 ? sopImageUris : undefined,
        planSource: plan.source,
        status: 'in_progress',
        createdAt: now,
        updatedAt: now,
        steps: plan.steps,
      };

      setRawTitle('');
      setVerbalContext('');
      setSopImageUris([]);
      onExperimentCreated(newExperiment);

      if (plan.fallbackReason) {
        showNotice('已降级为本地演示模板', plan.fallbackReason);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('生成实验清单失败', msg);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
      >
        {/* Top Hero Header */}
        <View style={styles.topRow}>
          <View>
            <Text style={styles.brandTag}>LABNOTES · 生物实验助手</Text>
            <Text style={styles.heading}>今天做什么实验？</Text>
          </View>
          <Pressable style={styles.modePill} onPress={onOpenSettings}>
            <View
              style={[
                styles.statusDot,
                { backgroundColor: isRealAIReady ? colors.success : colors.amber },
              ]}
            />
            <Text style={styles.modePillText}>
              {effectiveAiMode === 'hosted' && isRealAIReady
                ? hostedDisplayName.slice(0, 14)
                : isRealAIReady
                ? settings.model.slice(0, 14)
                : '演示模式'}
            </Text>
          </Pressable>
        </View>

        <Text style={styles.subtitle}>
          选好所属大项目、写个大概标题或拍一张实验室 SOP / 笔记，AI 会顺着项目进度帮你生成今天的操作步骤与必拍打卡点。
        </Text>

        {/* P1-3 Quick Launch from Personal SOP Skills */}
        {sops.length > 0 && (
          <View style={styles.sopStripBox}>
            <View style={styles.fieldHeaderRow}>
              <Text style={styles.fieldLabel}>一键复用我的 SOP 技能</Text>
              <Pressable onPress={onOpenSopLibrary}>
                <Text style={styles.sopManageLink}>全部 ({sops.length}) →</Text>
              </Pressable>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.sopStripRow}
            >
              {sops.slice(0, 6).map((sop) => (
                <Pressable
                  key={sop.id}
                  style={({ pressed }) => [
                    styles.sopQuickCard,
                    pressed && styles.pressed,
                  ]}
                  onPress={() =>
                    onStartFromSop(sop, selectedProjectId ?? undefined)
                  }
                >
                  <View style={styles.sopQuickTop}>
                    <Text style={styles.sopQuickVer}>v{sop.version}</Text>
                    <Text style={styles.sopQuickSteps}>{sop.steps.length}步</Text>
                  </View>
                  <Text style={styles.sopQuickName} numberOfLines={1}>
                    {sop.name}
                  </Text>
                  <Text style={styles.sopQuickCta}>照此开做 →</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Creation Card */}
        <View style={styles.card}>
          {/* Project Selector */}
          <View style={styles.fieldHeaderRow}>
            <Text style={styles.fieldLabel}>所属大项目（选填，用于串联多日进度）</Text>
            <Pressable
              style={styles.newProjectBtn}
              onPress={() => setProjectModalOpen(true)}
            >
              <Ionicons name="add" size={14} color={colors.primary} />
              <Text style={styles.newProjectBtnText}>新建项目</Text>
            </Pressable>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.projectChipRow}
          >
            <Pressable
              style={[
                styles.projectChip,
                selectedProjectId === null && styles.projectChipActive,
              ]}
              onPress={() => onSelectProject(null)}
            >
              <Text
                style={[
                  styles.projectChipText,
                  selectedProjectId === null && styles.projectChipTextActive,
                ]}
              >
                不归属项目
              </Text>
            </Pressable>

            {projects.map((proj) => {
              const active = selectedProjectId === proj.id;
              return (
                <Pressable
                  key={proj.id}
                  style={[styles.projectChip, active && styles.projectChipActive]}
                  onPress={() => onSelectProject(proj.id)}
                >
                  <Ionicons
                    name="folder-outline"
                    size={13}
                    color={active ? colors.primaryDark : colors.inkSecondary}
                  />
                  <Text
                    style={[
                      styles.projectChipText,
                      active && styles.projectChipTextActive,
                    ]}
                  >
                    {proj.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Continuity Banner when a Project with history is selected */}
          {selectedProject && (
            <View style={styles.continuityCard}>
              <View style={styles.continuityTop}>
                <Ionicons name="git-branch-outline" size={15} color={colors.primaryDark} />
                <Text style={styles.continuityTitle}>
                  项目「{selectedProject.name}」· 已记录 {selectedProjectHistory.length} 次实验
                </Text>
              </View>
              {latestProjectExperiment ? (
                <View style={styles.continuityBody}>
                  <Text style={styles.continuityLine}>
                    上次做到：{latestProjectExperiment.title}（
                    {(
                      latestProjectExperiment.completedAt ||
                      latestProjectExperiment.updatedAt
                    ).slice(0, 10)}
                    ）
                  </Text>
                  {latestProjectExperiment.report?.nextSteps ? (
                    <Text style={styles.continuityNext} numberOfLines={3}>
                      衔接提醒：{latestProjectExperiment.report.nextSteps}
                    </Text>
                  ) : null}
                </View>
              ) : (
                <Text style={styles.continuityLine}>
                  这是该项目下的第一次实验，归档后会自动形成连续研发时间线。
                </Text>
              )}
            </View>
          )}

          {/* Step 1: Fuzzy Title */}
          <Text style={[styles.fieldLabel, { marginTop: spacing.xs }]}>
            1. 今天实验的大概名称
          </Text>
          <TextInput
            style={styles.titleInput}
            placeholder="例如：今天跑 SDS-PAGE 蛋白胶 / MMP9 镍柱纯化..."
            placeholderTextColor={colors.inkMuted}
            value={rawTitle}
            onChangeText={setRawTitle}
            returnKeyType="next"
          />

          <View style={styles.chipWrap}>
            {QUICK_EXAMPLES.map((example) => (
              <Pressable
                key={example}
                style={({ pressed }) => [
                  styles.chip,
                  rawTitle === example && styles.chipActive,
                  pressed && styles.pressed,
                ]}
                onPress={() => setRawTitle(example)}
              >
                <Text
                  style={[
                    styles.chipText,
                    rawTitle === example && styles.chipTextActive,
                  ]}
                >
                  {example}
                </Text>
              </Pressable>
            ))}
          </View>

          {/* Step 2: Senior Verbal Context + Photo OCR */}
          <View style={[styles.fieldHeaderRow, { marginTop: spacing.sm }]}>
            <Text style={styles.fieldLabel}>
              2. 实验室交代的零碎信息 / 参考 SOP（选填）
            </Text>
          </View>

          <View style={styles.sopScanRow}>
            <Pressable
              style={({ pressed }) => [
                styles.sopScanBtn,
                scanningSop && styles.primaryBtnDisabled,
                pressed && styles.pressed,
              ]}
              onPress={() => handleScanSopPhoto('camera')}
              disabled={scanningSop}
            >
              <Ionicons name="camera-outline" size={16} color={colors.primaryDark} />
              <Text style={styles.sopScanBtnText}>
                {sopImageUris.length > 0 ? '继续拍下一页' : '拍照识别 SOP/笔记'}
              </Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [
                styles.sopScanBtn,
                scanningSop && styles.primaryBtnDisabled,
                pressed && styles.pressed,
              ]}
              onPress={() => handleScanSopPhoto('library')}
              disabled={scanningSop}
            >
              <Ionicons name="images-outline" size={16} color={colors.primaryDark} />
              <Text style={styles.sopScanBtnText}>
                {sopImageUris.length > 0 ? '相册继续加图' : '相册多选识图'}
              </Text>
            </Pressable>
          </View>

          {scanningSop && (
            <View style={styles.scanningBanner}>
              <ActivityIndicator size="small" color={colors.primary} />
              <Text style={styles.scanningText}>
                {scanningCount > 1
                  ? `AI 正在合并识别 ${scanningCount} 张 SOP/笔记照片，提取步骤与参数...`
                  : 'AI 正在识图提取 SOP 步骤、参数与注意事项...'}
              </Text>
            </View>
          )}

          {sopImageUris.length > 0 && !scanningSop && (
            <View style={styles.sopPreviewBox}>
              <View style={styles.sopPreviewHeader}>
                <Text style={styles.sopPreviewLabel}>
                  已附带 {sopImageUris.length}/{MAX_SOP_PHOTOS} 张 SOP 参考图，下方文字可核对修改
                </Text>
                <Pressable
                  onPress={() => {
                    const removed = sopImageUris;
                    setSopImageUris([]);
                    void deletePhotoFilesIfUnreferenced(removed, allExperiments);
                  }}
                  hitSlop={8}
                >
                  <Text style={styles.contextClearText}>清空图片</Text>
                </Pressable>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.sopPreviewStrip}
              >
                {sopImageUris.map((uri, idx) => (
                  <View key={`${uri}_${idx}`} style={styles.sopPreviewItem}>
                    <LabImage source={{ uri }} style={styles.sopPreviewThumb} />
                    <View style={styles.sopPageBadge}>
                      <Text style={styles.sopPageBadgeText}>P{idx + 1}</Text>
                    </View>
                    <Pressable
                      style={styles.sopRemoveBtn}
                      onPress={() => {
                        setSopImageUris((prev) =>
                          prev.filter((_, i) => i !== idx)
                        );
                        void deletePhotoFilesIfUnreferenced([uri], allExperiments);
                      }}
                      hitSlop={6}
                    >
                      <Ionicons name="close-circle" size={17} color="#FFFFFF" />
                    </Pressable>
                  </View>
                ))}
              </ScrollView>
            </View>
          )}

          {verbalContext.trim().length > 0 && (
            <View style={styles.contextToolsRow}>
              <Text style={styles.contextCountText}>
                已录入 {verbalContext.length} 字
              </Text>
              <View style={styles.contextToolBtns}>
                <Pressable
                  style={styles.contextToolBtn}
                  onPress={() => setSopEditorModalOpen(true)}
                >
                  <Ionicons name="expand-outline" size={13} color={colors.primaryDark} />
                  <Text style={styles.contextToolBtnText}>全屏查看/编辑</Text>
                </Pressable>
                <Pressable
                  style={[styles.contextToolBtn, styles.contextClearBtn]}
                  onPress={() => {
                    setVerbalContext('');
                    setSopImageUris([]);
                  }}
                >
                  <Text style={styles.contextClearText}>清空</Text>
                </Pressable>
              </View>
            </View>
          )}

          <ScrollView
            style={styles.contextScrollBox}
            nestedScrollEnabled
            keyboardShouldPersistTaps="handled"
          >
            <TextInput
              style={styles.contextInput}
              placeholder="可直接输入，或点上方按钮拍下手写纸条/白板/打印 SOP，自动识别填入这里..."
              placeholderTextColor={colors.inkMuted}
              value={verbalContext}
              onChangeText={setVerbalContext}
              multiline
              scrollEnabled={false}
            />
          </ScrollView>

          <Pressable
            style={({ pressed }) => [
              styles.primaryBtn,
              (generating || scanningSop) && styles.primaryBtnDisabled,
              pressed && !generating && styles.pressed,
            ]}
            onPress={handleStartExperiment}
            disabled={generating || scanningSop}
          >
            {generating ? (
              <>
                <ActivityIndicator color="#FFFFFF" size="small" />
                <Text style={styles.primaryBtnText}>AI 正在拆解步骤与拍照点...</Text>
              </>
            ) : (
              <>
                <Ionicons name="sparkles" size={18} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>生成步骤与必拍打卡清单</Text>
              </>
            )}
          </Pressable>
        </View>

        {/* Resume In-Progress Experiments */}
        {inProgressExperiments.length > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>进行中的实验</Text>
              <Text style={styles.sectionBadge}>{inProgressExperiments.length} 个未归档</Text>
            </View>
            {inProgressExperiments.map((exp) => {
              const doneSteps = exp.steps.filter((s) => s.completed).length;
              const requiredPhotos = exp.steps.filter((s) => s.photoRequired).length;
              const takenRequiredPhotos = exp.steps.filter(
                (s) => s.photoRequired && s.photos.length > 0
              ).length;
              const proj = exp.projectId ? projectMap.get(exp.projectId) : undefined;

              return (
                <Pressable
                  key={exp.id}
                  style={({ pressed }) => [styles.activeCard, pressed && styles.pressed]}
                  onPress={() => onResumeExperiment(exp.id)}
                >
                  <View style={styles.activeCardTop}>
                    <View style={styles.tagRow}>
                      {proj ? (
                        <View style={styles.projectMiniTag}>
                          <Ionicons name="folder" size={11} color="#3730A3" />
                          <Text style={styles.projectMiniTagText}>{proj.name}</Text>
                        </View>
                      ) : null}
                      <View style={styles.categoryTag}>
                        <Text style={styles.categoryTagText}>{exp.category}</Text>
                      </View>
                    </View>
                    <View style={styles.activeRightMeta}>
                      <Text style={styles.timeText}>{formatDateTime(exp.updatedAt)}</Text>
                      <Pressable
                        style={styles.cancelMiniBtn}
                        hitSlop={8}
                        onPress={async (e) => {
                          e.stopPropagation?.();
                          const ok = await confirmAction(
                            '取消本次实验',
                            `确定放弃并取消进行中的「${exp.title}」吗？\n\n取消后将直接删除，不会归档。`,
                            '确认取消',
                            '保留'
                          );
                          if (ok) onCancelExperiment(exp.id);
                        }}
                      >
                        <Text style={styles.cancelMiniText}>取消</Text>
                      </Pressable>
                    </View>
                  </View>
                  <Text style={styles.activeTitle}>{exp.title}</Text>
                  <View style={styles.progressRow}>
                    <View style={styles.progressItem}>
                      <Ionicons
                        name="checkbox-outline"
                        size={14}
                        color={colors.primary}
                      />
                      <Text style={styles.progressText}>
                        步骤 {doneSteps}/{exp.steps.length}
                      </Text>
                    </View>
                    <View style={styles.progressItem}>
                      <Ionicons name="camera-outline" size={14} color={colors.amber} />
                      <Text style={styles.progressText}>
                        必拍 {takenRequiredPhotos}/{requiredPhotos}
                      </Text>
                    </View>
                    <View style={styles.continuePill}>
                      <Text style={styles.continueText}>继续实验</Text>
                      <Ionicons name="arrow-forward" size={13} color={colors.primary} />
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}

        {/* Helpful Lab Onboarding Tip */}
        <View style={styles.tipBox}>
          <Ionicons name="flask-outline" size={18} color={colors.primaryDark} />
          <View style={styles.tipBody}>
            <Text style={styles.tipTitle}>
              已建 {projects.length} 个项目 · 累计归档 {archivedCount} 份实验报告
            </Text>
            <Text style={styles.tipDesc}>
              {effectiveAiMode === 'hosted' && isRealAIReady
                ? `当前已连接「${hostedDisplayName}」，开箱即用，支持步骤拆解、SOP/胶图识图与报告归档。`
                : isRealAIReady
                ? `当前已连接 ${settings.model}，支持文字规划与 SOP/胶图视觉理解。`
                : '当前处于本地演示模式。可在「AI 设置」切换内置 AI 或填入你自己的 API Key。'}
            </Text>
          </View>
        </View>
      </ScrollView>

      <ProjectModal
        visible={projectModalOpen}
        onClose={() => setProjectModalOpen(false)}
        onSubmit={(name, description) => {
          const created = onCreateProject(name, description);
          onSelectProject(created.id);
        }}
      />

      <Modal
        visible={sopEditorModalOpen}
        animationType="slide"
        onRequestClose={() => setSopEditorModalOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.fullEditorWrap}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={styles.fullEditorHeader}>
            <Text style={styles.fullEditorTitle}>
              SOP / 口头交代详情（{verbalContext.length} 字）
            </Text>
            <Pressable
              style={styles.fullEditorDoneBtn}
              onPress={() => setSopEditorModalOpen(false)}
            >
              <Text style={styles.fullEditorDoneText}>完成</Text>
            </Pressable>
          </View>
          <TextInput
            style={styles.fullEditorInput}
            value={verbalContext}
            onChangeText={setVerbalContext}
            multiline
            scrollEnabled
            placeholder="核对或补充 SOP 细节..."
            placeholderTextColor={colors.inkMuted}
          />
        </KeyboardAvoidingView>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl + 24,
    gap: spacing.lg,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  brandTag: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.1,
    color: colors.primary,
    marginBottom: 4,
  },
  heading: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.ink,
  },
  modePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
    marginTop: 4,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  modePillText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 21,
    color: colors.inkSecondary,
    marginTop: -spacing.sm,
  },
  sopStripBox: {
    gap: 8,
  },
  sopManageLink: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  sopStripRow: {
    gap: 8,
  },
  sopQuickCard: {
    width: 158,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: spacing.sm + 2,
    borderWidth: 1,
    borderColor: '#C5E6E0',
    gap: 5,
  },
  sopQuickTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sopQuickVer: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FFFFFF',
    backgroundColor: colors.primary,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radii.sm,
  },
  sopQuickSteps: {
    fontSize: 11,
    color: colors.inkMuted,
  },
  sopQuickName: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  sopQuickCta: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  fieldHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  newProjectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  newProjectBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  projectChipRow: {
    gap: 8,
    paddingVertical: 2,
  },
  projectChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  projectChipActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  projectChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  projectChipTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  continuityCard: {
    backgroundColor: '#F2F6FF',
    borderRadius: radii.md,
    padding: spacing.sm + 2,
    borderWidth: 1,
    borderColor: '#D6E0FA',
    gap: 4,
  },
  continuityTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  continuityTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2B3A8A',
  },
  continuityBody: {
    gap: 2,
  },
  continuityLine: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.inkSecondary,
  },
  continuityNext: {
    fontSize: 12,
    lineHeight: 17,
    color: '#2B3A8A',
    fontWeight: '600',
  },
  titleInput: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 13,
    fontSize: 16,
    color: colors.ink,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 2,
  },
  chip: {
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  chipActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  chipTextActive: {
    color: colors.primaryDark,
  },
  sopScanRow: {
    flexDirection: 'row',
    gap: 8,
  },
  sopScanBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: '#C5E6E0',
    borderRadius: radii.md,
    paddingVertical: 10,
  },
  sopScanBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  scanningBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primarySoft,
    borderRadius: radii.sm,
    padding: spacing.sm + 2,
  },
  scanningText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  sopPreviewBox: {
    backgroundColor: colors.bg,
    borderRadius: radii.sm,
    padding: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  sopPreviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sopPreviewStrip: {
    gap: 8,
    paddingRight: 4,
  },
  sopPreviewItem: {
    position: 'relative',
    width: 58,
    height: 58,
    borderRadius: 7,
    overflow: 'hidden',
    backgroundColor: '#0F1A1D',
  },
  sopPreviewThumb: {
    width: '100%',
    height: '100%',
  },
  sopPageBadge: {
    position: 'absolute',
    left: 3,
    bottom: 3,
    backgroundColor: 'rgba(15, 26, 29, 0.78)',
    borderRadius: 4,
    paddingHorizontal: 4,
    paddingVertical: 1,
  },
  sopPageBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  sopRemoveBtn: {
    position: 'absolute',
    top: 2,
    right: 2,
    backgroundColor: 'rgba(15, 26, 29, 0.55)',
    borderRadius: 10,
  },
  sopPreviewLabel: {
    flex: 1,
    fontSize: 12,
    color: colors.inkSecondary,
  },
  contextToolsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  contextCountText: {
    fontSize: 12,
    color: colors.inkMuted,
  },
  contextToolBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  contextToolBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  contextToolBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  contextClearBtn: {
    backgroundColor: colors.dangerSoft,
  },
  contextClearText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.danger,
  },
  contextScrollBox: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    minHeight: 86,
    maxHeight: 160,
  },
  contextInput: {
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    minHeight: 84,
    fontSize: 14,
    lineHeight: 20,
    color: colors.ink,
    textAlignVertical: 'top',
  },
  fullEditorWrap: {
    flex: 1,
    backgroundColor: colors.bg,
    paddingTop: Platform.OS === 'ios' ? 54 : 24,
  },
  fullEditorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  fullEditorTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
  },
  fullEditorDoneBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radii.md,
  },
  fullEditorDoneText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  fullEditorInput: {
    flex: 1,
    padding: spacing.lg,
    fontSize: 15,
    lineHeight: 23,
    color: colors.ink,
    textAlignVertical: 'top',
  },
  primaryBtn: {
    marginTop: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnDisabled: {
    opacity: 0.72,
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  section: {
    gap: spacing.sm,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
  },
  sectionBadge: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.amber,
  },
  activeCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  activeCardTop: {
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
  projectMiniTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radii.sm,
  },
  projectMiniTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#3730A3',
  },
  categoryTag: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.sm,
  },
  categoryTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  timeText: {
    fontSize: 12,
    color: colors.inkMuted,
  },
  activeRightMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cancelMiniBtn: {
    backgroundColor: colors.dangerSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.sm,
  },
  cancelMiniText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.danger,
  },
  activeTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: 2,
  },
  progressItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  progressText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  continuePill: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  continueText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
  },
  tipBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: colors.primarySoft,
    borderRadius: radii.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#C5E6E0',
  },
  tipBody: {
    flex: 1,
    gap: 3,
  },
  tipTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  tipDesc: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.inkSecondary,
  },
  pressed: {
    opacity: 0.82,
  },
});
