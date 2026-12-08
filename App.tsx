import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';

import { ArchiveListScreen } from './src/screens/ArchiveListScreen';
import { ExperimentRunScreen } from './src/screens/ExperimentRunScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { ReportDetailScreen } from './src/screens/ReportDetailScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { SopDetailScreen } from './src/screens/SopDetailScreen';
import { SopLibraryScreen } from './src/screens/SopLibraryScreen';
import { createExperimentFromSop } from './src/services/aiClient';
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
import {
  AISettings,
  DEFAULT_AI_SETTINGS,
  Experiment,
  LabProject,
  PersonalSop,
} from './src/types/lab';

type TabKey = 'bench' | 'archive' | 'sops' | 'settings';

function MainApp() {
  const [hydrated, setHydrated] = useState(false);
  const [projects, setProjects] = useState<LabProject[]>([]);
  const [experiments, setExperiments] = useState<Experiment[]>([]);
  const [sops, setSops] = useState<PersonalSop[]>([]);
  const [settings, setSettings] = useState<AISettings>(DEFAULT_AI_SETTINGS);

  const [activeTab, setActiveTab] = useState<TabKey>('bench');
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [runningExperimentId, setRunningExperimentId] = useState<string | null>(null);
  const [viewingReportId, setViewingReportId] = useState<string | null>(null);
  const [viewingSopId, setViewingSopId] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const [loadedProjects, loadedExperiments, loadedSops, loadedSettings] =
        await Promise.all([
          loadProjects(),
          loadExperiments(),
          loadSops(),
          loadAISettings(),
        ]);
      if (!mounted) return;
      setProjects(loadedProjects);
      setExperiments(loadedExperiments);
      setSops(loadedSops);
      setSettings(loadedSettings);
      setHydrated(true);
    })();
    return () => {
      mounted = false;
    };
  }, []);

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
    setActiveTab('bench');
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
      setActiveTab('sops');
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
    setRunningExperimentId(null);
    setActiveTab('archive');
    setViewingReportId(archived.id);
  };

  const handleDeleteExperiment = (id: string) => {
    const next = experiments.filter((item) => item.id !== id);
    persistExperiments(next);
    if (runningExperimentId === id) setRunningExperimentId(null);
    if (viewingReportId === id) setViewingReportId(null);
  };

  const handleStartExperimentInProject = (projectId: string) => {
    setSelectedProjectId(projectId);
    setViewingReportId(null);
    setViewingSopId(null);
    setRunningExperimentId(null);
    setActiveTab('bench');
  };

  const handleSaveSettings = async (next: AISettings) => {
    await saveAISettings(next);
    setSettings(next);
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

  if (!hydrated) {
    return (
      <View style={styles.loadingScreen}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>正在加载 LabNotes 本地实验档案...</Text>
      </View>
    );
  }

  const isDetailOpen = Boolean(runningExperiment || viewingReport || viewingSop);

  return (
    <View style={styles.webOuterShell}>
      <SafeAreaView style={styles.appFrame} edges={['top', 'bottom']}>
        <StatusBar style="dark" />

        <View style={styles.screenArea}>
          {runningExperiment ? (
            <ExperimentRunScreen
              experiment={runningExperiment}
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
              onOpenSopLibrary={() => setActiveTab('sops')}
              onResumeExperiment={(id) => setRunningExperimentId(id)}
              onCancelExperiment={handleDeleteExperiment}
              onOpenSettings={() => setActiveTab('settings')}
            />
          ) : activeTab === 'archive' ? (
            <ArchiveListScreen
              projects={sortedProjects}
              allExperiments={experiments}
              archivedExperiments={archivedExperiments}
              onCreateProject={handleCreateProject}
              onUpdateProject={handleUpdateProject}
              onDeleteProject={handleDeleteProject}
              onStartExperimentInProject={handleStartExperimentInProject}
              onResumeExperiment={(id) => setRunningExperimentId(id)}
              onOpenReport={(id) => setViewingReportId(id)}
              onDeleteExperiment={handleDeleteExperiment}
              onGoHome={() => setActiveTab('bench')}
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
              onSaveSettings={handleSaveSettings}
            />
          )}
        </View>

        {/* Bottom Tab Bar (hidden when inside detail views) */}
        {!isDetailOpen && (
          <View style={styles.tabBar}>
            <TabButton
              icon={activeTab === 'bench' ? 'flask' : 'flask-outline'}
              label="实验台"
              active={activeTab === 'bench'}
              badgeCount={inProgressExperiments.length}
              onPress={() => setActiveTab('bench')}
            />
            <TabButton
              icon={activeTab === 'archive' ? 'folder-open' : 'folder-open-outline'}
              label="项目档案"
              active={activeTab === 'archive'}
              onPress={() => setActiveTab('archive')}
            />
            <TabButton
              icon={activeTab === 'sops' ? 'library' : 'library-outline'}
              label="SOP 技能"
              active={activeTab === 'sops'}
              onPress={() => setActiveTab('sops')}
            />
            <TabButton
              icon={activeTab === 'settings' ? 'settings' : 'settings-outline'}
              label="AI 设置"
              active={activeTab === 'settings'}
              onPress={() => setActiveTab('settings')}
            />
          </View>
        )}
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
  return (
    <Pressable style={styles.tabItem} onPress={onPress}>
      <View style={styles.tabIconWrap}>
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
      </View>
      <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>
        {label}
      </Text>
    </Pressable>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <MainApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  webOuterShell: {
    flex: 1,
    backgroundColor: Platform.OS === 'web' ? '#E4ECE9' : colors.bg,
    alignItems: Platform.OS === 'web' ? 'center' : 'stretch',
  },
  appFrame: {
    flex: 1,
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 460 : undefined,
    backgroundColor: colors.bg,
    ...(Platform.OS === 'web'
      ? {
          borderLeftWidth: 1,
          borderRightWidth: 1,
          borderColor: colors.border,
        }
      : {}),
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
