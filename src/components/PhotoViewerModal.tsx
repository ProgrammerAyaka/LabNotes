import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { LabImage } from './LabImage';
import { colors, radii, spacing } from '../theme/colors';
import { PhotoDiagnosis, StepPhoto } from '../types/lab';
import { captionSourceLabel, formatDateTime } from '../utils/format';

interface PhotoViewerModalProps {
  visible: boolean;
  photo: StepPhoto | null;
  stepTitle?: string;
  editable?: boolean;
  diagnosing?: boolean;
  onClose: () => void;
  onSaveCaption?: (photoId: string, newCaption: string) => void;
  onDeletePhoto?: (photoId: string) => void;
  onRunDiagnosis?: (photoId: string) => void;
}

export function diagnosisMeta(assessment: PhotoDiagnosis['assessment']): {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  bg: string;
  border: string;
} {
  switch (assessment) {
    case 'normal':
      return {
        label: '结果正常',
        icon: 'checkmark-circle',
        color: colors.success,
        bg: colors.successSoft,
        border: colors.successBorder,
      };
    case 'issue':
      return {
        label: '检测到异常',
        icon: 'alert-circle',
        color: colors.danger,
        bg: colors.dangerSoft,
        border: '#F3C0BD',
      };
    case 'warning':
    default:
      return {
        label: '需留意细节',
        icon: 'warning',
        color: colors.amber,
        bg: colors.amberSoft,
        border: colors.amberBorder,
      };
  }
}

