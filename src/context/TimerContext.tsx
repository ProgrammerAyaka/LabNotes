import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { AppState, Platform, Vibration } from 'react-native';

import { ActiveTimer } from '../components/experiment/ActiveTimerBar';
import {
  cancelTimerNotification,
  ensureNotificationPermission,
  fireWebTimerFinishedAlert,
  initTimerNotifications,
  primeWebTimerAudio,
  scheduleTimerNotification,
} from '../services/timerNotifications';
import { ExperimentStep } from '../types/lab';
import { showNotice } from '../utils/confirm';

const ACTIVE_TIMERS_KEY = '@labnotes/active_timers_v1';

interface StartTimerPayload {
  experimentId: string;
  experimentTitle: string;
  step: ExperimentStep;
  totalSeconds: number;
}

interface TimerContextValue {
  timers: ActiveTimer[];
  startTimer: (payload: StartTimerPayload) => Promise<void>;
  togglePauseTimer: (stepId: string) => Promise<void>;
  dismissTimer: (stepId: string) => Promise<void>;
  clearTimersForExperiment: (experimentId: string) => Promise<void>;
  getTimersForExperiment: (experimentId: string) => ActiveTimer[];
}

const TimerContext = createContext<TimerContextValue | null>(null);

interface TimerProviderProps {
  children: React.ReactNode;
  onOpenExperimentFromNotification?: (experimentId: string) => void;
}

