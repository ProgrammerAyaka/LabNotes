import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  Vibration,
  View,
} from 'react-native';

import { diagnosisMeta, PhotoViewerModal } from '../components/PhotoViewerModal';
import { RecipeCalculatorModal } from '../components/RecipeCalculatorModal';
import { StepReorderList } from '../components/StepReorderList';
import {
  diagnoseResultPhoto,
  generatePhotoCaption,
  generateStructuredReport,
  refineStepDescription,
} from '../services/aiClient';
import { createId, persistPickedPhoto, readPhotoBase64 } from '../storage/storage';
import { colors, radii, spacing } from '../theme/colors';
import {
  AISettings,
  Experiment,
  ExperimentStep,
  LabProject,
  PersonalSop,
  StepPhoto,
} from '../types/lab';
import { confirmAction, showNotice } from '../utils/confirm';
import { captionSourceLabel, formatShortTime } from '../utils/format';
import {
  detectStepDurationSeconds,
  formatCountdown,
  formatDurationLabel,
} from '../utils/timer';

interface ActiveTimer {
  stepId: string;
  stepOrder: number;
  stepTitle: string;
  totalSeconds: number;
  remainingSeconds: number;
  endsAt: number;
  paused: boolean;
  finished: boolean;
}

interface ExperimentRunScreenProps {
  experiment: Experiment;
  projects: LabProject[];
  sops: PersonalSop[];
  settings: AISettings;
  onUpdateExperiment: (updated: Experiment) => void;
  onArchiveComplete: (archived: Experiment) => void;
  onCancelExperiment: (experimentId: string) => void;
  onBack: () => void;
}

const QUICK_FRAGMENT_CHIPS = [
  '正常完成',
  '1泳道Marker',
  '有轻微气泡',
  '参数略有调整',
  '已标记管号',
];

interface WebSpeechRecognitionEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface WebSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: WebSpeechRecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface StepEditDraft {
  stepId: string;
  title: string;
  instruction: string;
  caution: string;
  photoRequired: boolean;
  photoPrompt: string;
}

function renumberSteps(steps: ExperimentStep[]): ExperimentStep[] {
  return steps.map((s, idx) => ({ ...s, order: idx + 1 }));
}

