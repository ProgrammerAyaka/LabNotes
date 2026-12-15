import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

export const TIMER_NOTIFICATION_CHANNEL_ID = 'labnotes-timers';

let initialized = false;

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
  if (Platform.OS === 'web') return false;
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
