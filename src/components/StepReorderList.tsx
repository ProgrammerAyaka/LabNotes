import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useRef, useState } from 'react';
import {
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { colors, radii, spacing } from '../theme/colors';
import { ExperimentStep } from '../types/lab';

const ROW_HEIGHT = 72;
const ROW_GAP = 8;
const ITEM_STRIDE = ROW_HEIGHT + ROW_GAP;

interface StepReorderListProps {
  steps: ExperimentStep[];
  onReorder: (nextSteps: ExperimentStep[]) => void;
  onDeleteStep: (step: ExperimentStep) => void;
  onDragActiveChange?: (dragging: boolean) => void;
}

function reorderArray<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (fromIndex === toIndex) return items;
  const copy = [...items];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}

function renumberSteps(steps: ExperimentStep[]): ExperimentStep[] {
  return steps.map((step, idx) => ({ ...step, order: idx + 1 }));
}

export function StepReorderList({
  steps,
  onReorder,
  onDeleteStep,
  onDragActiveChange,
}: StepReorderListProps) {
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [dragDy, setDragDy] = useState(0);

  const stepsRef = useRef(steps);
  stepsRef.current = steps;

  const hoverIndexRef = useRef<number | null>(null);
  hoverIndexRef.current = hoverIndex;

  const commitMove = (fromIdx: number, toIdx: number) => {
    const current = stepsRef.current;
    if (
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= current.length ||
      toIdx >= current.length ||
      fromIdx === toIdx
    ) {
      return;
    }
    const next = renumberSteps(reorderArray(current, fromIdx, toIdx));
    onReorder(next);
  };

  return (
    <View style={styles.wrapper}>
      <View style={styles.tipBar}>
        <Ionicons name="swap-vertical-outline" size={16} color={colors.primaryDark} />
        <Text style={styles.tipText}>
          按住左侧「≡」上下拖动调整顺序，或直接点右侧 ↑↓ 微调 / 删除不需要的步骤
        </Text>
      </View>

      <View style={styles.list}>
        {steps.map((step, index) => (
          <DraggableStepRow
            key={step.id}
            step={step}
            index={index}
            total={steps.length}
            draggingIndex={draggingIndex}
            hoverIndex={hoverIndex}
            dragDy={dragDy}
            onDragStart={(idx) => {
              setDraggingIndex(idx);
              setHoverIndex(idx);
              setDragDy(0);
              onDragActiveChange?.(true);
            }}
            onDragMove={(idx, dy) => {
              setDragDy(dy);
              const offset = Math.round(dy / ITEM_STRIDE);
              const target = Math.max(
                0,
                Math.min(stepsRef.current.length - 1, idx + offset)
              );
              setHoverIndex(target);
            }}
            onDragEnd={(idx) => {
              const target = hoverIndexRef.current;
              setDraggingIndex(null);
              setHoverIndex(null);
              setDragDy(0);
              onDragActiveChange?.(false);
              if (target !== null && target !== idx) {
                commitMove(idx, target);
              }
            }}
            onMoveUp={() => commitMove(index, index - 1)}
            onMoveDown={() => commitMove(index, index + 1)}
            onDelete={() => onDeleteStep(step)}
          />
        ))}
      </View>
    </View>
  );
}

interface DraggableStepRowProps {
  step: ExperimentStep;
  index: number;
  total: number;
  draggingIndex: number | null;
  hoverIndex: number | null;
  dragDy: number;
  onDragStart: (index: number) => void;
  onDragMove: (index: number, dy: number) => void;
  onDragEnd: (index: number) => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDelete: () => void;
}

