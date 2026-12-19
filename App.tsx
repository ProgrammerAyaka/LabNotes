import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Platform,
  StyleSheet,
  Text,
  ToastAndroid,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { ActiveTimerBar } from './src/components/experiment/ActiveTimerBar';
import { ScalePressable } from './src/components/motion/ScalePressable';
import { ScreenTransition } from './src/components/motion/ScreenTransition';
import { PwaInstallBanner } from './src/components/onboarding/PwaInstallBanner';
import { WelcomeGuideModal } from './src/components/onboarding/WelcomeGuideModal';
import { TimerProvider, useTimers } from './src/context/TimerContext';
import { buildSampleLabPack } from './src/data/sampleLabData';
import { useHardwareBack } from './src/hooks/useHardwareBack';
import { ArchiveListScreen } from './src/screens/ArchiveListScreen';
import { ExperimentRunScreen } from './src/screens/ExperimentRunScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { ReportDetailScreen } from './src/screens/ReportDetailScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { SopDetailScreen } from './src/screens/SopDetailScreen';
import { SopLibraryScreen } from './src/screens/SopLibraryScreen';
import { createExperimentFromSop, fetchHostedAIConfig } from './src/services/aiClient';
import { RestoredBackupPayload } from './src/services/backupService';
import {
  collectExperimentPhotoUris,
  deletePhotoFilesIfUnreferenced,
} from './src/services/imageManager';
import {
  createId,
  loadAISettings,
  loadExperiments,
  loadProjects,
  loadSops,
  saveAISettings,
  saveExperiments,
  saveProjects,
  saveSops,
} from './src/storage/storage';
import { colors, spacing } from './src/theme/colors';
import { motion } from './src/theme/motion';
import {
  AISettings,
  DEFAULT_AI_SETTINGS,
  Experiment,
  LabProject,
  PersonalSop,
} from './src/types/lab';
import { showNotice } from './src/utils/confirm';

const ONBOARDING_SEEN_KEY = '@labnotes/onboarding_v1_seen';

type TabKey = 'bench' | 'archive' | 'sops' | 'settings';

