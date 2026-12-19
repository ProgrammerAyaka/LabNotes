import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { ActiveTimerBar } from '../components/experiment/ActiveTimerBar';
import { ExperimentStepCard } from '../components/experiment/ExperimentStepCard';
import {
  AddStepFormCard,
  StepEditDraft,
} from '../components/experiment/StepEditForm';
import { ScalePressable } from '../components/motion/ScalePressable';
import { PhotoViewerModal } from '../components/PhotoViewerModal';
import { RecipeCalculatorModal } from '../components/RecipeCalculatorModal';
import { StepReorderList } from '../components/StepReorderList';
import { useTimers } from '../context/TimerContext';
import { useHardwareBack } from '../hooks/useHardwareBack';
import {
  diagnoseResultPhoto,
  generatePhotoCaption,
  generateStructuredReport,
  refineStepDescription,
} from '../services/aiClient';
import {
  deletePhotoFilesIfUnreferenced,
  processAndPersistPhoto,
} from '../services/imageManager';
import { pickWebImages } from '../services/webCameraPicker';
import { createId, readPhotoBase64 } from '../storage/storage';
import { colors, radii, spacing } from '../theme/colors';
import { configureSmoothLayoutTransition, motion } from '../theme/motion';
import {
  AISettings,
  Experiment,
  ExperimentStep,
  LabProject,
  PersonalSop,
  StepPhoto,
} from '../types/lab';
import { confirmAction, showNotice } from '../utils/confirm';

interface ExperimentRunScreenProps {
  experiment: Experiment;
  allExperiments: Experiment[];
  projects: LabProject[];
  sops: PersonalSop[];
  settings: AISettings;
  onUpdateExperiment: (updated: Experiment) => void;
  onArchiveComplete: (archived: Experiment) => void;
  onCancelExperiment: (experimentId: string) => void;
  onBack: () => void;
}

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

function renumberSteps(steps: ExperimentStep[]): ExperimentStep[] {
  return steps.map((s, idx) => ({ ...s, order: idx + 1 }));
}