export function ExperimentRunScreen({
  experiment,
  projects,
  sops,
  settings,
  onUpdateExperiment,
  onArchiveComplete,
  onCancelExperiment,
  onBack,
}: ExperimentRunScreenProps) {
  const initialExpanded = useMemo(() => {
    const firstUndone = experiment.steps.find((s) => !s.completed);
    return firstUndone?.id ?? experiment.steps[0]?.id ?? null;
  }, [experiment.id]);

  const [expandedStepId, setExpandedStepId] = useState<string | null>(initialExpanded);
  const [reorderMode, setReorderMode] = useState(false);
  const [draggingStep, setDraggingStep] = useState(false);
  const [editingStep, setEditingStep] = useState<StepEditDraft | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [busyStepId, setBusyStepId] = useState<string | null>(null);
  const [busyMessage, setBusyMessage] = useState<string>('');
  const [diagnosingPhotoId, setDiagnosingPhotoId] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [listeningStepId, setListeningStepId] = useState<string | null>(null);

  const [addingStep, setAddingStep] = useState(false);
  const [insertAfterStepId, setInsertAfterStepId] = useState<string | null>(null);
  const [newStepTitle, setNewStepTitle] = useState('');
  const [newStepInstruction, setNewStepInstruction] = useState('');
  const [newStepPhotoRequired, setNewStepPhotoRequired] = useState(false);
  const [newStepPhotoPrompt, setNewStepPhotoPrompt] = useState('');

  const [viewerPhoto, setViewerPhoto] = useState<{
    stepId: string;
    stepTitle: string;
    photo: StepPhoto;
  } | null>(null);
  const [timers, setTimers] = useState<ActiveTimer[]>([]);
  const [customMinInputs, setCustomMinInputs] = useState<Record<string, string>>({});
  const [calculatorOpen, setCalculatorOpen] = useState(false);

  const alertedTimersRef = useRef<Set<string>>(new Set());

  // 实时刷新倒计时（基于 wall-clock endsAt，锁屏或切换后台回来后时间依然精准）
  useEffect(() => {
    const hasRunning = timers.some((t) => !t.paused && !t.finished);
    if (!hasRunning) return;

    const tick = () => {
      const now = Date.now();
      const newlyFinished: ActiveTimer[] = [];

      setTimers((prev) =>
        prev.map((t) => {
          if (t.paused || t.finished) return t;
          const left = Math.max(0, Math.ceil((t.endsAt - now) / 1000));
          if (left <= 0) {
            if (!alertedTimersRef.current.has(t.stepId)) {
              alertedTimersRef.current.add(t.stepId);
              newlyFinished.push({ ...t, remainingSeconds: 0, finished: true });
            }
            return { ...t, remainingSeconds: 0, finished: true };
          }
          return { ...t, remainingSeconds: left };
        })
      );

      if (newlyFinished.length > 0) {
        if (Platform.OS !== 'web') {
          Vibration.vibrate([0, 450, 200, 450, 200, 600]);
        }
        const first = newlyFinished[0];
        showNotice(
          '⏱ 实验倒计时已结束',
          `第 ${first.stepOrder} 步「${first.stepTitle}」计时到点！请及时回到实验台操作或拍照留档。`
        );
      }
    };

    const interval = setInterval(tick, 500);
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') tick();
    });

    return () => {
      clearInterval(interval);
      appStateSub.remove();
    };
  }, [timers.some((t) => !t.paused && !t.finished)]);

  const startStepTimer = (step: ExperimentStep, totalSeconds: number) => {
    if (totalSeconds <= 0) return;
    alertedTimersRef.current.delete(step.id);
    const now = Date.now();
    const nextTimer: ActiveTimer = {
      stepId: step.id,
      stepOrder: step.order,
      stepTitle: step.title,
      totalSeconds,
      remainingSeconds: totalSeconds,
      endsAt: now + totalSeconds * 1000,
      paused: false,
      finished: false,
    };
    setTimers((prev) => [
      nextTimer,
      ...prev.filter((t) => t.stepId !== step.id),
    ]);
  };

  const togglePauseTimer = (stepId: string) => {
    const now = Date.now();
    setTimers((prev) =>
      prev.map((t) => {
        if (t.stepId !== stepId || t.finished) return t;
        if (t.paused) {
          return {
            ...t,
            paused: false,
            endsAt: now + t.remainingSeconds * 1000,
          };
        }
        const left = Math.max(0, Math.ceil((t.endsAt - now) / 1000));
        return { ...t, paused: true, remainingSeconds: left };
      })
    );
  };

  const dismissTimer = (stepId: string) => {
    alertedTimersRef.current.delete(stepId);
    setTimers((prev) => prev.filter((t) => t.stepId !== stepId));
  };

  const handleSyncCalculatorToStep = (summaryText: string) => {
    const targetStepId =
      expandedStepId ||
      experiment.steps.find((s) => !s.completed)?.id ||
      experiment.steps[0]?.id;
    if (!targetStepId) return;

    const now = new Date().toISOString();
    const nextSteps = experiment.steps.map((s) =>
      s.id === targetStepId
        ? {
            ...s,
            rawNotes: [
              ...s.rawNotes,
              { id: createId('note'), rawText: summaryText, createdAt: now },
            ],
          }
        : s
    );
    commitSteps(nextSteps);
    setExpandedStepId(targetStepId);
    showNotice('已同步到实验记录', '配液换算用量已写入当前步骤的碎字留痕中。');
  };

  const inputRefs = useRef<Record<string, React.ComponentRef<typeof TextInput> | null>>(
    {}
  );
  const speechRef = useRef<WebSpeechRecognition | null>(null);

  const currentProject = useMemo(
    () => projects.find((p) => p.id === experiment.projectId) ?? null,
    [projects, experiment.projectId]
  );

  const doneCount = experiment.steps.filter((s) => s.completed).length;
  const requiredPhotoSteps = experiment.steps.filter((s) => s.photoRequired);
  const completedPhotoCheckpoints = requiredPhotoSteps.filter(
    (s) => s.photos.length > 0
  ).length;

  const commitSteps = (nextSteps: ExperimentStep[]) => {
    onUpdateExperiment({
      ...experiment,
      updatedAt: new Date().toISOString(),
      steps: renumberSteps(nextSteps),
    });
  };

  const toggleStepCompleted = (stepId: string) => {
    const nextSteps = experiment.steps.map((s) =>
      s.id === stepId
        ? {
            ...s,
            completed: !s.completed,
            completedAt: !s.completed ? new Date().toISOString() : undefined,
          }
        : s
    );
    commitSteps(nextSteps);
  };

  const handleStartEditStep = (step: ExperimentStep) => {
    setEditingStep({
      stepId: step.id,
      title: step.title,
      instruction: step.instruction,
      caution: step.caution ?? '',
      photoRequired: step.photoRequired,
      photoPrompt: step.photoPrompt ?? '',
    });
  };

  const handleSaveStepEdit = () => {
    if (!editingStep) return;
    const trimmedTitle = editingStep.title.trim();
    if (!trimmedTitle) {
      showNotice('步骤名称不能为空', '请输入清晰的步骤短标题。');
      return;
    }

    const nextSteps = experiment.steps.map((s) =>
      s.id === editingStep.stepId
        ? {
            ...s,
            title: trimmedTitle,
            instruction:
              editingStep.instruction.trim() || '按实验室实际操作完成本步骤。',
            caution: editingStep.caution.trim() || undefined,
            photoRequired: editingStep.photoRequired,
            photoPrompt: editingStep.photoRequired
              ? editingStep.photoPrompt.trim() || '拍摄本步骤关键操作或结果状态留档。'
              : undefined,
          }
        : s
    );
    commitSteps(nextSteps);
    setEditingStep(null);
  };

  const handleDeleteStep = async (step: ExperimentStep) => {
    if (experiment.steps.length <= 1) {
      showNotice('至少保留 1 个步骤', '可以编辑当前步骤的内容，或新增步骤后再删除。');
      return;
    }

    const extraWarning =
      step.photos.length > 0 || step.rawNotes.length > 0
        ? `\n\n注意：该步骤已包含 ${step.photos.length} 张照片和 ${step.rawNotes.length} 条记录，删除后将一并移除。`
        : '';

    const ok = await confirmAction(
      '删除实验步骤',
      `确定删除第 ${step.order} 步「${step.title}」吗？${extraWarning}`,
      '确认删除',
      '取消'
    );
    if (!ok) return;

    const remaining = experiment.steps.filter((s) => s.id !== step.id);
    commitSteps(remaining);
    if (expandedStepId === step.id) {
      setExpandedStepId(remaining[0]?.id ?? null);
    }
    if (editingStep?.stepId === step.id) {
      setEditingStep(null);
    }
  };

  const handleOpenAddStep = (afterStepId: string | null) => {
    setInsertAfterStepId(afterStepId);
    setNewStepTitle('');
    setNewStepInstruction('');
    setNewStepPhotoRequired(false);
    setNewStepPhotoPrompt('');
    setAddingStep(true);
  };

  const handleConfirmAddStep = () => {
    const title = newStepTitle.trim();
    if (!title) {
      showNotice('请填写步骤标题', '例如：额外离心 5 分钟 / 补加洗脱液。');
      return;
    }

    const newStep: ExperimentStep = {
      id: createId('step'),
      order: experiment.steps.length + 1,
      title,
      instruction:
        newStepInstruction.trim() || '实验中途新增的自定义步骤，可随时拍照或写碎字备注。',
      photoRequired: newStepPhotoRequired,
      photoPrompt: newStepPhotoRequired
        ? newStepPhotoPrompt.trim() || '记录本步骤关键过程或结果状态。'
        : undefined,
      completed: false,
      rawNotes: [],
      photos: [],
    };

    let nextSteps: ExperimentStep[];
    if (insertAfterStepId) {
      const idx = experiment.steps.findIndex((s) => s.id === insertAfterStepId);
      if (idx >= 0) {
        nextSteps = [...experiment.steps];
        nextSteps.splice(idx + 1, 0, newStep);
      } else {
        nextSteps = [...experiment.steps, newStep];
      }
    } else {
      nextSteps = [...experiment.steps, newStep];
    }

    commitSteps(nextSteps);
    setExpandedStepId(newStep.id);
    setAddingStep(false);
    setInsertAfterStepId(null);
  };

  const handleCapturePhoto = async (
    step: ExperimentStep,
    source: 'camera' | 'library'
  ) => {
    try {
      if (source === 'camera' && Platform.OS !== 'web') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          showNotice('需要相机权限', '请在系统设置中允许 LabNotes 访问相机后再拍照。');
          return;
        }
      } else if (source === 'library' && Platform.OS !== 'web') {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          showNotice('需要相册权限', '请在系统设置中允许 LabNotes 读取相册图片。');
          return;
        }
      }

      const pickerOptions: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        quality: 0.45,
        base64: true,
        allowsEditing: false,
      };

      const result =
        source === 'camera' && Platform.OS !== 'web'
          ? await ImagePicker.launchCameraAsync(pickerOptions)
          : await ImagePicker.launchImageLibraryAsync(pickerOptions);

      if (result.canceled || !result.assets?.[0]) {
        return;
      }

      const asset = result.assets[0];
      const draftNote = (noteDrafts[step.id] || '').trim();

      setBusyStepId(step.id);
      setBusyMessage('正在绑定照片并由 AI 生成规范图注...');

      const persistedUri = await persistPickedPhoto(
        asset.uri,
        asset.base64,
        asset.mimeType
      );

      const captionResult = await generatePhotoCaption(
        experiment,
        step,
        draftNote,
        asset.base64 ?? undefined,
        asset.mimeType ?? 'image/jpeg',
        settings
      );

      const now = new Date().toISOString();
      const newPhoto: StepPhoto = {
        id: createId('photo'),
        uri: persistedUri,
        createdAt: now,
        userNote: draftNote || undefined,
        caption: captionResult.caption,
        captionSource: captionResult.source,
      };

      const nextSteps = experiment.steps.map((s) => {
        if (s.id !== step.id) return s;
        const nextRawNotes = draftNote
          ? [...s.rawNotes, { id: createId('note'), rawText: draftNote, createdAt: now }]
          : s.rawNotes;
        return {
          ...s,
          rawNotes: nextRawNotes,
          photos: [...s.photos, newPhoto],
          aiRefinedDescription:
            captionResult.refinedStepNote || s.aiRefinedDescription,
        };
      });

      commitSteps(nextSteps);
      if (draftNote) {
        setNoteDrafts((prev) => ({ ...prev, [step.id]: '' }));
      }

      if (captionResult.fallbackReason) {
        showNotice('图注生成提示', captionResult.fallbackReason);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('拍照/选图失败', msg);
    } finally {
      setBusyStepId(null);
      setBusyMessage('');
    }
  };

  const handleSaveAndPolishNote = async (step: ExperimentStep) => {
    const text = (noteDrafts[step.id] || '').trim();
    if (!text && step.rawNotes.length === 0) {
      showNotice('还没有输入备注', '请先用语音或打几个碎字记录本步骤的实测参数或现象。');
      return;
    }

    const now = new Date().toISOString();
    const updatedStep: ExperimentStep = text
      ? {
          ...step,
          rawNotes: [
            ...step.rawNotes,
            { id: createId('note'), rawText: text, createdAt: now },
          ],
        }
      : step;

    const stepsWithRaw = experiment.steps.map((s) =>
      s.id === step.id ? updatedStep : s
    );
    commitSteps(stepsWithRaw);
    setNoteDrafts((prev) => ({ ...prev, [step.id]: '' }));

    setBusyStepId(step.id);
    setBusyMessage('AI 正在结合步骤上下文润色实验描述...');
    try {
      const { refined, fallbackReason } = await refineStepDescription(
        { ...experiment, steps: stepsWithRaw },
        updatedStep,
        settings
      );
      const stepsWithRefined = stepsWithRaw.map((s) =>
        s.id === step.id ? { ...s, aiRefinedDescription: refined } : s
      );
      commitSteps(stepsWithRefined);
      if (fallbackReason) {
        showNotice('AI 润色提示', fallbackReason);
      }
    } finally {
      setBusyStepId(null);
      setBusyMessage('');
    }
  };

  const handleVoiceInput = (stepId: string) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const w = window as unknown as {
        SpeechRecognition?: new () => WebSpeechRecognition;
        webkitSpeechRecognition?: new () => WebSpeechRecognition;
      };
      const SpeechCtor = w.SpeechRecognition || w.webkitSpeechRecognition;

      if (listeningStepId === stepId && speechRef.current) {
        speechRef.current.stop();
        setListeningStepId(null);
        return;
      }

      if (SpeechCtor) {
        try {
          const recognition = new SpeechCtor();
          recognition.lang = 'zh-CN';
          recognition.interimResults = false;
          recognition.maxAlternatives = 1;
          recognition.onresult = (event) => {
            const transcript = event.results?.[0]?.[0]?.transcript?.trim();
            if (transcript) {
              setNoteDrafts((prev) => ({
                ...prev,
                [stepId]: prev[stepId] ? `${prev[stepId]} ${transcript}` : transcript,
              }));
            }
          };
          recognition.onerror = () => {
            setListeningStepId(null);
          };
          recognition.onend = () => {
            setListeningStepId(null);
          };
          speechRef.current = recognition;
          setListeningStepId(stepId);
          recognition.start();
          return;
        } catch {
          setListeningStepId(null);
        }
      }
    }

    inputRefs.current[stepId]?.focus();
    showNotice(
      '语音速记提示',
      '已为你聚焦输入框，直接点击手机键盘上的「麦克风」图标即可快速语音转文字，录完点「保存润色」。'
    );
  };

  const handleSaveEditedCaption = (photoId: string, newCaption: string) => {
    if (!viewerPhoto) return;
    const nextSteps = experiment.steps.map((s) => {
      if (s.id !== viewerPhoto.stepId) return s;
      return {
        ...s,
        photos: s.photos.map((p) =>
          p.id === photoId
            ? { ...p, caption: newCaption, captionSource: 'manual' as const }
            : p
        ),
      };
    });
    commitSteps(nextSteps);
    setViewerPhoto((prev) =>
      prev
        ? {
            ...prev,
            photo: { ...prev.photo, caption: newCaption, captionSource: 'manual' },
          }
        : null
    );
  };

  const handleDeletePhoto = (photoId: string) => {
    if (!viewerPhoto) return;
    const nextSteps = experiment.steps.map((s) => {
      if (s.id !== viewerPhoto.stepId) return s;
      return {
        ...s,
        photos: s.photos.filter((p) => p.id !== photoId),
      };
    });
    commitSteps(nextSteps);
  };

  const handleDiagnosePhoto = async (step: ExperimentStep, photo: StepPhoto) => {
    setDiagnosingPhotoId(photo.id);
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

      const nextSteps = experiment.steps.map((s) => {
        if (s.id !== step.id) return s;
        return {
          ...s,
          photos: s.photos.map((p) =>
            p.id === photo.id ? { ...p, diagnosis } : p
          ),
        };
      });
      commitSteps(nextSteps);

      setViewerPhoto((prev) =>
        prev && prev.photo.id === photo.id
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

  const handleCancelRun = async () => {
    const ok = await confirmAction(
      '取消本次实验',
      `确定放弃并取消「${experiment.title}」吗？\n\n取消后将直接删除本次进行中的记录，不会归档到实验报告库。`,
      '确认取消实验',
      '继续做实验'
    );
    if (ok) {
      onCancelExperiment(experiment.id);
    }
  };

  const handleFinishAndArchive = async () => {
    const missingRequired = requiredPhotoSteps.filter((s) => s.photos.length === 0);
    if (missingRequired.length > 0) {
      const names = missingRequired.map((s) => `第${s.order}步「${s.title}」`).join('、');
      const proceed = await confirmAction(
        '还有必拍打卡点未拍照',
        `以下关键步骤还没有照片：${names}。\n\n确定直接结束实验并生成结构化报告吗？`,
        '直接结束并归档',
        '回去补拍'
      );
      if (!proceed) return;
    } else {
      const proceed = await confirmAction(
        '结束实验并归档',
        'AI 将汇总本次所有步骤、碎字笔记与照片，自动生成结构化实验报告并按时间存档。',
        '生成报告并存档',
        '继续记录'
      );
      if (!proceed) return;
    }

    setFinishing(true);
    try {
      const { report, fallbackReason } = await generateStructuredReport(
        experiment,
        settings
      );
      const now = new Date().toISOString();
      const archived: Experiment = {
        ...experiment,
        status: 'archived',
        updatedAt: now,
        completedAt: now,
        report,
      };
      onArchiveComplete(archived);
      if (fallbackReason) {
        showNotice('归档提示', fallbackReason);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('生成实验报告失败', msg);
    } finally {
      setFinishing(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.container}>
        {/* Sticky Bench Header */}
        <View style={styles.header}>
          <Pressable style={styles.backBtn} onPress={onBack} hitSlop={10}>
            <Ionicons name="chevron-back" size={22} color={colors.ink} />
          </Pressable>
          <View style={styles.headerCenter}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {experiment.title}
            </Text>
            <Text style={styles.headerStats}>
              已完成 {doneCount}/{experiment.steps.length} 步 · 必拍{' '}
              {completedPhotoCheckpoints}/{requiredPhotoSteps.length}
            </Text>
          </View>
          <Pressable
            style={styles.calcHeaderBtn}
            onPress={() => setCalculatorOpen(true)}
            hitSlop={6}
          >
            <Ionicons name="calculator-outline" size={16} color={colors.primaryDark} />
          </Pressable>
          <Pressable
            style={[
              styles.reorderToggleBtn,
              reorderMode && styles.reorderToggleBtnActive,
            ]}
            onPress={() => {
              setReorderMode((v) => !v);
              setEditingStep(null);
            }}
          >
            <Ionicons
              name={reorderMode ? 'checkmark' : 'swap-vertical'}
              size={15}
              color={reorderMode ? '#FFFFFF' : colors.primaryDark}
            />
            <Text
              style={[
                styles.reorderToggleText,
                reorderMode && { color: '#FFFFFF' },
              ]}
            >
              {reorderMode ? '完成' : '排序'}
            </Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [
              styles.finishBtn,
              finishing && styles.disabled,
              pressed && !finishing && styles.pressed,
            ]}
            onPress={handleFinishAndArchive}
            disabled={finishing}
          >
            {finishing ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <Ionicons name="checkmark-done" size={16} color="#FFFFFF" />
                <Text style={styles.finishBtnText}>归档</Text>
              </>
            )}
          </Pressable>
        </View>

        {/* P2-1 Sticky Active Timers Bar */}
        {timers.length > 0 && (
          <View style={styles.activeTimersBar}>
            {timers.map((t) => (
              <View
                key={t.stepId}
                style={[
                  styles.activeTimerRow,
                  t.finished && styles.activeTimerRowDone,
                ]}
              >
                <Ionicons
                  name={t.finished ? 'alarm' : 'timer-outline'}
                  size={16}
                  color={t.finished ? colors.amber : colors.primaryDark}
                />
                <Pressable
                  style={styles.activeTimerInfo}
                  onPress={() => setExpandedStepId(t.stepId)}
                >
                  <Text style={styles.activeTimerTitle} numberOfLines={1}>
                    第{t.stepOrder}步 · {t.stepTitle}
                  </Text>
                  <Text
                    style={[
                      styles.activeTimerClock,
                      t.finished && { color: colors.amber },
                    ]}
                  >
                    {t.finished
                      ? '已到点！请及时操作'
                      : `${formatCountdown(t.remainingSeconds)}${t.paused ? '（已暂停）' : ''}`}
                  </Text>
                </Pressable>
                {!t.finished && (
                  <Pressable
                    style={styles.timerCtrlBtn}
                    onPress={() => togglePauseTimer(t.stepId)}
                    hitSlop={6}
                  >
                    <Ionicons
                      name={t.paused ? 'play' : 'pause'}
                      size={14}
                      color={colors.primaryDark}
                    />
                  </Pressable>
                )}
                <Pressable
                  style={styles.timerCtrlBtn}
                  onPress={() => dismissTimer(t.stepId)}
                  hitSlop={6}
                >
                  <Ionicons name="close" size={14} color={colors.inkSecondary} />
                </Pressable>
              </View>
            ))}
          </View>
        )}

        {/* Step List or Reorder View */}
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          scrollEnabled={!draggingStep}
        >
          {/* Purpose & Project Banner */}
          <View style={styles.purposeCard}>
            <View style={styles.purposeTop}>
              <View style={styles.purposeTags}>
                {currentProject ? (
                  <View style={styles.projectPill}>
                    <Ionicons name="folder" size={11} color="#3730A3" />
                    <Text style={styles.projectPillText}>{currentProject.name}</Text>
                  </View>
                ) : null}
                <Text style={styles.purposeTag}>{experiment.category}</Text>
              </View>
              <Text style={styles.planSourceTag}>
                {experiment.planSource === 'sop'
                  ? '个人 SOP 技能'
                  : experiment.planSource === 'ai'
                  ? 'AI 规划'
                  : '本地模板'}
              </Text>
            </View>
            <Text style={styles.purposeText}>{experiment.purpose}</Text>
          </View>

          {reorderMode ? (
            <StepReorderList
              steps={experiment.steps}
              onReorder={(nextSteps) => commitSteps(nextSteps)}
              onDeleteStep={handleDeleteStep}
              onDragActiveChange={setDraggingStep}
            />
          ) : (
            experiment.steps.map((step) => {
              const isExpanded = expandedStepId === step.id;
              const isEditingThis = editingStep?.stepId === step.id;
              const isBusy = busyStepId === step.id;
              const hasPhoto = step.photos.length > 0;

              return (
                <View
                  key={step.id}
                  style={[
                    styles.stepCard,
                    step.completed && styles.stepCardDone,
                    isExpanded && styles.stepCardExpanded,
                  ]}
                >
                  {/* Step Header Row */}
                  <View style={styles.stepHeader}>
                    <Pressable
                      style={[
                        styles.checkbox,
                        step.completed && styles.checkboxChecked,
                      ]}
                      onPress={() => toggleStepCompleted(step.id)}
                      hitSlop={8}
                    >
                      {step.completed ? (
                        <Ionicons name="checkmark" size={16} color="#FFFFFF" />
                      ) : (
                        <Text style={styles.stepOrderNum}>{step.order}</Text>
                      )}
                    </Pressable>

                    <Pressable
                      style={styles.stepHeaderMain}
                      onPress={() =>
                        setExpandedStepId(isExpanded ? null : step.id)
                      }
                    >
                      <Text
                        style={[
                          styles.stepTitle,
                          step.completed && styles.stepTitleDone,
                        ]}
                      >
                        {step.title}
                      </Text>

                      <View style={styles.badgeRow}>
                        {step.photoRequired && (
                          <View
                            style={[
                              styles.checkpointBadge,
                              hasPhoto
                                ? styles.checkpointDone
                                : styles.checkpointPending,
                            ]}
                          >
                            <Ionicons
                              name={hasPhoto ? 'checkmark-circle' : 'camera'}
                              size={12}
                              color={hasPhoto ? colors.success : colors.amber}
                            />
                            <Text
                              style={[
                                styles.checkpointText,
                                { color: hasPhoto ? colors.success : colors.amber },
                              ]}
                            >
                              {hasPhoto
                                ? `必拍已留档 (${step.photos.length})`
                                : '必拍打卡点'}
                            </Text>
                          </View>
                        )}
                        {!step.photoRequired && hasPhoto && (
                          <View
                            style={[styles.checkpointBadge, styles.checkpointDone]}
                          >
                            <Ionicons name="images" size={12} color={colors.success} />
                            <Text
                              style={[
                                styles.checkpointText,
                                { color: colors.success },
                              ]}
                            >
                              已拍 {step.photos.length} 张
                            </Text>
                          </View>
                        )}
                        {step.rawNotes.length > 0 && (
                          <View style={styles.noteCountBadge}>
                            <Text style={styles.noteCountText}>
                              {step.rawNotes.length} 条记录
                            </Text>
                          </View>
                        )}
                      </View>
                    </Pressable>

                    <Pressable
                      onPress={() =>
                        setExpandedStepId(isExpanded ? null : step.id)
                      }
                      hitSlop={10}
                    >
                      <Ionicons
                        name={isExpanded ? 'chevron-up' : 'chevron-down'}
                        size={20}
                        color={colors.inkMuted}
                      />
                    </Pressable>
                  </View>

                  {/* Expanded Bench Action Area */}
                  {isExpanded && (
                    <View style={styles.stepBody}>
                      {/* Step Edit / Insert / Delete Toolbar */}
                      <View style={styles.stepManageBar}>
                        <Pressable
                          style={styles.manageChip}
                          onPress={() =>
                            isEditingThis
                              ? setEditingStep(null)
                              : handleStartEditStep(step)
                          }
                        >
                          <Ionicons
                            name="create-outline"
                            size={14}
                            color={colors.primaryDark}
                          />
                          <Text style={styles.manageChipText}>
                            {isEditingThis ? '取消编辑' : '修改步骤'}
                          </Text>
                        </Pressable>

                        <Pressable
                          style={styles.manageChip}
                          onPress={() => handleOpenAddStep(step.id)}
                        >
                          <Ionicons
                            name="add-outline"
                            size={15}
                            color={colors.primaryDark}
                          />
                          <Text style={styles.manageChipText}>下方插入</Text>
                        </Pressable>

                        <Pressable
                          style={[styles.manageChip, styles.manageDeleteChip]}
                          onPress={() => handleDeleteStep(step)}
                        >
                          <Ionicons
                            name="trash-outline"
                            size={14}
                            color={colors.danger}
                          />
                          <Text
                            style={[styles.manageChipText, { color: colors.danger }]}
                          >
                            删除此步
                          </Text>
                        </Pressable>
                      </View>

                      {/* Inline Step Editor */}
                      {isEditingThis && editingStep ? (
                        <View style={styles.inlineEditorCard}>
                          <Text style={styles.editorLabel}>步骤标题</Text>
                          <TextInput
                            style={styles.editorInput}
                            value={editingStep.title}
                            onChangeText={(val) =>
                              setEditingStep({ ...editingStep, title: val })
                            }
                            placeholder="步骤短标题"
                            placeholderTextColor={colors.inkMuted}
                          />

                          <Text style={styles.editorLabel}>具体操作说明</Text>
                          <TextInput
                            style={[styles.editorInput, styles.editorMulti]}
                            value={editingStep.instruction}
                            onChangeText={(val) =>
                              setEditingStep({ ...editingStep, instruction: val })
                            }
                            placeholder="修改成实验室真实操作流程..."
                            placeholderTextColor={colors.inkMuted}
                            multiline
                          />

                          <Text style={styles.editorLabel}>防坑提醒（选填）</Text>
                          <TextInput
                            style={styles.editorInput}
                            value={editingStep.caution}
                            onChangeText={(val) =>
                              setEditingStep({ ...editingStep, caution: val })
                            }
                            placeholder="如：切记先拔梳子再吹孔"
                            placeholderTextColor={colors.inkMuted}
                          />

                          <Pressable
                            style={styles.toggleRow}
                            onPress={() =>
                              setEditingStep({
                                ...editingStep,
                                photoRequired: !editingStep.photoRequired,
                              })
                            }
                          >
                            <Ionicons
                              name={
                                editingStep.photoRequired
                                  ? 'checkbox'
                                  : 'square-outline'
                              }
                              size={18}
                              color={colors.primary}
                            />
                            <Text style={styles.toggleRowText}>
                              标记为「必拍照片打卡点」
                            </Text>
                          </Pressable>

                          {editingStep.photoRequired && (
                            <TextInput
                              style={styles.editorInput}
                              value={editingStep.photoPrompt}
                              onChangeText={(val) =>
                                setEditingStep({ ...editingStep, photoPrompt: val })
                              }
                              placeholder="拍照指引（如：拍下泳道顺序和蛋白胶全图）"
                              placeholderTextColor={colors.inkMuted}
                            />
                          )}

                          <View style={styles.addStepActions}>
                            <Pressable
                              style={styles.cancelSmallBtn}
                              onPress={() => setEditingStep(null)}
                            >
                              <Text style={styles.cancelSmallBtnText}>取消</Text>
                            </Pressable>
                            <Pressable
                              style={styles.confirmSmallBtn}
                              onPress={handleSaveStepEdit}
                            >
                              <Text style={styles.confirmSmallBtnText}>保存修改</Text>
                            </Pressable>
                          </View>
                        </View>
                      ) : (
                        <>
                          <Text style={styles.instructionText}>
                            {step.instruction}
                          </Text>

                          {step.caution ? (
                            <View style={styles.cautionBox}>
                              <Ionicons
                                name="alert-circle-outline"
                                size={15}
                                color={colors.amber}
                              />
                              <Text style={styles.cautionText}>
                                新手防坑：{step.caution}
                              </Text>
                            </View>
                          ) : null}

                          {step.photoRequired && step.photoPrompt ? (
                            <View style={styles.photoGuideBox}>
                              <Ionicons
                                name="camera-outline"
                                size={16}
                                color={colors.primaryDark}
                              />
                              <Text style={styles.photoGuideText}>
                                拍照指引：{step.photoPrompt}
                              </Text>
                            </View>
                          ) : null}

                          {/* P2-1 Step Embedded Countdown Timer */}
                          {(() => {
                            const detectedSec = detectStepDurationSeconds(step);
                            const runningTimer = timers.find(
                              (t) => t.stepId === step.id
                            );
                            const customDraft = customMinInputs[step.id] ?? '';

                            return (
                              <View style={styles.stepTimerCard}>
                                <View style={styles.stepTimerTop}>
                                  <View style={styles.stepTimerLabelRow}>
                                    <Ionicons
                                      name="timer-outline"
                                      size={15}
                                      color={colors.primaryDark}
                                    />
                                    <Text style={styles.stepTimerLabel}>
                                      步骤快捷倒计时
                                    </Text>
                                  </View>
                                  {runningTimer ? (
                                    <Text
                                      style={[
                                        styles.stepTimerLive,
                                        runningTimer.finished && {
                                          color: colors.amber,
                                        },
                                      ]}
                                    >
                                      {runningTimer.finished
                                        ? '⏰ 已到点'
                                        : formatCountdown(
                                            runningTimer.remainingSeconds
                                          )}
                                    </Text>
                                  ) : detectedSec ? (
                                    <Pressable
                                      style={styles.detectedTimerBtn}
                                      onPress={() =>
                                        startStepTimer(step, detectedSec)
                                      }
                                    >
                                      <Ionicons
                                        name="play"
                                        size={12}
                                        color="#FFFFFF"
                                      />
                                      <Text style={styles.detectedTimerText}>
                                        启动 {formatDurationLabel(detectedSec)}
                                      </Text>
                                    </Pressable>
                                  ) : null}
                                </View>

                                <View style={styles.timerQuickRow}>
                                  {[5, 10, 15, 30].map((m) => (
                                    <Pressable
                                      key={m}
                                      style={styles.timerQuickChip}
                                      onPress={() =>
                                        startStepTimer(step, m * 60)
                                      }
                                    >
                                      <Text style={styles.timerQuickText}>
                                        {m}分
                                      </Text>
                                    </Pressable>
                                  ))}
                                  <TextInput
                                    style={styles.customMinInput}
                                    value={customDraft}
                                    onChangeText={(val) =>
                                      setCustomMinInputs((prev) => ({
                                        ...prev,
                                        [step.id]: val.replace(/[^\d.]/g, ''),
                                      }))
                                    }
                                    placeholder="自定义分"
                                    placeholderTextColor={colors.inkMuted}
                                    keyboardType="decimal-pad"
                                  />
                                  <Pressable
                                    style={styles.customStartBtn}
                                    onPress={() => {
                                      const mins =
                                        Number.parseFloat(customDraft);
                                      if (Number.isFinite(mins) && mins > 0) {
                                        startStepTimer(
                                          step,
                                          Math.round(mins * 60)
                                        );
                                        setCustomMinInputs((prev) => ({
                                          ...prev,
                                          [step.id]: '',
                                        }));
                                      }
                                    }}
                                  >
                                    <Text style={styles.customStartText}>
                                      计时
                                    </Text>
                                  </Pressable>
                                </View>
                              </View>
                            );
                          })()}
                        </>
                      )}

                      {/* Quick Fragment / Voice Note Input */}
                      <View style={styles.inputSection}>
                        <View style={styles.inputLabelRow}>
                          <Text style={styles.inputLabel}>台前碎字 / 语音备注</Text>
                          <Pressable
                            style={[
                              styles.voiceBtn,
                              listeningStepId === step.id && styles.voiceBtnActive,
                            ]}
                            onPress={() => handleVoiceInput(step.id)}
                          >
                            <Ionicons
                              name={
                                listeningStepId === step.id ? 'mic' : 'mic-outline'
                              }
                              size={14}
                              color={
                                listeningStepId === step.id
                                  ? '#FFFFFF'
                                  : colors.primary
                              }
                            />
                            <Text
                              style={[
                                styles.voiceBtnText,
                                listeningStepId === step.id && { color: '#FFFFFF' },
                              ]}
                            >
                              {listeningStepId === step.id ? '正在听写...' : '语音速记'}
                            </Text>
                          </Pressable>
                        </View>

                        <TextInput
                          ref={(ref) => {
                            inputRefs.current[step.id] = ref;
                          }}
                          style={styles.noteInput}
                          placeholder="随手写几个词就行，例如：1泳道marker 2-5野生型 120V 40min..."
                          placeholderTextColor={colors.inkMuted}
                          value={noteDrafts[step.id] || ''}
                          onChangeText={(val) =>
                            setNoteDrafts((prev) => ({ ...prev, [step.id]: val }))
                          }
                          multiline
                        />

                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={styles.quickChipRow}
                        >
                          {QUICK_FRAGMENT_CHIPS.map((tag) => (
                            <Pressable
                              key={tag}
                              style={styles.quickChip}
                              onPress={() =>
                                setNoteDrafts((prev) => ({
                                  ...prev,
                                  [step.id]: prev[step.id]
                                    ? `${prev[step.id]}，${tag}`
                                    : tag,
                                }))
                              }
                            >
                              <Text style={styles.quickChipText}>+ {tag}</Text>
                            </Pressable>
                          ))}
                        </ScrollView>

                        <View style={styles.actionRow}>
                          <Pressable
                            style={({ pressed }) => [
                              styles.actionBtn,
                              styles.cameraBtn,
                              pressed && styles.pressed,
                            ]}
                            onPress={() => handleCapturePhoto(step, 'camera')}
                            disabled={isBusy}
                          >
                            <Ionicons name="camera" size={17} color="#FFFFFF" />
                            <Text style={styles.cameraBtnText}>拍照留档</Text>
                          </Pressable>

                          <Pressable
                            style={({ pressed }) => [
                              styles.actionBtn,
                              styles.secondaryActionBtn,
                              pressed && styles.pressed,
                            ]}
                            onPress={() => handleCapturePhoto(step, 'library')}
                            disabled={isBusy}
                          >
                            <Ionicons
                              name="image-outline"
                              size={17}
                              color={colors.primaryDark}
                            />
                            <Text style={styles.secondaryActionText}>相册选图</Text>
                          </Pressable>

                          <Pressable
                            style={({ pressed }) => [
                              styles.actionBtn,
                              styles.polishBtn,
                              pressed && styles.pressed,
                            ]}
                            onPress={() => handleSaveAndPolishNote(step)}
                            disabled={isBusy}
                          >
                            <Ionicons
                              name="sparkles-outline"
                              size={16}
                              color={colors.primaryDark}
                            />
                            <Text style={styles.polishBtnText}>保存润色</Text>
                          </Pressable>
                        </View>
                      </View>

                      {isBusy && (
                        <View style={styles.busyBanner}>
                          <ActivityIndicator size="small" color={colors.primary} />
                          <Text style={styles.busyText}>{busyMessage}</Text>
                        </View>
                      )}

                      {step.aiRefinedDescription ? (
                        <View style={styles.refinedBox}>
                          <View style={styles.refinedHeader}>
                            <Ionicons
                              name="sparkles"
                              size={14}
                              color={colors.primary}
                            />
                            <Text style={styles.refinedLabel}>AI 补全的规范记录</Text>
                          </View>
                          <Text style={styles.refinedText}>
                            {step.aiRefinedDescription}
                          </Text>
                        </View>
                      ) : null}

                      {step.rawNotes.length > 0 && (
                        <View style={styles.rawLogBox}>
                          <Text style={styles.rawLogTitle}>原始碎字留痕</Text>
                          {step.rawNotes.map((entry) => (
                            <Text key={entry.id} style={styles.rawLogItem}>
                              • [{formatShortTime(entry.createdAt)}] {entry.rawText}
                            </Text>
                          ))}
                        </View>
                      )}

                      {step.photos.length > 0 && (
                        <View style={styles.photoList}>
                          <Text style={styles.photoListTitle}>
                            已绑定到本步骤的照片（点图放大 / 质检排错）
                          </Text>
                          {step.photos.map((photo, idx) => {
                            const diag = photo.diagnosis;
                            const diagUi = diag ? diagnosisMeta(diag.assessment) : null;
                            const isDiagBusy = diagnosingPhotoId === photo.id;

                            return (
                              <View key={photo.id} style={styles.photoItemWrap}>
                                <Pressable
                                  style={({ pressed }) => [
                                    styles.photoItemCard,
                                    pressed && styles.pressed,
                                  ]}
                                  onPress={() =>
                                    setViewerPhoto({
                                      stepId: step.id,
                                      stepTitle: `第 ${step.order} 步 · ${step.title}`,
                                      photo,
                                    })
                                  }
                                >
                                  <Image
                                    source={{ uri: photo.uri }}
                                    style={styles.photoThumb}
                                  />
                                  <View style={styles.photoMeta}>
                                    <View style={styles.photoMetaTop}>
                                      <Text style={styles.photoIndex}>
                                        照片 {idx + 1}
                                      </Text>
                                      <Text style={styles.photoSourceBadge}>
                                        {captionSourceLabel(photo.captionSource)}
                                      </Text>
                                    </View>
                                    <Text style={styles.photoCaption} numberOfLines={3}>
                                      {photo.caption}
                                    </Text>
                                  </View>
                                </Pressable>

                                {/* P1-2 Inline Diagnosis Summary + Trigger */}
                                <View style={styles.photoDiagBar}>
                                  {diag && diagUi ? (
                                    <Pressable
                                      style={[
                                        styles.inlineDiagPill,
                                        {
                                          backgroundColor: diagUi.bg,
                                          borderColor: diagUi.border,
                                        },
                                      ]}
                                      onPress={() =>
                                        setViewerPhoto({
                                          stepId: step.id,
                                          stepTitle: `第 ${step.order} 步 · ${step.title}`,
                                          photo,
                                        })
                                      }
                                    >
                                      <Ionicons
                                        name={diagUi.icon}
                                        size={14}
                                        color={diagUi.color}
                                      />
                                      <Text
                                        style={[
                                          styles.inlineDiagText,
                                          { color: diagUi.color },
                                        ]}
                                        numberOfLines={2}
                                      >
                                        {diagUi.label}：{diag.summary}
                                      </Text>
                                    </Pressable>
                                  ) : (
                                    <Text style={styles.diagPromptHint}>
                                      看不出胶图/结果是否正常？
                                    </Text>
                                  )}

                                  <Pressable
                                    style={[
                                      styles.runDiagMiniBtn,
                                      isDiagBusy && styles.disabled,
                                    ]}
                                    onPress={() => handleDiagnosePhoto(step, photo)}
                                    disabled={isDiagBusy}
                                  >
                                    {isDiagBusy ? (
                                      <ActivityIndicator
                                        size="small"
                                        color={colors.primaryDark}
                                      />
                                    ) : (
                                      <>
                                        <Ionicons
                                          name="medkit-outline"
                                          size={13}
                                          color={colors.primaryDark}
                                        />
                                        <Text style={styles.runDiagMiniText}>
                                          {diag ? '重查' : 'AI 质检排错'}
                                        </Text>
                                      </>
                                    )}
                                  </Pressable>
                                </View>
                              </View>
                            );
                          })}
                        </View>
                      )}

                      <Pressable
                        style={[
                          styles.stepDoneToggleBtn,
                          step.completed && styles.stepDoneToggleBtnActive,
                        ]}
                        onPress={() => toggleStepCompleted(step.id)}
                      >
                        <Ionicons
                          name={
                            step.completed
                              ? 'checkmark-circle'
                              : 'checkmark-circle-outline'
                          }
                          size={18}
                          color={
                            step.completed ? colors.success : colors.inkSecondary
                          }
                        />
                        <Text
                          style={[
                            styles.stepDoneToggleText,
                            step.completed && { color: colors.success },
                          ]}
                        >
                          {step.completed
                            ? '本步骤已完成（点此取消）'
                            : '标记本步骤已完成'}
                        </Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              );
            })
          )}

          {/* Add / Insert Custom Step Form */}
          {addingStep ? (
            <View style={styles.addStepBox}>
              <Text style={styles.inputLabel}>
                {insertAfterStepId ? '在指定步骤下方插入新步骤' : '新增实验步骤'}
              </Text>
              <TextInput
                style={styles.editorInput}
                placeholder="步骤标题（如：超声破碎离心收上清）"
                placeholderTextColor={colors.inkMuted}
                value={newStepTitle}
                onChangeText={setNewStepTitle}
              />
              <TextInput
                style={[styles.editorInput, styles.editorMulti]}
                placeholder="操作说明（选填，可留空）"
                placeholderTextColor={colors.inkMuted}
                value={newStepInstruction}
                onChangeText={setNewStepInstruction}
                multiline
              />
              <Pressable
                style={styles.toggleRow}
                onPress={() => setNewStepPhotoRequired((v) => !v)}
              >
                <Ionicons
                  name={newStepPhotoRequired ? 'checkbox' : 'square-outline'}
                  size={18}
                  color={colors.primary}
                />
                <Text style={styles.toggleRowText}>设为「必拍照片打卡点」</Text>
              </Pressable>
              {newStepPhotoRequired && (
                <TextInput
                  style={styles.editorInput}
                  placeholder="拍照指引（选填）"
                  placeholderTextColor={colors.inkMuted}
                  value={newStepPhotoPrompt}
                  onChangeText={setNewStepPhotoPrompt}
                />
              )}
              <View style={styles.addStepActions}>
                <Pressable
                  style={styles.cancelSmallBtn}
                  onPress={() => {
                    setAddingStep(false);
                    setInsertAfterStepId(null);
                  }}
                >
                  <Text style={styles.cancelSmallBtnText}>取消</Text>
                </Pressable>
                <Pressable
                  style={styles.confirmSmallBtn}
                  onPress={handleConfirmAddStep}
                >
                  <Text style={styles.confirmSmallBtnText}>确认添加</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Pressable
              style={styles.addStepTrigger}
              onPress={() => handleOpenAddStep(null)}
            >
              <Ionicons name="add-circle-outline" size={18} color={colors.primary} />
              <Text style={styles.addStepTriggerText}>+ 新建一个实验步骤</Text>
            </Pressable>
          )}

          {/* Cancel / Abandon In-Progress Experiment without Archiving */}
          <Pressable
            style={({ pressed }) => [
              styles.cancelRunBtn,
              pressed && styles.pressed,
            ]}
            onPress={handleCancelRun}
          >
            <Ionicons name="close-circle-outline" size={17} color={colors.danger} />
            <Text style={styles.cancelRunText}>取消本次实验（放弃且不归档）</Text>
          </Pressable>
        </ScrollView>

        <PhotoViewerModal
          visible={Boolean(viewerPhoto)}
          photo={viewerPhoto?.photo ?? null}
          stepTitle={viewerPhoto?.stepTitle}
          editable
          diagnosing={
            Boolean(viewerPhoto && diagnosingPhotoId === viewerPhoto.photo.id)
          }
          onClose={() => setViewerPhoto(null)}
          onSaveCaption={handleSaveEditedCaption}
          onDeletePhoto={handleDeletePhoto}
          onRunDiagnosis={(photoId) => {
            if (!viewerPhoto) return;
            const targetStep = experiment.steps.find(
              (s) => s.id === viewerPhoto.stepId
            );
            const targetPhoto = targetStep?.photos.find((p) => p.id === photoId);
            if (targetStep && targetPhoto) {
              void handleDiagnosePhoto(targetStep, targetPhoto);
            }
          }}
        />

        <RecipeCalculatorModal
          visible={calculatorOpen}
          sops={sops}
          canSyncToExperiment
          onSyncToExperiment={handleSyncCalculatorToStep}
          onClose={() => setCalculatorOpen(false)}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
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
  headerStats: {
    fontSize: 11,
    color: colors.inkSecondary,
    marginTop: 1,
  },
  reorderToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radii.md,
  },
  calcHeaderBtn: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeTimersBar: {
    backgroundColor: '#EBF7F4',
    borderBottomWidth: 1,
    borderBottomColor: '#C5E6E0',
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    gap: 6,
  },
  activeTimerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: '#C5E6E0',
  },
  activeTimerRowDone: {
    backgroundColor: colors.amberSoft,
    borderColor: colors.amberBorder,
  },
  activeTimerInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  activeTimerTitle: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
  },
  activeTimerClock: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  timerCtrlBtn: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepTimerCard: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    padding: spacing.sm + 2,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  stepTimerTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  stepTimerLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  stepTimerLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
  },
  stepTimerLive: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.primaryDark,
  },
  detectedTimerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
  },
  detectedTimerText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  timerQuickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  timerQuickChip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: radii.sm,
  },
  timerQuickText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.inkSecondary,
  },
  customMinInput: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.sm,
    paddingHorizontal: 8,
    paddingVertical: 5,
    fontSize: 12,
    color: colors.ink,
  },
  customStartBtn: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.sm,
  },
  customStartText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  reorderToggleBtnActive: {
    backgroundColor: colors.primaryDark,
  },
  reorderToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  finishBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: radii.md,
  },
  finishBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  scrollContent: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl + 32,
    gap: spacing.md,
  },
  purposeCard: {
    backgroundColor: colors.primarySoft,
    borderRadius: radii.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#C5E6E0',
    gap: 6,
  },
  purposeTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  purposeTags: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  projectPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EEF2FF',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radii.sm,
  },
  projectPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#3730A3',
  },
  purposeTag: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  planSourceTag: {
    fontSize: 11,
    color: colors.inkSecondary,
  },
  purposeText: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.ink,
  },
  stepCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  stepCardExpanded: {
    borderColor: colors.primary,
  },
  stepCardDone: {
    backgroundColor: '#FAFDFB',
  },
  stepHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    gap: spacing.sm + 2,
  },
  checkbox: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  checkboxChecked: {
    backgroundColor: colors.success,
    borderColor: colors.success,
  },
  stepOrderNum: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
  },
  stepHeaderMain: {
    flex: 1,
    gap: 4,
  },
  stepTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
  },
  stepTitleDone: {
    color: colors.inkSecondary,
    textDecorationLine: 'line-through',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  checkpointBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  checkpointPending: {
    backgroundColor: colors.amberSoft,
    borderColor: colors.amberBorder,
  },
  checkpointDone: {
    backgroundColor: colors.successSoft,
    borderColor: colors.successBorder,
  },
  checkpointText: {
    fontSize: 11,
    fontWeight: '700',
  },
  noteCountBadge: {
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.pill,
  },
  noteCountText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  stepBody: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.sm + 2,
    gap: spacing.md,
  },
  stepManageBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  manageChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
  },
  manageDeleteChip: {
    backgroundColor: colors.dangerSoft,
    marginLeft: 'auto',
  },
  manageChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  inlineEditorCard: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.primary,
    gap: spacing.sm,
  },
  editorLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
  },
  editorInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 9,
    fontSize: 14,
    color: colors.ink,
  },
  editorMulti: {
    minHeight: 62,
    textAlignVertical: 'top',
  },
  instructionText: {
    fontSize: 14,
    lineHeight: 21,
    color: colors.ink,
  },
  cautionBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: colors.amberSoft,
    borderRadius: radii.sm,
    padding: spacing.sm + 2,
    borderWidth: 1,
    borderColor: colors.amberBorder,
  },
  cautionText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
    color: '#8C4D04',
  },
  photoGuideBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: colors.primarySoft,
    borderRadius: radii.sm,
    padding: spacing.sm + 2,
  },
  photoGuideText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  inputSection: {
    gap: spacing.sm,
  },
  inputLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  inputLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  voiceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.primarySoft,
  },
  voiceBtnActive: {
    backgroundColor: colors.danger,
  },
  voiceBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  noteInput: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    minHeight: 64,
    fontSize: 14,
    color: colors.ink,
    textAlignVertical: 'top',
  },
  quickChipRow: {
    gap: 6,
  },
  quickChip: {
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
  },
  quickChipText: {
    fontSize: 12,
    color: colors.inkSecondary,
    fontWeight: '600',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 12,
    borderRadius: radii.md,
  },
  cameraBtn: {
    backgroundColor: colors.primary,
  },
  cameraBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  secondaryActionBtn: {
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: '#C5E6E0',
  },
  secondaryActionText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  polishBtn: {
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  polishBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  busyBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primarySoft,
    padding: spacing.sm + 2,
    borderRadius: radii.sm,
  },
  busyText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  refinedBox: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    padding: spacing.md,
    borderLeftWidth: 3,
    borderLeftColor: colors.primary,
    gap: 4,
  },
  refinedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  refinedLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  refinedText: {
    fontSize: 13,
    lineHeight: 20,
    color: colors.ink,
  },
  rawLogBox: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radii.sm,
    padding: spacing.sm + 2,
    gap: 4,
  },
  rawLogTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.inkMuted,
  },
  rawLogItem: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.inkSecondary,
  },
  photoList: {
    gap: 8,
  },
  photoListTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.inkSecondary,
  },
  photoItemWrap: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  photoItemCard: {
    flexDirection: 'row',
    gap: spacing.sm + 2,
    padding: spacing.sm,
  },
  photoDiagBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: spacing.sm,
    paddingVertical: 7,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  inlineDiagPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: radii.sm,
    borderWidth: 1,
  },
  inlineDiagText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 16,
    fontWeight: '700',
  },
  diagPromptHint: {
    flex: 1,
    fontSize: 11,
    color: colors.inkMuted,
  },
  runDiagMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
  },
  runDiagMiniText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  photoThumb: {
    width: 74,
    height: 74,
    borderRadius: radii.sm,
    backgroundColor: '#0F1A1D',
  },
  photoMeta: {
    flex: 1,
    gap: 4,
    justifyContent: 'center',
  },
  photoMetaTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  photoIndex: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
  },
  photoSourceBadge: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.pill,
  },
  photoCaption: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.inkSecondary,
  },
  stepDoneToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceMuted,
  },
  stepDoneToggleBtnActive: {
    backgroundColor: colors.successSoft,
  },
  stepDoneToggleText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.inkSecondary,
  },
  addStepTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 14,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  addStepTriggerText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary,
  },
  cancelRunBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 13,
    borderRadius: radii.lg,
    backgroundColor: colors.dangerSoft,
    borderWidth: 1,
    borderColor: '#F3C0BD',
  },
  cancelRunText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.danger,
  },
  addStepBox: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.primary,
    gap: spacing.sm,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  toggleRowText: {
    fontSize: 13,
    color: colors.ink,
  },
  addStepActions: {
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
  cancelSmallBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  confirmSmallBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.sm,
    backgroundColor: colors.primary,
  },
  confirmSmallBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  disabled: {
    opacity: 0.6,
  },
  pressed: {
    opacity: 0.82,
  },
});
