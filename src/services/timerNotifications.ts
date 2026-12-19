import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

export const TIMER_NOTIFICATION_CHANNEL_ID = 'labnotes-timers';

let initialized = false;
let webAudioCtx: AudioContext | null = null;

function getWebAudioContext(): AudioContext | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  if (webAudioCtx) return webAudioCtx;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    webAudioCtx = new AudioCtx();
    return webAudioCtx;
  } catch {
    return null;
  }
}

/**
 * 在用户点击「开始计时」的手势上下文中提前解锁 Web AudioContext，
 * 确保倒计时到点时在 iOS Safari / Android Chrome 上能够顺利发声。
 */
export function primeWebTimerAudio(): void {
  const ctx = getWebAudioContext();
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
}

/**
 * 使用 Web Audio API 合成温和清脆的三连实验提示音（无需外部音频文件）。
 */
export function playWebTimerChime(): void {
  const ctx = getWebAudioContext();
  if (!ctx) return;

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const notes = [880, 1046.5, 1318.5]; // A5 -> C6 -> E6
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.22);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.22);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.22 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.22 + 0.2);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.22);
      osc.stop(now + idx * 0.22 + 0.21);
    });
  } catch {
    // ignore audio playback errors
  }
}

/**
 * Web / PWA 倒计时结束提醒：声音 + Android 震动 + 浏览器/PWA 系统通知。
 */
export async function fireWebTimerFinishedAlert(params: {
  stepOrder: number;
  stepTitle: string;
  experimentTitle?: string;
}): Promise<void> {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;

  playWebTimerChime();

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([260, 120, 260, 120, 260]);
    }
  } catch {
    // ignore vibration errors
  }

  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
    return;
  }

  const title = `⏱ 实验倒计时结束 · 第 ${params.stepOrder} 步`;
  const body = `「${params.stepTitle}」${
    params.experimentTitle ? `（${params.experimentTitle}）` : ''
  }已到点，请及时回到实验台操作或拍照留档。`;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          icon: '/icons/icon-192.png',
          badge: '/icons/icon-192.png',
          tag: `labnotes-timer-${params.stepOrder}`,
        });
        return;
      }
    }
    new Notification(title, { body, icon: '/icons/icon-192.png' });
  } catch {
    // ignore notification failure on restricted browsers
  }
}

/**
 * 初始化实验倒计时通知通道与前台展示策略。
 * - Android 渠道使用 HIGH 级别 + 震动 + 锁屏可见，确保后台/锁屏弹出横幅并震动；
 * - 使用默认通知音且 bypassDnd = false，严格跟随系统声音与静音/勿扰模式（不会像闹钟一样穿透静音响铃）。
 */
export async function initTimerNotifications(): Promise<void> {
  if (Platform.OS === 'web' || initialized) return;
  initialized = true;

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });

  if (Platform.OS === 'android') {
    try {
      await Notifications.setNotificationChannelAsync(
        TIMER_NOTIFICATION_CHANNEL_ID,
        {
          name: '实验倒计时提醒',
          description: '实验步骤离心、孵育、电泳等倒计时结束提醒（跟随系统音量与静音设置）',
          importance: Notifications.AndroidImportance.HIGH,
          enableVibrate: true,
          vibrationPattern: [0, 400, 200, 400],
          bypassDnd: false,
          lockscreenVisibility:
            Notifications.AndroidNotificationVisibility.PUBLIC,
          lightColor: '#17253C',
        }
      );
    } catch (error) {
      console.warn('[LabNotes] Failed to configure notification channel:', error);
    }
  }
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined' || typeof Notification === 'undefined') {
      return false;
    }
    if (Notification.permission === 'granted') return true;
    if (Notification.permission === 'denied') return false;
    try {
      const perm = await Notification.requestPermission();
      return perm === 'granted';
    } catch {
      return false;
    }
  }
  await initTimerNotifications();

  try {
    const existing = await Notifications.getPermissionsAsync();
    if (existing.granted) return true;
    const requested = await Notifications.requestPermissionsAsync();
    return Boolean(requested.granted);
  } catch (error) {
    console.warn('[LabNotes] Notification permission check failed:', error);
    return false;
  }
}

export async function scheduleTimerNotification(params: {
  experimentId: string;
  experimentTitle: string;
  stepId: string;
  stepOrder: number;
  stepTitle: string;
  endsAt: number;
}): Promise<string | undefined> {
  if (Platform.OS === 'web') return undefined;

  const granted = await ensureNotificationPermission();
  if (!granted) return undefined;

  const triggerDate = new Date(Math.max(Date.now() + 1000, params.endsAt));

  try {
    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title: `⏱ 实验倒计时结束 · 第 ${params.stepOrder} 步`,
        body: `「${params.stepTitle}」（${params.experimentTitle}）已到点，请及时回到实验台操作或拍照留档。`,
        sound: 'default',
        priority: Notifications.AndroidNotificationPriority.HIGH,
        data: {
          experimentId: params.experimentId,
          stepId: params.stepId,
        },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: triggerDate,
        channelId:
          Platform.OS === 'android' ? TIMER_NOTIFICATION_CHANNEL_ID : undefined,
      },
    });
    return id;
  } catch (error) {
    console.warn('[LabNotes] Failed to schedule timer notification:', error);
    return undefined;
  }
}

export async function cancelTimerNotification(
  notificationId?: string
): Promise<void> {
  if (Platform.OS === 'web' || !notificationId) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(notificationId);
  } catch (error) {
    console.warn('[LabNotes] Failed to cancel timer notification:', error);
  }
}