function MainApp({
  pendingOpenExperimentId,
  onClearPendingOpen,
}: {
  pendingOpenExperimentId: string | null;
  onClearPendingOpen: () => void;
}) {
  const {
    timers: allTimers,
    togglePauseTimer,
    dismissTimer,
    clearTimersForExperiment,
  } = useTimers();
  const { width: viewportWidth } = useWindowDimensions();
  const isDesktopWeb = Platform.OS === 'web' && viewportWidth > 520;

  const [hydrated, setHydrated] = useState(false);
  const [projects, setProjects] = useState<LabProject[]>([]);
  const [experiments, setExperiments] = useState<Experiment[]>([]);
  const [sops, setSops] = useState<PersonalSop[]>([]);
  const [settings, setSettings] = useState<AISettings>(DEFAULT_AI_SETTINGS);
  const [welcomeGuideOpen, setWelcomeGuideOpen] = useState(false);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);

  const [activeTab, setActiveTab] = useState<TabKey>('bench');
  const [tabHistory, setTabHistory] = useState<TabKey[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [viewingArchiveProjectId, setViewingArchiveProjectId] = useState<string | null>(null);
  const [runningExperimentId, setRunningExperimentId] = useState<string | null>(null);
  const [viewingReportId, setViewingReportId] = useState<string | null>(null);
  const [viewingSopId, setViewingSopId] = useState<string | null>(null);
  const lastBackPressRef = useRef<number>(0);

  const navigateToTab = (nextTab: TabKey) => {
    if (nextTab === activeTab) return;
    if (nextTab === 'bench') {
      setTabHistory([]);
    } else {
      setTabHistory((prev) => {
        const filtered = prev.filter((t) => t !== nextTab);
        return [...filtered, activeTab];
      });
    }
    setActiveTab(nextTab);
  };

  useEffect(() => {
    let mounted = true;
    (async () => {
      const [
        loadedProjects,
        loadedExperiments,
        loadedSops,
        loadedSettings,
        onboardingSeen,
      ] = await Promise.all([
        loadProjects(),
        loadExperiments(),
        loadSops(),
        loadAISettings(),
        AsyncStorage.getItem(ONBOARDING_SEEN_KEY).catch(() => null),
        Platform.OS === 'web' ? fetchHostedAIConfig() : Promise.resolve(null),
      ]);
      if (!mounted) return;
      setProjects(loadedProjects);
      setExperiments(loadedExperiments);
      setSops(loadedSops);
      setSettings(loadedSettings);
      if (
        !onboardingSeen &&
        loadedExperiments.length === 0 &&
        loadedSops.length === 0
      ) {
        setWelcomeGuideOpen(true);
      }
      setHydrated(true);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const handleCloseWelcomeGuide = () => {
    setWelcomeGuideOpen(false);
    void AsyncStorage.setItem(ONBOARDING_SEEN_KEY, '1').catch(() => {});
  };

  const handleLoadSampleData = () => {
    const sample = buildSampleLabPack();
    const hasProj = projects.some((p) => p.id === sample.project.id);
    const hasSop = sops.some((s) => s.id === sample.sop.id);
    const hasExp = experiments.some((e) => e.id === sample.experiment.id);

    const nextProjects = hasProj ? projects : [sample.project, ...projects];
    const nextSops = hasSop ? sops : [sample.sop, ...sops];
    const nextExperiments = hasExp
      ? experiments
      : [sample.experiment, ...experiments];

    if (!hasProj) persistProjects(nextProjects);
    if (!hasSop) persistSops(nextSops);
    if (!hasExp) persistExperiments(nextExperiments);

    setSelectedProjectId(sample.project.id);
    setRunningExperimentId(null);
    setViewingSopId(null);
    navigateToTab('archive');
    setViewingReportId(sample.experiment.id);

    showNotice(
      '已载入示例实验数据',
      '正在为你展示一份完整的「SDS-PAGE 蛋白电泳」归档报告；稍后也可以去底栏「SOP 技能」体验配方自动倍比计算器，或随时删除示例记录。'
    );
  };

  const persistExperiments = (next: Experiment[]) => {
    setExperiments(next);
    void saveExperiments(next);
  };

  const persistProjects = (next: LabProject[]) => {
    setProjects(next);
    void saveProjects(next);
  };

  const persistSops = (next: PersonalSop[]) => {
    setSops(next);
    void saveSops(next);
  };

  const handleCreateProject = (name: string, description: string): LabProject => {
    const now = new Date().toISOString();
    const created: LabProject = {
      id: createId('proj'),
      name,
      description: description || undefined,
      createdAt: now,
      updatedAt: now,
    };
    persistProjects([created, ...projects]);
    return created;
  };

  const handleUpdateProject = (updated: LabProject) => {
    const next = projects.map((p) => (p.id === updated.id ? updated : p));
    persistProjects(next);
  };

  const handleDeleteProject = (projectId: string) => {
    persistProjects(projects.filter((p) => p.id !== projectId));
    const updatedExps = experiments.map((exp) =>
      exp.projectId === projectId ? { ...exp, projectId: undefined } : exp
    );
    persistExperiments(updatedExps);
    if (selectedProjectId === projectId) {
      setSelectedProjectId(null);
    }
    if (viewingArchiveProjectId === projectId) {
      setViewingArchiveProjectId(null);
    }
  };

  const handleExperimentCreated = (created: Experiment) => {
    const next = [created, ...experiments];
    persistExperiments(next);
    if (created.projectId) {
      const now = new Date().toISOString();
      persistProjects(
        projects.map((p) =>
          p.id === created.projectId ? { ...p, updatedAt: now } : p
        )
      );
    }
    setViewingReportId(null);
    setViewingSopId(null);
    setRunningExperimentId(created.id);
    navigateToTab('bench');
  };

  const handleStartFromSop = (sop: PersonalSop, projectId?: string) => {
    const exp = createExperimentFromSop(sop, projectId);
    handleExperimentCreated(exp);
  };

  const handleAddSop = (sop: PersonalSop, startImmediately = false) => {
    persistSops([sop, ...sops]);
    if (startImmediately) {
      handleStartFromSop(sop, selectedProjectId ?? undefined);
    } else {
      setViewingSopId(sop.id);
      navigateToTab('sops');
    }
  };

  const handleUpdateSop = (updated: PersonalSop) => {
    const next = sops.map((s) => (s.id === updated.id ? updated : s));
    persistSops(next);
  };

  const handleUpsertSopFromReport = (sop: PersonalSop, isNew: boolean) => {
    if (isNew) {
      persistSops([sop, ...sops]);
    } else {
      handleUpdateSop(sop);
    }
  };

  const handleDeleteSop = (sopId: string) => {
    persistSops(sops.filter((s) => s.id !== sopId));
    if (viewingSopId === sopId) {
      setViewingSopId(null);
    }
  };

  const handleUpdateExperiment = (updated: Experiment) => {
    const next = experiments.map((item) =>
      item.id === updated.id ? updated : item
    );
    persistExperiments(next);
  };

  const handleArchiveComplete = (archived: Experiment) => {
    const next = experiments.map((item) =>
      item.id === archived.id ? archived : item
    );
    persistExperiments(next);
    void clearTimersForExperiment(archived.id);
    setRunningExperimentId(null);
    navigateToTab('archive');
    setViewingReportId(archived.id);
  };

  const handleDeleteExperiment = (id: string) => {
    const target = experiments.find((item) => item.id === id);
    const next = experiments.filter((item) => item.id !== id);
    persistExperiments(next);
    void clearTimersForExperiment(id);
    if (target) {
      const candidateUris = collectExperimentPhotoUris(target);
      if (candidateUris.length > 0) {
        void deletePhotoFilesIfUnreferenced(candidateUris, next);
      }
    }
    if (runningExperimentId === id) setRunningExperimentId(null);
    if (viewingReportId === id) setViewingReportId(null);
  };

  const handleStartExperimentInProject = (projectId: string) => {
    setSelectedProjectId(projectId);
    setViewingReportId(null);
    setViewingSopId(null);
    setRunningExperimentId(null);
    navigateToTab('bench');
  };

  const handleSaveSettings = async (next: AISettings) => {
    await saveAISettings(next);
    setSettings(next);
  };

  const handleRestoreBackup = async (payload: RestoredBackupPayload) => {
    await Promise.all([
      saveProjects(payload.projects),
      saveSops(payload.sops),
      saveExperiments(payload.experiments),
      payload.settings ? saveAISettings(payload.settings) : Promise.resolve(),
    ]);
    setProjects(payload.projects);
    setSops(payload.sops);
    setExperiments(payload.experiments);
    if (payload.settings) {
      setSettings(payload.settings);
    }
    setSelectedProjectId(null);
    setViewingArchiveProjectId(null);
    setRunningExperimentId(null);
    setViewingReportId(null);
    setViewingSopId(null);
  };

  const sortedProjects = useMemo(
    () => [...projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [projects]
  );

  const sortedSops = useMemo(
    () => [...sops].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [sops]
  );

  const inProgressExperiments = useMemo(
    () =>
      experiments
        .filter((e) => e.status === 'in_progress')
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [experiments]
  );

  const archivedExperiments = useMemo(
    () =>
      experiments
        .filter((e) => e.status === 'archived')
        .sort((a, b) =>
          (b.completedAt || b.updatedAt).localeCompare(a.completedAt || a.updatedAt)
        ),
    [experiments]
  );

  const runningExperiment = useMemo(
    () => experiments.find((e) => e.id === runningExperimentId) ?? null,
    [experiments, runningExperimentId]
  );

  const viewingReport = useMemo(
    () => experiments.find((e) => e.id === viewingReportId) ?? null,
    [experiments, viewingReportId]
  );

  const viewingSop = useMemo(
    () => sops.find((s) => s.id === viewingSopId) ?? null,
    [sops, viewingSopId]
  );

  // 点击系统倒计时通知横幅后，自动直达对应实验
  useEffect(() => {
    if (!hydrated || !pendingOpenExperimentId) return;
    const target = experiments.find((e) => e.id === pendingOpenExperimentId);
    if (target) {
      if (target.status === 'in_progress') {
        setViewingReportId(null);
        setViewingSopId(null);
        setRunningExperimentId(target.id);
      } else {
        setRunningExperimentId(null);
        setViewingSopId(null);
        setViewingReportId(target.id);
      }
    }
    onClearPendingOpen();
  }, [hydrated, pendingOpenExperimentId, experiments, onClearPendingOpen]);

  const floatingGlobalTimers = useMemo(
    () =>
      runningExperiment
        ? allTimers.filter((t) => t.experimentId !== runningExperiment.id)
        : allTimers,
    [allTimers, runningExperiment]
  );

  // 适配 Android 系统级返回键 / 侧滑返回手势，逐层返回而非直接退出应用
  useHardwareBack(() => {
    if (!hydrated) return false;

    if (runningExperiment) {
      setRunningExperimentId(null);
      return true;
    }
    if (viewingReport) {
      setViewingReportId(null);
      return true;
    }
    if (viewingSop) {
      setViewingSopId(null);
      return true;
    }
    if (activeTab === 'archive' && viewingArchiveProjectId) {
      setViewingArchiveProjectId(null);
      return true;
    }
    if (tabHistory.length > 0) {
      const prevTab = tabHistory[tabHistory.length - 1];
      setTabHistory((prev) => prev.slice(0, -1));
      setActiveTab(prevTab);
      return true;
    }
    if (activeTab !== 'bench') {
      setActiveTab('bench');
      return true;
    }

    // 处于首页根界面时：2 秒内连按两次返回才退出应用，防止误触退出
    const now = Date.now();
    if (now - lastBackPressRef.current < 2000) {
      return false;
    }
    lastBackPressRef.current = now;
    if (Platform.OS === 'android') {
      ToastAndroid.show('再按一次返回退出 LabNotes', ToastAndroid.SHORT);
    }
    return true;
  });

  if (!hydrated) {
    return (
      <View style={styles.loadingScreen}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>正在加载 LabNotes 本地实验档案...</Text>
      </View>
    );
  }

  const isDetailOpen = Boolean(runningExperiment || viewingReport || viewingSop);
  const currentTransitionKey = runningExperiment
    ? `detail_run_${runningExperiment.id}`
    : viewingReport
    ? `detail_report_${viewingReport.id}`
    : viewingSop
    ? `detail_sop_${viewingSop.id}`
    : `tab_${activeTab}`;

  return (
    <View
      style={[
        styles.webOuterShell,
        isDesktopWeb && styles.webOuterShellDesktop,
      ]}
    >
      <SafeAreaView
        style={[styles.appFrame, isDesktopWeb && styles.appFrameDesktop]}
        edges={['top', 'bottom']}
      >
        <StatusBar style="dark" />

        {Platform.OS === 'web' && (
          <PwaInstallBanner
            manualModalVisible={installGuideOpen}
            onCloseManualModal={() => setInstallGuideOpen(false)}
          />
        )}

        {floatingGlobalTimers.length > 0 && (
          <ActiveTimerBar
            timers={floatingGlobalTimers}
            showExperimentTitle
            onPressTimer={(t) => {
              if (t.experimentId) {
                setViewingReportId(null);
                setViewingSopId(null);
                setRunningExperimentId(t.experimentId);
              }
            }}
            onTogglePause={(stepId) => void togglePauseTimer(stepId)}
            onDismiss={(stepId) => void dismissTimer(stepId)}
          />
        )}

        <View style={styles.screenArea}>
          <ScreenTransition
            transitionKey={currentTransitionKey}
            variant={isDetailOpen ? 'detail' : 'tab'}
          >
          {runningExperiment ? (
            <ExperimentRunScreen
              experiment={runningExperiment}
              allExperiments={experiments}
              projects={sortedProjects}
              sops={sortedSops}
              settings={settings}
              onUpdateExperiment={handleUpdateExperiment}
              onArchiveComplete={handleArchiveComplete}
              onCancelExperiment={handleDeleteExperiment}
              onBack={() => setRunningExperimentId(null)}
            />
          ) : viewingReport ? (
            <ReportDetailScreen
              experiment={viewingReport}
              projects={sortedProjects}
              sops={sortedSops}
              settings={settings}
              onUpdateExperiment={handleUpdateExperiment}
              onUpsertSop={handleUpsertSopFromReport}
              onBack={() => setViewingReportId(null)}
            />
          ) : viewingSop ? (
            <SopDetailScreen
              sop={viewingSop}
              allSops={sortedSops}
              projects={sortedProjects}
              archivedExperiments={archivedExperiments}
              settings={settings}
              onUpdateSop={handleUpdateSop}
              onDeleteSop={handleDeleteSop}
              onStartFromSop={handleStartFromSop}
              onBack={() => setViewingSopId(null)}
            />
          ) : activeTab === 'bench' ? (
            <HomeScreen
              settings={settings}
              projects={sortedProjects}
              sops={sortedSops}
              selectedProjectId={selectedProjectId}
              allExperiments={experiments}
              inProgressExperiments={inProgressExperiments}
              archivedCount={archivedExperiments.length}
              onSelectProject={setSelectedProjectId}
              onCreateProject={handleCreateProject}
              onExperimentCreated={handleExperimentCreated}
              onStartFromSop={handleStartFromSop}
              onOpenSopLibrary={() => navigateToTab('sops')}
              onResumeExperiment={(id) => setRunningExperimentId(id)}
              onCancelExperiment={handleDeleteExperiment}
              onOpenSettings={() => navigateToTab('settings')}
            />
          ) : activeTab === 'archive' ? (
            <ArchiveListScreen
              projects={sortedProjects}
              allExperiments={experiments}
              archivedExperiments={archivedExperiments}
              activeProjectId={viewingArchiveProjectId}
              onChangeActiveProjectId={setViewingArchiveProjectId}
              onCreateProject={handleCreateProject}
              onUpdateProject={handleUpdateProject}
              onDeleteProject={handleDeleteProject}
              onStartExperimentInProject={handleStartExperimentInProject}
              onResumeExperiment={(id) => setRunningExperimentId(id)}
              onOpenReport={(id) => setViewingReportId(id)}
              onDeleteExperiment={handleDeleteExperiment}
              onGoHome={() => navigateToTab('bench')}
            />
          ) : activeTab === 'sops' ? (
            <SopLibraryScreen
              sops={sortedSops}
              archivedExperiments={archivedExperiments}
              settings={settings}
              onAddSop={handleAddSop}
              onUpdateSop={handleUpdateSop}
              onOpenSopDetail={(id) => setViewingSopId(id)}
              onStartFromSop={(sop) =>
                handleStartFromSop(sop, selectedProjectId ?? undefined)
              }
            />
          ) : (
            <SettingsScreen
              settings={settings}
              projects={sortedProjects}
              sops={sortedSops}
              experiments={experiments}
              onSaveSettings={handleSaveSettings}
              onRestoreBackup={handleRestoreBackup}
              onOpenWelcomeGuide={() => setWelcomeGuideOpen(true)}
              onLoadSampleData={handleLoadSampleData}
              onOpenInstallGuide={() => setInstallGuideOpen(true)}
            />
          )}
          </ScreenTransition>
        </View>

        {/* Bottom Tab Bar (hidden when inside detail views) */}
        {!isDetailOpen && (
          <View style={styles.tabBar}>
            <TabButton
              icon={activeTab === 'bench' ? 'flask' : 'flask-outline'}
              label="实验台"
              active={activeTab === 'bench'}
              badgeCount={inProgressExperiments.length}
              onPress={() => navigateToTab('bench')}
            />
            <TabButton
              icon={activeTab === 'archive' ? 'folder-open' : 'folder-open-outline'}
              label="项目档案"
              active={activeTab === 'archive'}
              onPress={() => navigateToTab('archive')}
            />
            <TabButton
              icon={activeTab === 'sops' ? 'library' : 'library-outline'}
              label="SOP 技能"
              active={activeTab === 'sops'}
              onPress={() => navigateToTab('sops')}
            />
            <TabButton
              icon={activeTab === 'settings' ? 'settings' : 'settings-outline'}
              label="AI 设置"
              active={activeTab === 'settings'}
              onPress={() => navigateToTab('settings')}
            />
          </View>
        )}

        <WelcomeGuideModal
          visible={welcomeGuideOpen}
          onClose={handleCloseWelcomeGuide}
          onLoadSampleData={handleLoadSampleData}
          onOpenInstallGuide={
            Platform.OS === 'web' ? () => setInstallGuideOpen(true) : undefined
          }
        />
      </SafeAreaView>
    </View>
  );
}

interface TabButtonProps {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  active: boolean;
  badgeCount?: number;
  onPress: () => void;
}

function TabButton({
  icon,
  label,
  active,
  badgeCount,
  onPress,
}: TabButtonProps) {
  const iconScale = useRef(new Animated.Value(active ? 1.06 : 1)).current;

  useEffect(() => {
    Animated.spring(iconScale, {
      toValue: active ? 1.06 : 1,
      tension: motion.springTension,
      friction: motion.springFriction,
      useNativeDriver: true,
    }).start();
  }, [active, iconScale]);

  return (
    <ScalePressable
      style={styles.tabItem}
      scaleTo={0.94}
      onPress={onPress}
    >
      <View
        style={[
          styles.tabActiveBar,
          active && styles.tabActiveBarVisible,
        ]}
      />
      <Animated.View
        style={[styles.tabIconWrap, { transform: [{ scale: iconScale }] }]}
      >
        <Ionicons
          name={icon}
          size={21}
          color={active ? colors.primary : colors.inkMuted}
        />
        {badgeCount && badgeCount > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>
              {badgeCount > 99 ? '99+' : badgeCount}
            </Text>
          </View>
        ) : null}
      </Animated.View>
      <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>
        {label}
      </Text>
    </ScalePressable>
  );
}

export default function App() {
  const [pendingOpenExperimentId, setPendingOpenExperimentId] = useState<string | null>(
    null
  );

  return (
    <SafeAreaProvider>
      <TimerProvider
        onOpenExperimentFromNotification={(expId) =>
          setPendingOpenExperimentId(expId)
        }
      >
        <MainApp
          pendingOpenExperimentId={pendingOpenExperimentId}
          onClearPendingOpen={() => setPendingOpenExperimentId(null)}
        />
      </TimerProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  webOuterShell: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'stretch',
  },
  webOuterShellDesktop: {
    backgroundColor: '#E4ECE9',
    alignItems: 'center',
  },
  appFrame: {
    flex: 1,
    width: '100%',
    backgroundColor: colors.bg,
  },
  appFrameDesktop: {
    maxWidth: 460,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.border,
  },
  screenArea: {
    flex: 1,
  },
  loadingScreen: {
    flex: 1,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  loadingText: {
    fontSize: 14,
    color: colors.inkSecondary,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 8,
    paddingBottom: 8,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    position: 'relative',
  },
  tabActiveBar: {
    width: 22,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'transparent',
    marginBottom: 2,
  },
  tabActiveBarVisible: {
    backgroundColor: colors.primary,
  },
  tabIconWrap: {
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -12,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  tabLabelActive: {
    color: colors.primary,
    fontWeight: '700',
  },
});