export function ExperimentRunScreen({
  experiment,
  allExperiments,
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
  const {
    getTimersForExperiment,
    startTimer,
    togglePauseTimer,
    dismissTimer,
  } = useTimers();
  const timers = getTimersForExperiment(experiment.id);
  const [customMinInputs, setCustomMinInputs] = useState<Record<string, string>>({});
  const [calculatorOpen, setCalculatorOpen] = useState(false);

  // 适配系统级返回：优先关闭步骤编辑 / 新增表单 / 排序模式，否则返回上一页
  useHardwareBack(() => {
    if (editingStep) {
      setEditingStep(null);
      return true;
    }
    if (addingStep) {
      setAddingStep(false);
      setInsertAfterStepId(null);
      return true;
    }
    if (reorderMode) {
      setReorderMode(false);
      return true;
    }
    onBack();
    return true;
  });

  const startStepTimer = (step: ExperimentStep, totalSeconds: number) => {
    void startTimer({
      experimentId: experiment.id,
      experimentTitle: experiment.title,
      step,
      totalSeconds,
    });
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
  const progressRatio =
    experiment.steps.length > 0 ? doneCount / experiment.steps.length : 0;
  const progressAnim = useRef(new Animated.Value(progressRatio)).current;

  useEffect(() => {
    Animated.timing(progressAnim, {
      toValue: progressRatio,
      duration: motion.progressBarMs,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [progressRatio, progressAnim]);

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
    configureSmoothLayoutTransition();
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
    const updatedExperiment: Experiment = {
      ...experiment,
      updatedAt: new Date().toISOString(),
      steps: renumberSteps(remaining),
    };
    onUpdateExperiment(updatedExperiment);
    const removedPhotoUris = step.photos.map((p) => p.uri);
    if (removedPhotoUris.length > 0) {
      const nextAll = allExperiments.map((e) =>
        e.id === experiment.id ? updatedExperiment : e
      );
      void deletePhotoFilesIfUnreferenced(removedPhotoUris, nextAll);
    }
    if (expandedStepId === step.id) {
      setExpandedStepId(remaining[0]?.id ?? null);
    }
    if (editingStep?.stepId === step.id) {
      setEditingStep(null);
    }
  };

  const handleOpenAddStep = (afterStepId: string | null) => {
    configureSmoothLayoutTransition();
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
      let pickedAssets: Array<{
        uri: string;
        base64?: string | null;
        mimeType?: string | null;
        width?: number;
        height?: number;
      }> = [];

      if (Platform.OS === 'web') {
        const webAssets = await pickWebImages(source, {
          multiple: source === 'library',
          maxCount: 10,
        });
        pickedAssets = webAssets.map((a) => ({
          uri: a.uri,
          mimeType: a.mimeType,
        }));
      } else {
        if (source === 'camera') {
          const perm = await ImagePicker.requestCameraPermissionsAsync();
          if (!perm.granted) {
            showNotice('需要相机权限', '请在系统设置中允许 LabNotes 访问相机后再拍照。');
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
                selectionLimit: 10,
              });

        if (result.canceled || !result.assets || result.assets.length === 0) {
          return;
        }
        pickedAssets = result.assets.filter((a) => Boolean(a.uri));
      }

      if (pickedAssets.length === 0) {
        return;
      }

      const draftNote = (noteDrafts[step.id] || '').trim();
      const total = pickedAssets.length;

      setBusyStepId(step.id);

      let workingSteps = experiment.steps;
      let workingStep = step;
      let draftNoteSaved = false;
      const fallbackReasons: string[] = [];

      for (let i = 0; i < total; i += 1) {
        const asset = pickedAssets[i];
        setBusyMessage(
          total > 1
            ? `正在处理第 ${i + 1}/${total} 张照片并生成 AI 图注...`
            : '正在绑定照片并由 AI 生成规范图注...'
        );

        const processed = await processAndPersistPhoto(asset.uri, {
          fallbackBase64: asset.base64,
          mimeType: asset.mimeType,
          width: asset.width,
          height: asset.height,
          needBase64: true,
        });

        const captionResult = await generatePhotoCaption(
          { ...experiment, steps: workingSteps },
          workingStep,
          draftNote,
          processed.base64,
          processed.mimeType,
          settings
        );

        const now = new Date().toISOString();
        const newPhoto: StepPhoto = {
          id: createId('photo'),
          uri: processed.uri,
          createdAt: now,
          userNote: draftNote || undefined,
          caption: captionResult.caption,
          captionSource: captionResult.source,
        };

        const shouldAppendNote = Boolean(draftNote && !draftNoteSaved);
        if (shouldAppendNote) {
          draftNoteSaved = true;
        }

        workingSteps = workingSteps.map((s) => {
          if (s.id !== step.id) return s;
          const nextRawNotes = shouldAppendNote
            ? [...s.rawNotes, { id: createId('note'), rawText: draftNote, createdAt: now }]
            : s.rawNotes;
          const updated: ExperimentStep = {
            ...s,
            rawNotes: nextRawNotes,
            photos: [...s.photos, newPhoto],
            aiRefinedDescription:
              captionResult.refinedStepNote || s.aiRefinedDescription,
          };
          workingStep = updated;
          return updated;
        });

        commitSteps(workingSteps);

        if (captionResult.fallbackReason) {
          fallbackReasons.push(captionResult.fallbackReason);
        }
      }

      if (draftNote) {
        setNoteDrafts((prev) => ({ ...prev, [step.id]: '' }));
      }

      if (fallbackReasons.length > 0) {
        showNotice(
          '图注生成提示',
          fallbackReasons.length === 1
            ? fallbackReasons[0]
            : `共 ${total} 张照片已保存，其中 ${fallbackReasons.length} 张触发降级：${fallbackReasons[0]}`
        );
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
          recognition.onerror = () => setListeningStepId(null);
          recognition.onend = () => setListeningStepId(null);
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
    const removedUri = viewerPhoto.photo.uri;
    const nextSteps = experiment.steps.map((s) => {
      if (s.id !== viewerPhoto.stepId) return s;
      return {
        ...s,
        photos: s.photos.filter((p) => p.id !== photoId),
      };
    });
    const updatedExperiment: Experiment = {
      ...experiment,
      updatedAt: new Date().toISOString(),
      steps: renumberSteps(nextSteps),
    };
    onUpdateExperiment(updatedExperiment);
    const nextAll = allExperiments.map((e) =>
      e.id === experiment.id ? updatedExperiment : e
    );
    void deletePhotoFilesIfUnreferenced([removedUri], nextAll);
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
          <ScalePressable
            style={[styles.finishBtn, finishing && styles.disabled]}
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
          </ScalePressable>
        </View>

        {/* Smooth Animated Experiment Progress Bar */}
        <View style={styles.progressTrack}>
          <Animated.View
            style={[
              styles.progressFill,
              {
                width: progressAnim.interpolate({
                  inputRange: [0, 1],
                  outputRange: ['0%', '100%'],
                }),
              },
            ]}
          />
        </View>

        {/* Sticky Active Timers Bar */}
        <ActiveTimerBar
          timers={timers}
          onPressTimer={(t) => setExpandedStepId(t.stepId)}
          onTogglePause={(stepId) => void togglePauseTimer(stepId)}
          onDismiss={(stepId) => void dismissTimer(stepId)}
        />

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
            experiment.steps.map((step) => (
              <ExperimentStepCard
                key={step.id}
                step={step}
                isExpanded={expandedStepId === step.id}
                isBusy={busyStepId === step.id}
                busyMessage={busyMessage}
                isListening={listeningStepId === step.id}
                diagnosingPhotoId={diagnosingPhotoId}
                noteDraft={noteDrafts[step.id] || ''}
                customMinDraft={customMinInputs[step.id] ?? ''}
                runningTimer={timers.find((t) => t.stepId === step.id)}
                editingDraft={editingStep}
                onRegisterInputRef={(ref) => {
                  inputRefs.current[step.id] = ref;
                }}
                onToggleExpand={() => {
                  configureSmoothLayoutTransition();
                  setExpandedStepId(expandedStepId === step.id ? null : step.id);
                }}
                onToggleCompleted={() => toggleStepCompleted(step.id)}
                onStartEdit={() => handleStartEditStep(step)}
                onChangeEditDraft={setEditingStep}
                onCancelEdit={() => {
                  configureSmoothLayoutTransition();
                  setEditingStep(null);
                }}
                onSaveEdit={handleSaveStepEdit}
                onInsertBelow={() => handleOpenAddStep(step.id)}
                onDeleteStep={() => void handleDeleteStep(step)}
                onStartTimer={(seconds) => startStepTimer(step, seconds)}
                onChangeCustomMin={(val) =>
                  setCustomMinInputs((prev) => ({ ...prev, [step.id]: val }))
                }
                onChangeNoteDraft={(val) =>
                  setNoteDrafts((prev) => ({ ...prev, [step.id]: val }))
                }
                onAppendQuickChip={(tag) =>
                  setNoteDrafts((prev) => ({
                    ...prev,
                    [step.id]: prev[step.id] ? `${prev[step.id]}，${tag}` : tag,
                  }))
                }
                onVoiceInput={() => handleVoiceInput(step.id)}
                onCapturePhoto={(source) => void handleCapturePhoto(step, source)}
                onSaveAndPolishNote={() => void handleSaveAndPolishNote(step)}
                onOpenPhoto={(photo) =>
                  setViewerPhoto({
                    stepId: step.id,
                    stepTitle: `第 ${step.order} 步 · ${step.title}`,
                    photo,
                  })
                }
                onDiagnosePhoto={(photo) => void handleDiagnosePhoto(step, photo)}
              />
            ))
          )}

          {/* Add / Insert Custom Step Form */}
          {addingStep ? (
            <AddStepFormCard
              isInsert={Boolean(insertAfterStepId)}
              title={newStepTitle}
              instruction={newStepInstruction}
              photoRequired={newStepPhotoRequired}
              photoPrompt={newStepPhotoPrompt}
              onChangeTitle={setNewStepTitle}
              onChangeInstruction={setNewStepInstruction}
              onTogglePhotoRequired={() => setNewStepPhotoRequired((v) => !v)}
              onChangePhotoPrompt={setNewStepPhotoPrompt}
              onCancel={() => {
                setAddingStep(false);
                setInsertAfterStepId(null);
              }}
              onConfirm={handleConfirmAddStep}
            />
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
  reorderToggleBtnActive: {
    backgroundColor: colors.primaryDark,
  },
  reorderToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  calcHeaderBtn: {
    width: 34,
    height: 34,
    borderRadius: radii.md,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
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
  progressTrack: {
    height: 3,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
  },
  progressFill: {
    height: 3,
    backgroundColor: colors.primary,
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
  disabled: {
    opacity: 0.6,
  },
  pressed: {
    opacity: 0.82,
  },
});
