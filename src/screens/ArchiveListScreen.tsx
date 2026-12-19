import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { LabImage } from '../components/LabImage';
import { ProjectModal } from '../components/ProjectModal';
import { colors, radii, spacing } from '../theme/colors';
import { Experiment, LabProject } from '../types/lab';
import { confirmAction } from '../utils/confirm';
import { formatDateTime } from '../utils/format';

interface ArchiveListScreenProps {
  projects: LabProject[];
  allExperiments: Experiment[];
  archivedExperiments: Experiment[];
  activeProjectId: string | null;
  onChangeActiveProjectId: (projectId: string | null) => void;
  onCreateProject: (name: string, description: string) => LabProject;
  onUpdateProject: (project: LabProject) => void;
  onDeleteProject: (projectId: string) => void;
  onStartExperimentInProject: (projectId: string) => void;
  onResumeExperiment: (experimentId: string) => void;
  onOpenReport: (experimentId: string) => void;
  onDeleteExperiment: (experimentId: string) => void;
  onGoHome: () => void;
}

type ArchiveViewMode = 'projects' | 'all';

export function ArchiveListScreen({
  projects,
  allExperiments,
  archivedExperiments,
  activeProjectId,
  onChangeActiveProjectId,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onStartExperimentInProject,
  onResumeExperiment,
  onOpenReport,
  onDeleteExperiment,
  onGoHome,
}: ArchiveListScreenProps) {
  const [viewMode, setViewMode] = useState<ArchiveViewMode>('projects');
  const setActiveProjectId = onChangeActiveProjectId;
  const [query, setQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<LabProject | null>(null);

  const projectMap = useMemo(() => {
    const map = new Map<string, LabProject>();
    projects.forEach((p) => map.set(p.id, p));
    return map;
  }, [projects]);

  const experimentsByProject = useMemo(() => {
    const map = new Map<string, Experiment[]>();
    allExperiments.forEach((exp) => {
      const key = exp.projectId || '__unassigned__';
      const arr = map.get(key) ?? [];
      arr.push(exp);
      map.set(key, arr);
    });
    map.forEach((list, key) => {
      list.sort((a, b) =>
        (b.completedAt || b.updatedAt).localeCompare(a.completedAt || a.updatedAt)
      );
      map.set(key, list);
    });
    return map;
  }, [allExperiments]);

  const filteredArchived = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return archivedExperiments;
    return archivedExperiments.filter((exp) => {
      const projName = exp.projectId ? projectMap.get(exp.projectId)?.name ?? '' : '';
      const hay = [
        exp.title,
        exp.rawTitle,
        exp.category,
        exp.purpose,
        projName,
        exp.report?.resultsOverview ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [archivedExperiments, query, projectMap]);

  const activeProject = activeProjectId
    ? projectMap.get(activeProjectId) ?? null
    : null;

  const activeProjectExperiments = useMemo(() => {
    if (!activeProjectId) return [];
    return experimentsByProject.get(activeProjectId) ?? [];
  }, [activeProjectId, experimentsByProject]);

  const unassignedExperiments = useMemo(
    () => experimentsByProject.get('__unassigned__') ?? [],
    [experimentsByProject]
  );

  const handleDeleteExperimentConfirm = async (exp: Experiment) => {
    const ok = await confirmAction(
      '删除实验记录',
      `确定删除「${exp.title}」吗？此操作无法撤销。`,
      '确认删除',
      '取消'
    );
    if (ok) {
      onDeleteExperiment(exp.id);
    }
  };

  const handleDeleteProjectConfirm = async (project: LabProject) => {
    const count = (experimentsByProject.get(project.id) ?? []).length;
    const ok = await confirmAction(
      '删除项目分组',
      `确定删除项目「${project.name}」吗？\n\n${
        count > 0
          ? `该项目下的 ${count} 条实验记录不会被删除，只会变为“未归属项目”。`
          : '该项目下目前没有实验记录。'
      }`,
      '确认删除',
      '取消'
    );
    if (ok) {
      if (activeProjectId === project.id) setActiveProjectId(null);
      onDeleteProject(project.id);
    }
  };

  // ============================================================================
  // Project Timeline Detail View (e.g., "MMP9 表达纯化" multi-day thread)
  // ============================================================================
  if (activeProject) {
    const latestWithNext = activeProjectExperiments.find(
      (e) => e.report?.nextSteps
    );

    return (
      <View style={styles.container}>
        <View style={styles.detailHeader}>
          <Pressable
            style={styles.backBtn}
            onPress={() => setActiveProjectId(null)}
            hitSlop={10}
          >
            <Ionicons name="chevron-back" size={22} color={colors.ink} />
          </Pressable>
          <View style={styles.detailHeaderCenter}>
            <Text style={styles.detailTitle} numberOfLines={1}>
              {activeProject.name}
            </Text>
            <Text style={styles.detailSub}>
              共关联 {activeProjectExperiments.length} 次实验记录
            </Text>
          </View>
          <Pressable
            style={styles.iconHeaderBtn}
            onPress={() => {
              setEditingProject(activeProject);
              setModalOpen(true);
            }}
            hitSlop={8}
          >
            <Ionicons name="create-outline" size={18} color={colors.primaryDark} />
          </Pressable>
          <Pressable
            style={[styles.iconHeaderBtn, styles.dangerIconBtn]}
            onPress={() => handleDeleteProjectConfirm(activeProject)}
            hitSlop={8}
          >
            <Ionicons name="trash-outline" size={17} color={colors.danger} />
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.listContent}>
          {/* Project Summary & Next-step Handoff Card */}
          <View style={styles.projectHeroCard}>
            {activeProject.description ? (
              <Text style={styles.projectDesc}>{activeProject.description}</Text>
            ) : null}

            {latestWithNext?.report?.nextSteps ? (
              <View style={styles.nextStepBox}>
                <View style={styles.nextStepHeader}>
                  <Ionicons name="compass-outline" size={15} color="#2B3A8A" />
                  <Text style={styles.nextStepTitle}>
                    最新进度衔接（来自 {(latestWithNext.completedAt || latestWithNext.updatedAt).slice(0, 10)}）
                  </Text>
                </View>
                <Text style={styles.nextStepText}>
                  {latestWithNext.report.nextSteps}
                </Text>
              </View>
            ) : (
              <Text style={styles.projectMetaMuted}>
                每次结束归档后，这里会自动展示「接下来要做什么」的进度衔接提醒。
              </Text>
            )}

            <Pressable
              style={({ pressed }) => [
                styles.startInProjBtn,
                pressed && styles.pressed,
              ]}
              onPress={() => onStartExperimentInProject(activeProject.id)}
            >
              <Ionicons name="add-circle-outline" size={18} color="#FFFFFF" />
              <Text style={styles.startInProjBtnText}>
                在此项目下开始今天的实验
              </Text>
            </Pressable>
          </View>

          {/* Chronological Timeline */}
          <Text style={styles.timelineHeading}>项目实验时间线（最新在前）</Text>

          {activeProjectExperiments.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>该项目还没有关联任何实验</Text>
              <Text style={styles.emptyDesc}>
                点上方按钮发起该项目的第一次实验，之后每天的记录都会自动串在这条时间线上。
              </Text>
            </View>
          ) : (
            activeProjectExperiments.map((exp, idx) => {
              const runIndex = activeProjectExperiments.length - idx;
              const isRunning = exp.status === 'in_progress';
              const allPhotos = exp.steps.flatMap((s) => s.photos);
              const doneSteps = exp.steps.filter((s) => s.completed).length;

              return (
                <Pressable
                  key={exp.id}
                  style={({ pressed }) => [
                    styles.timelineCard,
                    isRunning && styles.timelineCardRunning,
                    pressed && styles.pressed,
                  ]}
                  onPress={() =>
                    isRunning
                      ? onResumeExperiment(exp.id)
                      : onOpenReport(exp.id)
                  }
                >
                  <View style={styles.timelineTopRow}>
                    <View style={styles.badgeGroup}>
                      <View
                        style={[
                          styles.runBadge,
                          isRunning && styles.runBadgeActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.runBadgeText,
                            isRunning && { color: colors.amber },
                          ]}
                        >
                          第 {runIndex} 次 · {isRunning ? '进行中' : '已归档'}
                        </Text>
                      </View>
                      <Text style={styles.dateText}>
                        {formatDateTime(exp.completedAt || exp.updatedAt)}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => handleDeleteExperimentConfirm(exp)}
                      hitSlop={10}
                    >
                      <Ionicons
                        name="trash-outline"
                        size={15}
                        color={colors.inkMuted}
                      />
                    </Pressable>
                  </View>

                  <Text style={styles.cardTitle}>{exp.title}</Text>
                  <Text style={styles.cardSummary} numberOfLines={2}>
                    {exp.report?.resultsOverview || exp.purpose}
                  </Text>

                  {exp.report?.nextSteps ? (
                    <View style={styles.miniNextRow}>
                      <Ionicons
                        name="arrow-forward-circle-outline"
                        size={14}
                        color={colors.primary}
                      />
                      <Text style={styles.miniNextText} numberOfLines={2}>
                        后续：{exp.report.nextSteps}
                      </Text>
                    </View>
                  ) : null}

                  <View style={styles.cardFooter}>
                    <View style={styles.statChip}>
                      <Ionicons
                        name="checkmark-done-outline"
                        size={14}
                        color={colors.success}
                      />
                      <Text style={styles.statText}>
                        {doneSteps}/{exp.steps.length} 步
                      </Text>
                    </View>
                    <View style={styles.statChip}>
                      <Ionicons
                        name="images-outline"
                        size={14}
                        color={colors.primary}
                      />
                      <Text style={styles.statText}>{allPhotos.length} 图</Text>
                    </View>
                    <View style={styles.readMore}>
                      <Text style={styles.readMoreText}>
                        {isRunning ? '继续实验' : '查看报告 / 导出PDF'}
                      </Text>
                      <Ionicons
                        name="chevron-forward"
                        size={14}
                        color={colors.primary}
                      />
                    </View>
                  </View>
                </Pressable>
              );
            })
          )}
        </ScrollView>

        <ProjectModal
          visible={modalOpen}
          editingProject={editingProject}
          onClose={() => {
            setModalOpen(false);
            setEditingProject(null);
          }}
          onSubmit={(name, description) => {
            if (editingProject) {
              onUpdateProject({
                ...editingProject,
                name,
                description: description || undefined,
                updatedAt: new Date().toISOString(),
              });
            }
          }}
        />
      </View>
    );
  }

  // ============================================================================
  // Main Archive Tab (Segmented: By Project vs All Archived)
  // ============================================================================
  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          <View>
            <Text style={styles.kicker}>PROJECTS & ARCHIVE · 项目与档案</Text>
            <Text style={styles.heading}>实验项目与归档</Text>
          </View>
          <Pressable
            style={styles.newProjHeaderBtn}
            onPress={() => {
              setEditingProject(null);
              setModalOpen(true);
            }}
          >
            <Ionicons name="folder-open-outline" size={15} color="#FFFFFF" />
            <Text style={styles.newProjHeaderText}>新建项目</Text>
          </Pressable>
        </View>

        {/* Segmented Switch */}
        <View style={styles.segmentWrap}>
          <Pressable
            style={[
              styles.segmentBtn,
              viewMode === 'projects' && styles.segmentBtnActive,
            ]}
            onPress={() => setViewMode('projects')}
          >
            <Text
              style={[
                styles.segmentText,
                viewMode === 'projects' && styles.segmentTextActive,
              ]}
            >
              按项目查看 ({projects.length})
            </Text>
          </Pressable>
          <Pressable
            style={[
              styles.segmentBtn,
              viewMode === 'all' && styles.segmentBtnActive,
            ]}
            onPress={() => setViewMode('all')}
          >
            <Text
              style={[
                styles.segmentText,
                viewMode === 'all' && styles.segmentTextActive,
              ]}
            >
              全部归档 ({archivedExperiments.length})
            </Text>
          </Pressable>
        </View>

        {viewMode === 'all' && archivedExperiments.length > 0 && (
          <View style={styles.searchBar}>
            <Ionicons name="search-outline" size={18} color={colors.inkMuted} />
            <TextInput
              style={styles.searchInput}
              placeholder="搜索项目名、实验名称或关键词..."
              placeholderTextColor={colors.inkMuted}
              value={query}
              onChangeText={setQuery}
            />
            {query.length > 0 && (
              <Pressable onPress={() => setQuery('')} hitSlop={8}>
                <Ionicons name="close-circle" size={18} color={colors.inkMuted} />
              </Pressable>
            )}
          </View>
        )}
      </View>

      <ScrollView contentContainerStyle={styles.listContent}>
        {viewMode === 'projects' ? (
          <>
            {projects.length === 0 ? (
              <View style={styles.emptyCard}>
                <View style={styles.emptyIconWrap}>
                  <Ionicons name="folder-outline" size={30} color={colors.primary} />
                </View>
                <Text style={styles.emptyTitle}>还没有创建实验项目</Text>
                <Text style={styles.emptyDesc}>
                  把连续几天的课题建成一个项目（如「MMP9 表达纯化」），每天做的质粒转化、诱导表达、镍柱纯化和跑胶记录就能自动关联在同一条时间线上。
                </Text>
                <Pressable
                  style={styles.goHomeBtn}
                  onPress={() => {
                    setEditingProject(null);
                    setModalOpen(true);
                  }}
                >
                  <Ionicons name="add" size={18} color="#FFFFFF" />
                  <Text style={styles.goHomeBtnText}>创建第一个项目</Text>
                </Pressable>
              </View>
            ) : (
              projects.map((proj) => {
                const list = experimentsByProject.get(proj.id) ?? [];
                const latest = list[0];
                const runningCount = list.filter(
                  (e) => e.status === 'in_progress'
                ).length;

                return (
                  <Pressable
                    key={proj.id}
                    style={({ pressed }) => [styles.projectCard, pressed && styles.pressed]}
                    onPress={() => setActiveProjectId(proj.id)}
                  >
                    <View style={styles.projectCardTop}>
                      <View style={styles.projectNameRow}>
                        <View style={styles.folderIconBox}>
                          <Ionicons name="folder" size={18} color="#3730A3" />
                        </View>
                        <View style={styles.projectNameCol}>
                          <Text style={styles.projectName}>{proj.name}</Text>
                          <Text style={styles.projectSubMeta}>
                            共 {list.length} 次实验
                            {runningCount > 0 ? ` · ${runningCount} 个进行中` : ''}
                          </Text>
                        </View>
                      </View>
                      <Ionicons
                        name="chevron-forward"
                        size={18}
                        color={colors.inkMuted}
                      />
                    </View>

                    {proj.description ? (
                      <Text style={styles.projectCardDesc} numberOfLines={2}>
                        {proj.description}
                      </Text>
                    ) : null}

                    {latest ? (
                      <View style={styles.latestBox}>
                        <Text style={styles.latestLabel}>
                          最近进展（{(latest.completedAt || latest.updatedAt).slice(0, 10)}）：
                          {latest.title}
                        </Text>
                        {latest.report?.nextSteps ? (
                          <Text style={styles.latestNext} numberOfLines={2}>
                            下一步：{latest.report.nextSteps}
                          </Text>
                        ) : null}
                      </View>
                    ) : (
                      <Text style={styles.projectMetaMuted}>
                        暂无实验记录，点进去发起第一次实验
                      </Text>
                    )}
                  </Pressable>
                );
              })
            )}

            {/* Show Unassigned Archived Experiments if any */}
            {unassignedExperiments.length > 0 && (
              <View style={styles.unassignedSection}>
                <Text style={styles.timelineHeading}>
                  未归属项目的实验（{unassignedExperiments.length}）
                </Text>
                {unassignedExperiments.map((exp) => {
                  const isRunning = exp.status === 'in_progress';
                  return (
                    <Pressable
                      key={exp.id}
                      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
                      onPress={() =>
                        isRunning
                          ? onResumeExperiment(exp.id)
                          : onOpenReport(exp.id)
                      }
                    >
                      <View style={styles.cardTopRow}>
                        <View style={styles.badgeGroup}>
                          <View style={styles.categoryBadge}>
                            <Text style={styles.categoryText}>{exp.category}</Text>
                          </View>
                          <Text style={styles.dateText}>
                            {formatDateTime(exp.completedAt || exp.updatedAt)}
                          </Text>
                        </View>
                        <View style={styles.unassignedRight}>
                          <Text
                            style={[
                              styles.statusSmall,
                              isRunning && { color: colors.amber },
                            ]}
                          >
                            {isRunning ? '进行中' : '已归档'}
                          </Text>
                          <Pressable
                            onPress={(e) => {
                              e.stopPropagation?.();
                              void handleDeleteExperimentConfirm(exp);
                            }}
                            hitSlop={10}
                          >
                            <Ionicons
                              name="trash-outline"
                              size={16}
                              color={colors.inkMuted}
                            />
                          </Pressable>
                        </View>
                      </View>
                      <Text style={styles.cardTitle}>{exp.title}</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </>
        ) : filteredArchived.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconWrap}>
              <Ionicons name="folder-open-outline" size={32} color={colors.primary} />
            </View>
            <Text style={styles.emptyTitle}>
              {archivedExperiments.length === 0
                ? '还没有归档的实验报告'
                : '没有找到匹配的实验记录'}
            </Text>
            <Text style={styles.emptyDesc}>
              {archivedExperiments.length === 0
                ? '去「实验台」完成记录并点击「归档」，AI 会整理成结构化报告并支持一键导出 PDF。'
                : '换个关键词试试，或清空搜索框查看全部归档。'}
            </Text>
            {archivedExperiments.length === 0 && (
              <Pressable style={styles.goHomeBtn} onPress={onGoHome}>
                <Ionicons name="add" size={18} color="#FFFFFF" />
                <Text style={styles.goHomeBtnText}>去发起第一次实验</Text>
              </Pressable>
            )}
          </View>
        ) : (
          filteredArchived.map((exp) => {
            const allPhotos = exp.steps.flatMap((s) => s.photos);
            const coverPhoto = allPhotos[0];
            const doneSteps = exp.steps.filter((s) => s.completed).length;
            const proj = exp.projectId ? projectMap.get(exp.projectId) : undefined;

            return (
              <Pressable
                key={exp.id}
                style={({ pressed }) => [styles.card, pressed && styles.pressed]}
                onPress={() => onOpenReport(exp.id)}
              >
                <View style={styles.cardTopRow}>
                  <View style={styles.badgeGroup}>
                    {proj ? (
                      <View style={styles.projTag}>
                        <Ionicons name="folder" size={11} color="#3730A3" />
                        <Text style={styles.projTagText}>{proj.name}</Text>
                      </View>
                    ) : null}
                    <View style={styles.categoryBadge}>
                      <Text style={styles.categoryText}>{exp.category}</Text>
                    </View>
                    <Text style={styles.dateText}>
                      {formatDateTime(exp.completedAt || exp.updatedAt)}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => handleDeleteExperimentConfirm(exp)}
                    hitSlop={10}
                  >
                    <Ionicons name="trash-outline" size={16} color={colors.inkMuted} />
                  </Pressable>
                </View>

                <View style={styles.cardMainRow}>
                  <View style={styles.cardTextCol}>
                    <Text style={styles.cardTitle}>{exp.title}</Text>
                    <Text style={styles.cardSummary} numberOfLines={2}>
                      {exp.report?.purpose || exp.purpose}
                    </Text>
                  </View>
                  {coverPhoto ? (
                    <LabImage
                      source={{ uri: coverPhoto.uri }}
                      style={styles.coverThumb}
                    />
                  ) : null}
                </View>

                <View style={styles.cardFooter}>
                  <View style={styles.statChip}>
                    <Ionicons
                      name="checkmark-done-outline"
                      size={14}
                      color={colors.success}
                    />
                    <Text style={styles.statText}>
                      完成 {doneSteps}/{exp.steps.length} 步
                    </Text>
                  </View>
                  <View style={styles.statChip}>
                    <Ionicons name="images-outline" size={14} color={colors.primary} />
                    <Text style={styles.statText}>{allPhotos.length} 张实验图</Text>
                  </View>
                  <View style={styles.readMore}>
                    <Text style={styles.readMoreText}>查看 / 导出PDF</Text>
                    <Ionicons name="chevron-forward" size={14} color={colors.primary} />
                  </View>
                </View>
              </Pressable>
            );
          })
        )}
      </ScrollView>

      <ProjectModal
        visible={modalOpen}
        editingProject={editingProject}
        onClose={() => {
          setModalOpen(false);
          setEditingProject(null);
        }}
        onSubmit={(name, description) => {
          if (editingProject) {
            onUpdateProject({
              ...editingProject,
              name,
              description: description || undefined,
              updatedAt: new Date().toISOString(),
            });
          } else {
            const created = onCreateProject(name, description);
            setActiveProjectId(created.id);
          }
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
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
    gap: 10,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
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
    marginTop: 2,
  },
  newProjHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radii.md,
  },
  newProjHeaderText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  segmentWrap: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceMuted,
    borderRadius: radii.md,
    padding: 3,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    borderRadius: radii.sm,
  },
  segmentBtnActive: {
    backgroundColor: colors.surface,
  },
  segmentText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  segmentTextActive: {
    color: colors.primaryDark,
    fontWeight: '700',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.ink,
  },
  detailHeader: {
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
  detailHeaderCenter: {
    flex: 1,
  },
  detailTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.ink,
  },
  detailSub: {
    fontSize: 11,
    color: colors.inkMuted,
  },
  iconHeaderBtn: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerIconBtn: {
    backgroundColor: colors.dangerSoft,
  },
  listContent: {
    padding: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl + 24,
    gap: spacing.md,
  },
  projectHeroCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: spacing.md + 2,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm + 2,
  },
  projectDesc: {
    fontSize: 13,
    lineHeight: 20,
    color: colors.inkSecondary,
  },
  nextStepBox: {
    backgroundColor: '#F2F6FF',
    borderRadius: radii.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#D6E0FA',
    gap: 4,
  },
  nextStepHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  nextStepTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2B3A8A',
  },
  nextStepText: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.ink,
  },
  startInProjBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: radii.md,
  },
  startInProjBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  timelineHeading: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.inkSecondary,
    marginTop: 2,
  },
  projectCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  projectCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  projectNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  folderIconBox: {
    width: 38,
    height: 38,
    borderRadius: radii.md,
    backgroundColor: '#EEF2FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  projectNameCol: {
    flex: 1,
    gap: 2,
  },
  projectName: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.ink,
  },
  projectSubMeta: {
    fontSize: 12,
    color: colors.inkMuted,
  },
  projectCardDesc: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkSecondary,
  },
  latestBox: {
    backgroundColor: colors.bg,
    borderRadius: radii.sm,
    padding: spacing.sm + 2,
    borderLeftWidth: 3,
    borderLeftColor: colors.primary,
    gap: 3,
  },
  latestLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
  },
  latestNext: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.primaryDark,
  },
  projectMetaMuted: {
    fontSize: 12,
    color: colors.inkMuted,
  },
  unassignedSection: {
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  unassignedRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  timelineCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  timelineCardRunning: {
    borderColor: colors.amberBorder,
    backgroundColor: '#FFFDF8',
  },
  timelineTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  runBadge: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.sm,
  },
  runBadgeActive: {
    backgroundColor: colors.amberSoft,
  },
  runBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  miniNextRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: colors.bg,
    borderRadius: radii.sm,
    padding: spacing.sm,
  },
  miniNextText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: colors.primaryDark,
    fontWeight: '600',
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
    textAlign: 'center',
  },
  goHomeBtn: {
    marginTop: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
    paddingVertical: 11,
    borderRadius: radii.md,
  },
  goHomeBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  badgeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  projTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radii.sm,
  },
  projTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#3730A3',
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
  dateText: {
    fontSize: 11,
    color: colors.inkMuted,
  },
  statusSmall: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.success,
  },
  cardMainRow: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
  },
  cardTextCol: {
    flex: 1,
    gap: 4,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
  },
  cardSummary: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkSecondary,
  },
  coverThumb: {
    width: 64,
    height: 64,
    borderRadius: radii.sm,
    backgroundColor: '#0F1A1D',
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
  },
  statChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  statText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  readMore: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  readMoreText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  pressed: {
    opacity: 0.82,
  },
});