function DraggableStepRow({
  step,
  index,
  total,
  draggingIndex,
  hoverIndex,
  dragDy,
  onDragStart,
  onDragMove,
  onDragEnd,
  onMoveUp,
  onMoveDown,
  onDelete,
}: DraggableStepRowProps) {
  const indexRef = useRef(index);
  indexRef.current = index;

  const callbacksRef = useRef({ onDragStart, onDragMove, onDragEnd });
  callbacksRef.current = { onDragStart, onDragMove, onDragEnd };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          callbacksRef.current.onDragStart(indexRef.current);
        },
        onPanResponderMove: (_evt, gestureState) => {
          callbacksRef.current.onDragMove(indexRef.current, gestureState.dy);
        },
        onPanResponderRelease: () => {
          callbacksRef.current.onDragEnd(indexRef.current);
        },
        onPanResponderTerminate: () => {
          callbacksRef.current.onDragEnd(indexRef.current);
        },
      }),
    []
  );

  const isDragging = draggingIndex === index;

  // 计算其它行在拖动过程中的视觉让位偏移
  let shiftY = 0;
  if (draggingIndex !== null && hoverIndex !== null && !isDragging) {
    if (draggingIndex < hoverIndex && index > draggingIndex && index <= hoverIndex) {
      shiftY = -ITEM_STRIDE;
    } else if (
      draggingIndex > hoverIndex &&
      index >= hoverIndex &&
      index < draggingIndex
    ) {
      shiftY = ITEM_STRIDE;
    }
  }

  return (
    <View
      style={[
        styles.row,
        isDragging && styles.rowDragging,
        {
          transform: [{ translateY: isDragging ? dragDy : shiftY }],
          zIndex: isDragging ? 99 : 1,
        },
      ]}
    >
      {/* Drag Handle */}
      <View {...panResponder.panHandlers} style={styles.dragHandle}>
        <Ionicons
          name="reorder-three"
          size={24}
          color={isDragging ? colors.primary : colors.inkMuted}
        />
      </View>

      <View style={styles.orderBadge}>
        <Text style={styles.orderText}>{index + 1}</Text>
      </View>

      <View style={styles.rowCenter}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {step.title}
        </Text>
        <Text style={styles.rowSub} numberOfLines={1}>
          {step.photoRequired ? '📷 必拍 · ' : ''}
          {step.photos.length > 0 ? `${step.photos.length}图 · ` : ''}
          {step.rawNotes.length > 0 ? `${step.rawNotes.length}条备注` : step.instruction}
        </Text>
      </View>

      <View style={styles.rowActions}>
        <Pressable
          style={[styles.iconBtn, index === 0 && styles.iconBtnDisabled]}
          onPress={onMoveUp}
          disabled={index === 0}
          hitSlop={4}
        >
          <Ionicons
            name="arrow-up"
            size={16}
            color={index === 0 ? colors.borderStrong : colors.inkSecondary}
          />
        </Pressable>
        <Pressable
          style={[styles.iconBtn, index === total - 1 && styles.iconBtnDisabled]}
          onPress={onMoveDown}
          disabled={index === total - 1}
          hitSlop={4}
        >
          <Ionicons
            name="arrow-down"
            size={16}
            color={index === total - 1 ? colors.borderStrong : colors.inkSecondary}
          />
        </Pressable>
        <Pressable
          style={[styles.iconBtn, styles.deleteIconBtn]}
          onPress={onDelete}
          hitSlop={4}
        >
          <Ionicons name="trash-outline" size={16} color={colors.danger} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: spacing.sm,
  },
  tipBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderRadius: radii.md,
  },
  tipText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  list: {
    gap: ROW_GAP,
  },
  row: {
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingRight: spacing.sm,
    gap: 8,
  },
  rowDragging: {
    borderColor: colors.primary,
    backgroundColor: '#F3FBF9',
    elevation: 6,
    shadowColor: '#0D7A6F',
    shadowOpacity: 0.2,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  dragHandle: {
    width: 40,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    borderRightWidth: 1,
    borderRightColor: colors.border,
  },
  orderBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orderText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  rowCenter: {
    flex: 1,
    gap: 3,
  },
  rowTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
  },
  rowSub: {
    fontSize: 11,
    color: colors.inkMuted,
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconBtn: {
    width: 30,
    height: 30,
    borderRadius: radii.sm,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnDisabled: {
    opacity: 0.45,
  },
  deleteIconBtn: {
    backgroundColor: colors.dangerSoft,
  },
});
