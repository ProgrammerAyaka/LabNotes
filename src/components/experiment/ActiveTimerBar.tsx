import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, radii, spacing } from '../../theme/colors';
import { formatCountdown } from '../../utils/timer';

export interface ActiveTimer {
  experimentId?: string;
  experimentTitle?: string;
  stepId: string;
  stepOrder: number;
  stepTitle: string;
  totalSeconds: number;
  remainingSeconds: number;
  endsAt: number;
  paused: boolean;
  finished: boolean;
  notificationId?: string;
}

interface ActiveTimerBarProps {
  timers: ActiveTimer[];
  onPressTimer: (timer: ActiveTimer) => void;
  onTogglePause: (stepId: string) => void;
  onDismiss: (stepId: string) => void;
  showExperimentTitle?: boolean;
}

export function ActiveTimerBar({
  timers,
  onPressTimer,
  onTogglePause,
  onDismiss,
  showExperimentTitle = false,
}: ActiveTimerBarProps) {
  if (timers.length === 0) return null;

  return (
    <View style={styles.activeTimersBar}>
      {timers.map((t) => (
        <View
          key={`${t.experimentId ?? 'local'}_${t.stepId}`}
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
            onPress={() => onPressTimer(t)}
          >
            <Text style={styles.activeTimerTitle} numberOfLines={1}>
              {showExperimentTitle && t.experimentTitle
                ? `${t.experimentTitle} · 第${t.stepOrder}步`
                : `第${t.stepOrder}步 · ${t.stepTitle}`}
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
              onPress={() => onTogglePause(t.stepId)}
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
            onPress={() => onDismiss(t.stepId)}
            hitSlop={6}
          >
            <Ionicons name="close" size={14} color={colors.inkSecondary} />
          </Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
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
});