export function TimerProvider({
  children,
  onOpenExperimentFromNotification,
}: TimerProviderProps) {
  const [timers, setTimers] = useState<ActiveTimer[]>([]);
  const timersRef = useRef<ActiveTimer[]>([]);
  const alertedRef = useRef<Set<string>>(new Set());
  const openHandlerRef = useRef(onOpenExperimentFromNotification);
  openHandlerRef.current = onOpenExperimentFromNotification;

  const updateTimers = useCallback(
    (updater: (prev: ActiveTimer[]) => ActiveTimer[]) => {
      setTimers((prev) => {
        const next = updater(prev);
        timersRef.current = next;
        void AsyncStorage.setItem(ACTIVE_TIMERS_KEY, JSON.stringify(next)).catch(
          () => {}
        );
        return next;
      });
    },
    []
  );

  // 初始化通知通道 + 恢复持久化倒计时 + 监听点击通知跳转
  useEffect(() => {
    void initTimerNotifications();

    let mounted = true;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(ACTIVE_TIMERS_KEY);
        if (!raw || !mounted) return;
        const parsed = JSON.parse(raw) as ActiveTimer[];
        if (!Array.isArray(parsed)) return;

        const now = Date.now();
        const hydrated = parsed.map((t) => {
          if (t.paused || t.finished) return t;
          const left = Math.max(0, Math.ceil((t.endsAt - now) / 1000));
          if (left <= 0) {
            alertedRef.current.add(t.stepId);
            return { ...t, remainingSeconds: 0, finished: true };
          }
          return { ...t, remainingSeconds: left };
        });

        timersRef.current = hydrated;
        setTimers(hydrated);
      } catch (error) {
        console.warn('[LabNotes] Failed to restore timers:', error);
      }
    })();

    if (Platform.OS === 'web') {
      return () => {
        mounted = false;
      };
    }

    const responseSub = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        const expId = response.notification.request.content.data?.experimentId;
        if (typeof expId === 'string' && expId) {
          openHandlerRef.current?.(expId);
        }
      }
    );

    return () => {
      mounted = false;
      responseSub.remove();
    };
  }, []);

  const hasRunning = timers.some((t) => !t.paused && !t.finished);

  // 基于 wall-clock endsAt 刷新剩余秒数；前台到点时震动并提示，后台/锁屏由系统通知横幅接管
  useEffect(() => {
    if (!hasRunning) return;

    const tick = () => {
      const now = Date.now();
      const newlyFinished: ActiveTimer[] = [];

      updateTimers((prev) =>
        prev.map((t) => {
          if (t.paused || t.finished) return t;
          const left = Math.max(0, Math.ceil((t.endsAt - now) / 1000));
          if (left <= 0) {
            if (!alertedRef.current.has(t.stepId)) {
              alertedRef.current.add(t.stepId);
              newlyFinished.push({ ...t, remainingSeconds: 0, finished: true });
            }
            return { ...t, remainingSeconds: 0, finished: true };
          }
          return { ...t, remainingSeconds: left };
        })
      );

      if (newlyFinished.length > 0) {
        const first = newlyFinished[0];
        if (Platform.OS === 'web') {
          void fireWebTimerFinishedAlert({
            stepOrder: first.stepOrder,
            stepTitle: first.stepTitle,
            experimentTitle: first.experimentTitle,
          });
        } else if (AppState.currentState === 'active') {
          Vibration.vibrate([0, 400, 200, 400]);
          showNotice(
            '⏱ 实验倒计时已结束',
            `第 ${first.stepOrder} 步「${first.stepTitle}」计时到点！请及时回到实验台操作或拍照留档。`
          );
        }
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
  }, [hasRunning, updateTimers]);

  const startTimer = useCallback(
    async ({ experimentId, experimentTitle, step, totalSeconds }: StartTimerPayload) => {
      if (totalSeconds <= 0) return;

      if (Platform.OS === 'web') {
        primeWebTimerAudio();
        void ensureNotificationPermission();
      }

      const existing = timersRef.current.find((t) => t.stepId === step.id);
      if (existing?.notificationId) {
        await cancelTimerNotification(existing.notificationId);
      }

      alertedRef.current.delete(step.id);
      const now = Date.now();
      const endsAt = now + totalSeconds * 1000;

      const notificationId = await scheduleTimerNotification({
        experimentId,
        experimentTitle,
        stepId: step.id,
        stepOrder: step.order,
        stepTitle: step.title,
        endsAt,
      });

      const nextTimer: ActiveTimer = {
        experimentId,
        experimentTitle,
        stepId: step.id,
        stepOrder: step.order,
        stepTitle: step.title,
        totalSeconds,
        remainingSeconds: totalSeconds,
        endsAt,
        paused: false,
        finished: false,
        notificationId,
      };

      updateTimers((prev) => [
        nextTimer,
        ...prev.filter((t) => t.stepId !== step.id),
      ]);
    },
    [updateTimers]
  );

  const togglePauseTimer = useCallback(
    async (stepId: string) => {
      const target = timersRef.current.find((t) => t.stepId === stepId);
      if (!target || target.finished) return;

      const now = Date.now();

      if (target.paused) {
        // 恢复计时：重新预约系统通知
        const endsAt = now + target.remainingSeconds * 1000;
        const notificationId = await scheduleTimerNotification({
          experimentId: target.experimentId ?? '',
          experimentTitle: target.experimentTitle ?? '实验记录',
          stepId: target.stepId,
          stepOrder: target.stepOrder,
          stepTitle: target.stepTitle,
          endsAt,
        });

        updateTimers((prev) =>
          prev.map((t) =>
            t.stepId === stepId
              ? { ...t, paused: false, endsAt, notificationId }
              : t
          )
        );
      } else {
        // 暂停计时：取消已预约系统通知
        if (target.notificationId) {
          await cancelTimerNotification(target.notificationId);
        }
        const left = Math.max(0, Math.ceil((target.endsAt - now) / 1000));
        updateTimers((prev) =>
          prev.map((t) =>
            t.stepId === stepId
              ? { ...t, paused: true, remainingSeconds: left, notificationId: undefined }
              : t
          )
        );
      }
    },
    [updateTimers]
  );

  const dismissTimer = useCallback(
    async (stepId: string) => {
      const target = timersRef.current.find((t) => t.stepId === stepId);
      if (target?.notificationId) {
        await cancelTimerNotification(target.notificationId);
      }
      alertedRef.current.delete(stepId);
      updateTimers((prev) => prev.filter((t) => t.stepId !== stepId));
    },
    [updateTimers]
  );

  const clearTimersForExperiment = useCallback(
    async (experimentId: string) => {
      const matching = timersRef.current.filter(
        (t) => t.experimentId === experimentId
      );
      await Promise.all(
        matching.map((t) => cancelTimerNotification(t.notificationId))
      );
      matching.forEach((t) => alertedRef.current.delete(t.stepId));
      updateTimers((prev) => prev.filter((t) => t.experimentId !== experimentId));
    },
    [updateTimers]
  );

  const getTimersForExperiment = useCallback(
    (experimentId: string) =>
      timers.filter((t) => t.experimentId === experimentId),
    [timers]
  );

  return (
    <TimerContext.Provider
      value={{
        timers,
        startTimer,
        togglePauseTimer,
        dismissTimer,
        clearTimersForExperiment,
        getTimersForExperiment,
      }}
    >
      {children}
    </TimerContext.Provider>
  );
}

export function useTimers(): TimerContextValue {
  const ctx = useContext(TimerContext);
  if (!ctx) {
    throw new Error('useTimers must be used inside TimerProvider');
  }
  return ctx;
}