export function PhotoViewerModal({
  visible,
  photo,
  stepTitle,
  editable = false,
  diagnosing = false,
  onClose,
  onSaveCaption,
  onDeletePhoto,
  onRunDiagnosis,
}: PhotoViewerModalProps) {
  const [editing, setEditing] = useState(false);
  const [draftCaption, setDraftCaption] = useState('');

  useEffect(() => {
    if (photo) {
      setDraftCaption(photo.caption);
      setEditing(false);
    }
  }, [photo]);

  if (!photo) return null;

  const handleSave = () => {
    if (onSaveCaption && draftCaption.trim()) {
      onSaveCaption(photo.id, draftCaption.trim());
    }
    setEditing(false);
  };

  const diag = photo.diagnosis;
  const diagUi = diag ? diagnosisMeta(diag.assessment) : null;

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      onRequestClose={() => (editing ? setEditing(false) : onClose())}
    >
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerMeta}>
              <Text style={styles.headerTitle} numberOfLines={1}>
                {stepTitle || '实验照片详情'}
              </Text>
              <Text style={styles.headerSub}>
                {formatDateTime(photo.createdAt)} · {captionSourceLabel(photo.captionSource)}
              </Text>
            </View>
            <Pressable style={styles.closeBtn} onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={22} color={colors.ink} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.content}>
            <LabImage
              source={{ uri: photo.uri }}
              style={styles.fullImage}
              resizeMode="contain"
            />

            {/* Caption Box */}
            <View style={styles.captionBox}>
              <View style={styles.captionHeader}>
                <Text style={styles.captionLabel}>规范图注</Text>
                {editable && !editing && (
                  <Pressable onPress={() => setEditing(true)} style={styles.inlineBtn}>
                    <Ionicons name="create-outline" size={15} color={colors.primary} />
                    <Text style={styles.inlineBtnText}>修改图注</Text>
                  </Pressable>
                )}
              </View>

              {editing ? (
                <View style={styles.editBlock}>
                  <TextInput
                    style={styles.captionInput}
                    value={draftCaption}
                    onChangeText={setDraftCaption}
                    multiline
                    placeholder="输入更准确的泳道、样品或现象描述..."
                    placeholderTextColor={colors.inkMuted}
                  />
                  <View style={styles.editActions}>
                    <Pressable
                      style={[styles.smallBtn, styles.cancelBtn]}
                      onPress={() => {
                        setDraftCaption(photo.caption);
                        setEditing(false);
                      }}
                    >
                      <Text style={styles.cancelBtnText}>取消</Text>
                    </Pressable>
                    <Pressable
                      style={[styles.smallBtn, styles.saveBtn]}
                      onPress={handleSave}
                    >
                      <Text style={styles.saveBtnText}>保存图注</Text>
                    </Pressable>
                  </View>
                </View>
              ) : (
                <Text style={styles.captionText}>{photo.caption}</Text>
              )}

              {photo.userNote ? (
                <View style={styles.rawNoteRow}>
                  <Text style={styles.rawNoteLabel}>拍摄时碎字备注：</Text>
                  <Text style={styles.rawNoteValue}>{photo.userNote}</Text>
                </View>
              ) : null}
            </View>

            {/* P1-2: AI Quality Check & Troubleshooting Card */}
            <View style={styles.diagSection}>
              <View style={styles.diagHeaderRow}>
                <View style={styles.diagTitleRow}>
                  <Ionicons name="medkit-outline" size={16} color={colors.primaryDark} />
                  <Text style={styles.captionLabel}>AI 结果质检与排错诊断</Text>
                </View>
                {onRunDiagnosis && (
                  <Pressable
                    style={[styles.diagBtn, diagnosing && { opacity: 0.65 }]}
                    onPress={() => onRunDiagnosis(photo.id)}
                    disabled={diagnosing}
                  >
                    {diagnosing ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <>
                        <Ionicons name="sparkles" size={13} color="#FFFFFF" />
                        <Text style={styles.diagBtnText}>
                          {diag ? '重新诊断' : '开始质检排错'}
                        </Text>
                      </>
                    )}
                  </Pressable>
                )}
              </View>

              {diagnosing && (
                <View style={styles.diagBusyRow}>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text style={styles.diagBusyText}>
                    AI 正在分析图像特征（条带形态、背景、异常迹象）并生成排错建议...
                  </Text>
                </View>
              )}

              {diag && diagUi ? (
                <View
                  style={[
                    styles.diagCard,
                    { backgroundColor: diagUi.bg, borderColor: diagUi.border },
                  ]}
                >
                  <View style={styles.diagBadgeRow}>
                    <Ionicons name={diagUi.icon} size={16} color={diagUi.color} />
                    <Text style={[styles.diagStatusText, { color: diagUi.color }]}>
                      {diagUi.label}
                    </Text>
                    <Text style={styles.diagSourceTag}>
                      {diag.source === 'vision'
                        ? 'AI 视觉诊断'
                        : diag.source === 'context'
                        ? '上下文诊断'
                        : '演示参考'}
                    </Text>
                  </View>

                  <Text style={styles.diagSummary}>{diag.summary}</Text>

                  <View style={styles.diagListBlock}>
                    <Text style={styles.diagSubTitle}>图像特征观察</Text>
                    {diag.observations.map((item, idx) => (
                      <Text key={`obs_${idx}`} style={styles.diagItem}>
                        • {item}
                      </Text>
                    ))}
                  </View>

                  <View style={styles.diagListBlock}>
                    <Text style={styles.diagSubTitle}>可能原因排查</Text>
                    {diag.possibleCauses.map((item, idx) => (
                      <Text key={`cause_${idx}`} style={styles.diagItem}>
                        • {item}
                      </Text>
                    ))}
                  </View>

                  <View style={styles.diagListBlock}>
                    <Text style={styles.diagSubTitle}>下次改进与调整建议</Text>
                    {diag.suggestions.map((item, idx) => (
                      <Text key={`sug_${idx}`} style={styles.diagItem}>
                        • {item}
                      </Text>
                    ))}
                  </View>
                </View>
              ) : (
                !diagnosing && (
                  <Text style={styles.diagEmptyHint}>
                    拍完蛋白胶、核酸胶、细胞或菌落平板后，点击「开始质检排错」，AI 会分析条带拖尾/弥散/空白等异常原因并给出调整方案。
                  </Text>
                )
              )}
            </View>

            {editable && onDeletePhoto ? (
              <Pressable
                style={styles.deleteBtn}
                onPress={() => {
                  onDeletePhoto(photo.id);
                  onClose();
                }}
              >
                <Ionicons name="trash-outline" size={16} color={colors.danger} />
                <Text style={styles.deleteBtnText}>删除此照片</Text>
              </Pressable>
            ) : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(13, 24, 28, 0.72)',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  sheet: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    maxHeight: '92%',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerMeta: {
    flex: 1,
    paddingRight: spacing.sm,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
  },
  headerSub: {
    fontSize: 12,
    color: colors.inkMuted,
    marginTop: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  fullImage: {
    width: '100%',
    height: 240,
    borderRadius: radii.md,
    backgroundColor: '#0F1A1D',
  },
  captionBox: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  captionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  captionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  inlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  inlineBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary,
  },
  captionText: {
    fontSize: 14,
    lineHeight: 21,
    color: colors.ink,
  },
  editBlock: {
    gap: spacing.sm,
  },
  captionInput: {
    backgroundColor: colors.surface,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.primary,
    padding: spacing.sm,
    minHeight: 72,
    fontSize: 14,
    color: colors.ink,
    textAlignVertical: 'top',
  },
  editActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
  },
  smallBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radii.sm,
  },
  cancelBtn: {
    backgroundColor: colors.surfaceMuted,
  },
  cancelBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  saveBtn: {
    backgroundColor: colors.primary,
  },
  saveBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  rawNoteRow: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
    gap: 2,
  },
  rawNoteLabel: {
    fontSize: 12,
    color: colors.inkMuted,
  },
  rawNoteValue: {
    fontSize: 13,
    color: colors.inkSecondary,
  },
  diagSection: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  diagHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  diagTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  diagBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
  },
  diagBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  diagBusyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4,
  },
  diagBusyText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: colors.primaryDark,
  },
  diagCard: {
    borderRadius: radii.md,
    padding: spacing.md,
    borderWidth: 1,
    gap: spacing.sm,
  },
  diagBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  diagStatusText: {
    fontSize: 13,
    fontWeight: '800',
  },
  diagSourceTag: {
    marginLeft: 'auto',
    fontSize: 10,
    fontWeight: '700',
    color: colors.inkSecondary,
    backgroundColor: 'rgba(255,255,255,0.75)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.pill,
  },
  diagSummary: {
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 19,
    color: colors.ink,
  },
  diagListBlock: {
    gap: 3,
  },
  diagSubTitle: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.inkSecondary,
  },
  diagItem: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.ink,
  },
  diagEmptyHint: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.inkMuted,
  },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: colors.dangerSoft,
  },
  deleteBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.danger,
  },
});
