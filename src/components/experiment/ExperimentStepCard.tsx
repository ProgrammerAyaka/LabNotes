import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { colors, radii, spacing } from '../../theme/colors';
import { ExperimentStep, StepPhoto } from '../../types/lab';
import { captionSourceLabel, formatShortTime } from '../../utils/format';
import {
  detectStepDurationSeconds,
  formatCountdown,
  formatDurationLabel,
} from '../../utils/timer';
import { LabImage } from '../LabImage';
import { diagnosisMeta } from '../PhotoViewerModal';
import { ScalePressable } from '../motion/ScalePressable';
import { ActiveTimer } from './ActiveTimerBar';
import { InlineStepEditor, StepEditDraft } from './StepEditForm';

const QUICK_FRAGMENT_CHIPS = [
  '正常完成',
  '1泳道Marker',
  '有轻微气泡',
  '参数略有调整',
  '已标记管号',
];

interface ExperimentStepCardProps {
  step: ExperimentStep;
  isExpanded: boolean;
  isBusy: boolean;
  busyMessage: string;
  isListening: boolean;
  diagnosingPhotoId: string | null;
  noteDraft: string;
  customMinDraft: string;
  runningTimer?: ActiveTimer;
  editingDraft: StepEditDraft | null;
  onRegisterInputRef: (ref: React.ComponentRef<typeof TextInput> | null) => void;
  onToggleExpand: () => void;
  onToggleCompleted: () => void;
  onStartEdit: () => void;
  onChangeEditDraft: (draft: StepEditDraft) => void;
  onCancelEdit: () => void;
  onSaveEdit: () => void;
  onInsertBelow: () => void;
  onDeleteStep: () => void;
  onStartTimer: (seconds: number) => void;
  onChangeCustomMin: (val: string) => void;
  onChangeNoteDraft: (val: string) => void;
  onAppendQuickChip: (tag: string) => void;
  onVoiceInput: () => void;
  onCapturePhoto: (source: 'camera' | 'library') => void;
  onSaveAndPolishNote: () => void;
  onOpenPhoto: (photo: StepPhoto) => void;
  onDiagnosePhoto: (photo: StepPhoto) => void;
}

export function ExperimentStepCard({
  step,
  isExpanded,
  isBusy,
  busyMessage,
  isListening,
  diagnosingPhotoId,
  noteDraft,
  customMinDraft,
  runningTimer,
  editingDraft,
  onRegisterInputRef,
  onToggleExpand,
  onToggleCompleted,
  onStartEdit,
  onChangeEditDraft,
  onCancelEdit,
  onSaveEdit,
  onInsertBelow,
  onDeleteStep,
  onStartTimer,
  onChangeCustomMin,
  onChangeNoteDraft,
  onAppendQuickChip,
  onVoiceInput,
  onCapturePhoto,
  onSaveAndPolishNote,
  onOpenPhoto,
  onDiagnosePhoto,
}: ExperimentStepCardProps) {
  const isEditingThis = Boolean(editingDraft && editingDraft.stepId === step.id);
  const hasPhoto = step.photos.length > 0;
  const detectedSec = detectStepDurationSeconds(step);

  return (
    <View
      style={[
        styles.stepCard,
        step.completed && styles.stepCardDone,
        isExpanded && styles.stepCardExpanded,
      ]}
    >
      {/* Step Header Row */}
      <View style={styles.stepHeader}>
        <Pressable
          style={[styles.checkbox, step.completed && styles.checkboxChecked]}
          onPress={onToggleCompleted}
          hitSlop={8}
        >
          {step.completed ? (
            <Ionicons name="checkmark" size={16} color="#FFFFFF" />
          ) : (
            <Text style={styles.stepOrderNum}>{step.order}</Text>
          )}
        </Pressable>

        <Pressable style={styles.stepHeaderMain} onPress={onToggleExpand}>
          <Text style={[styles.stepTitle, step.completed && styles.stepTitleDone]}>
            {step.title}
          </Text>

          <View style={styles.badgeRow}>
            {step.photoRequired && (
              <View
                style={[
                  styles.checkpointBadge,
                  hasPhoto ? styles.checkpointDone : styles.checkpointPending,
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
                  {hasPhoto ? `必拍已留档 (${step.photos.length})` : '必拍打卡点'}
                </Text>
              </View>
            )}
            {!step.photoRequired && hasPhoto && (
              <View style={[styles.checkpointBadge, styles.checkpointDone]}>
                <Ionicons name="images" size={12} color={colors.success} />
                <Text style={[styles.checkpointText, { color: colors.success }]}>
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

        <Pressable onPress={onToggleExpand} hitSlop={10}>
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
              onPress={isEditingThis ? onCancelEdit : onStartEdit}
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

            <Pressable style={styles.manageChip} onPress={onInsertBelow}>
              <Ionicons
                name="add-outline"
                size={15}
                color={colors.primaryDark}
              />
              <Text style={styles.manageChipText}>下方插入</Text>
            </Pressable>

            <Pressable
              style={[styles.manageChip, styles.manageDeleteChip]}
              onPress={onDeleteStep}
            >
              <Ionicons name="trash-outline" size={14} color={colors.danger} />
              <Text style={[styles.manageChipText, { color: colors.danger }]}>
                删除此步
              </Text>
            </Pressable>
          </View>

          {/* Inline Step Editor or Read-Only Details */}
          {isEditingThis && editingDraft ? (
            <InlineStepEditor
              draft={editingDraft}
              onChange={onChangeEditDraft}
              onCancel={onCancelEdit}
              onSave={onSaveEdit}
            />
          ) : (
            <>
              <Text style={styles.instructionText}>{step.instruction}</Text>

              {step.caution ? (
                <View style={styles.cautionBox}>
                  <Ionicons
                    name="alert-circle-outline"
                    size={15}
                    color={colors.amber}
                  />
                  <Text style={styles.cautionText}>新手防坑：{step.caution}</Text>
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

              {/* Embedded Countdown Timer */}
              <View style={styles.stepTimerCard}>
                <View style={styles.stepTimerTop}>
                  <View style={styles.stepTimerLabelRow}>
                    <Ionicons
                      name="timer-outline"
                      size={15}
                      color={colors.primaryDark}
                    />
                    <Text style={styles.stepTimerLabel}>步骤快捷倒计时</Text>
                  </View>
                  {runningTimer ? (
                    <Text
                      style={[
                        styles.stepTimerLive,
                        runningTimer.finished && { color: colors.amber },
                      ]}
                    >
                      {runningTimer.finished
                        ? '⏰ 已到点'
                        : formatCountdown(runningTimer.remainingSeconds)}
                    </Text>
                  ) : detectedSec ? (
                    <Pressable
                      style={styles.detectedTimerBtn}
                      onPress={() => onStartTimer(detectedSec)}
                    >
                      <Ionicons name="play" size={12} color="#FFFFFF" />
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
                      onPress={() => onStartTimer(m * 60)}
                    >
                      <Text style={styles.timerQuickText}>{m}分</Text>
                    </Pressable>
                  ))}
                  <TextInput
                    style={styles.customMinInput}
                    value={customMinDraft}
                    onChangeText={(val) =>
                      onChangeCustomMin(val.replace(/[^\d.]/g, ''))
                    }
                    placeholder="自定义分"
                    placeholderTextColor={colors.inkMuted}
                    keyboardType="decimal-pad"
                  />
                  <Pressable
                    style={styles.customStartBtn}
                    onPress={() => {
                      const mins = Number.parseFloat(customMinDraft);
                      if (Number.isFinite(mins) && mins > 0) {
                        onStartTimer(Math.round(mins * 60));
                        onChangeCustomMin('');
                      }
                    }}
                  >
                    <Text style={styles.customStartText}>计时</Text>
                  </Pressable>
                </View>
              </View>
            </>
          )}

          {/* Quick Fragment / Voice Note Input */}
          <View style={styles.inputSection}>
            <View style={styles.inputLabelRow}>
              <Text style={styles.inputLabel}>台前碎字 / 语音备注</Text>
              <Pressable
                style={[styles.voiceBtn, isListening && styles.voiceBtnActive]}
                onPress={onVoiceInput}
              >
                <Ionicons
                  name={isListening ? 'mic' : 'mic-outline'}
                  size={14}
                  color={isListening ? '#FFFFFF' : colors.primary}
                />
                <Text
                  style={[
                    styles.voiceBtnText,
                    isListening && { color: '#FFFFFF' },
                  ]}
                >
                  {isListening ? '正在听写...' : '语音速记'}
                </Text>
              </Pressable>
            </View>

            <TextInput
              ref={onRegisterInputRef}
              style={styles.noteInput}
              placeholder="随手写几个词就行，例如：1泳道marker 2-5野生型 120V 40min..."
              placeholderTextColor={colors.inkMuted}
              value={noteDraft}
              onChangeText={onChangeNoteDraft}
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
                  onPress={() => onAppendQuickChip(tag)}
                >
                  <Text style={styles.quickChipText}>+ {tag}</Text>
                </Pressable>
              ))}
            </ScrollView>

            <View style={styles.actionRow}>
              <ScalePressable
                style={[styles.actionBtn, styles.cameraBtn]}
                onPress={() => onCapturePhoto('camera')}
                disabled={isBusy}
              >
                <Ionicons name="camera" size={17} color="#FFFFFF" />
                <Text style={styles.cameraBtnText}>拍照留档</Text>
              </ScalePressable>

              <ScalePressable
                style={[styles.actionBtn, styles.secondaryActionBtn]}
                onPress={() => onCapturePhoto('library')}
                disabled={isBusy}
              >
                <Ionicons
                  name="images-outline"
                  size={17}
                  color={colors.primaryDark}
                />
                <Text style={styles.secondaryActionText}>相册多选</Text>
              </ScalePressable>

              <ScalePressable
                style={[styles.actionBtn, styles.polishBtn]}
                onPress={onSaveAndPolishNote}
                disabled={isBusy}
              >
                <Ionicons
                  name="sparkles-outline"
                  size={16}
                  color={colors.primaryDark}
                />
                <Text style={styles.polishBtnText}>保存润色</Text>
              </ScalePressable>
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
                <Ionicons name="sparkles" size={14} color={colors.primary} />
                <Text style={styles.refinedLabel}>AI 补全的规范记录</Text>
              </View>
              <Text style={styles.refinedText}>{step.aiRefinedDescription}</Text>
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
                      onPress={() => onOpenPhoto(photo)}
                    >
                      <LabImage
                        source={{ uri: photo.uri }}
                        style={styles.photoThumb}
                      />
                      <View style={styles.photoMeta}>
                        <View style={styles.photoMetaTop}>
                          <Text style={styles.photoIndex}>照片 {idx + 1}</Text>
                          <Text style={styles.photoSourceBadge}>
                            {captionSourceLabel(photo.captionSource)}
                          </Text>
                        </View>
                        <Text style={styles.photoCaption} numberOfLines={3}>
                          {photo.caption}
                        </Text>
                      </View>
                    </Pressable>

                    {/* Inline Diagnosis Summary + Trigger */}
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
                          onPress={() => onOpenPhoto(photo)}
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
                        onPress={() => onDiagnosePhoto(photo)}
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

          <ScalePressable
            style={[
              styles.stepDoneToggleBtn,
              step.completed && styles.stepDoneToggleBtnActive,
            ]}
            onPress={onToggleCompleted}
          >
            <Ionicons
              name={
                step.completed ? 'checkmark-circle' : 'checkmark-circle-outline'
              }
              size={18}
              color={step.completed ? colors.success : colors.inkSecondary}
            />
            <Text
              style={[
                styles.stepDoneToggleText,
                step.completed && { color: colors.success },
              ]}
            >
              {step.completed ? '本步骤已完成（点此取消）' : '标记本步骤已完成'}
            </Text>
          </ScalePressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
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
  disabled: {
    opacity: 0.6,
  },
  pressed: {
    opacity: 0.82,
  },
});
