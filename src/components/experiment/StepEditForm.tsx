import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { colors, radii, spacing } from '../../theme/colors';

export interface StepEditDraft {
  stepId: string;
  title: string;
  instruction: string;
  caution: string;
  photoRequired: boolean;
  photoPrompt: string;
}

interface InlineStepEditorProps {
  draft: StepEditDraft;
  onChange: (next: StepEditDraft) => void;
  onCancel: () => void;
  onSave: () => void;
}

export function InlineStepEditor({
  draft,
  onChange,
  onCancel,
  onSave,
}: InlineStepEditorProps) {
  return (
    <View style={styles.inlineEditorCard}>
      <Text style={styles.editorLabel}>步骤标题</Text>
      <TextInput
        style={styles.editorInput}
        value={draft.title}
        onChangeText={(val) => onChange({ ...draft, title: val })}
        placeholder="步骤短标题"
        placeholderTextColor={colors.inkMuted}
      />

      <Text style={styles.editorLabel}>具体操作说明</Text>
      <TextInput
        style={[styles.editorInput, styles.editorMulti]}
        value={draft.instruction}
        onChangeText={(val) => onChange({ ...draft, instruction: val })}
        placeholder="修改成实验室真实操作流程..."
        placeholderTextColor={colors.inkMuted}
        multiline
      />

      <Text style={styles.editorLabel}>防坑提醒（选填）</Text>
      <TextInput
        style={styles.editorInput}
        value={draft.caution}
        onChangeText={(val) => onChange({ ...draft, caution: val })}
        placeholder="如：切记先拔梳子再吹孔"
        placeholderTextColor={colors.inkMuted}
      />

      <Pressable
        style={styles.toggleRow}
        onPress={() => onChange({ ...draft, photoRequired: !draft.photoRequired })}
      >
        <Ionicons
          name={draft.photoRequired ? 'checkbox' : 'square-outline'}
          size={18}
          color={colors.primary}
        />
        <Text style={styles.toggleRowText}>标记为「必拍照片打卡点」</Text>
      </Pressable>

      {draft.photoRequired && (
        <TextInput
          style={styles.editorInput}
          value={draft.photoPrompt}
          onChangeText={(val) => onChange({ ...draft, photoPrompt: val })}
          placeholder="拍照指引（如：拍下泳道顺序和蛋白胶全图）"
          placeholderTextColor={colors.inkMuted}
        />
      )}

      <View style={styles.actionsRow}>
        <Pressable style={styles.cancelSmallBtn} onPress={onCancel}>
          <Text style={styles.cancelSmallBtnText}>取消</Text>
        </Pressable>
        <Pressable style={styles.confirmSmallBtn} onPress={onSave}>
          <Text style={styles.confirmSmallBtnText}>保存修改</Text>
        </Pressable>
      </View>
    </View>
  );
}

interface AddStepFormCardProps {
  isInsert: boolean;
  title: string;
  instruction: string;
  photoRequired: boolean;
  photoPrompt: string;
  onChangeTitle: (val: string) => void;
  onChangeInstruction: (val: string) => void;
  onTogglePhotoRequired: () => void;
  onChangePhotoPrompt: (val: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
}

export function AddStepFormCard({
  isInsert,
  title,
  instruction,
  photoRequired,
  photoPrompt,
  onChangeTitle,
  onChangeInstruction,
  onTogglePhotoRequired,
  onChangePhotoPrompt,
  onCancel,
  onConfirm,
}: AddStepFormCardProps) {
  return (
    <View style={styles.addStepBox}>
      <Text style={styles.sectionTitle}>
        {isInsert ? '在指定步骤下方插入新步骤' : '新增实验步骤'}
      </Text>
      <TextInput
        style={styles.editorInput}
        placeholder="步骤标题（如：超声破碎离心收上清）"
        placeholderTextColor={colors.inkMuted}
        value={title}
        onChangeText={onChangeTitle}
      />
      <TextInput
        style={[styles.editorInput, styles.editorMulti]}
        placeholder="操作说明（选填，可留空）"
        placeholderTextColor={colors.inkMuted}
        value={instruction}
        onChangeText={onChangeInstruction}
        multiline
      />
      <Pressable style={styles.toggleRow} onPress={onTogglePhotoRequired}>
        <Ionicons
          name={photoRequired ? 'checkbox' : 'square-outline'}
          size={18}
          color={colors.primary}
        />
        <Text style={styles.toggleRowText}>设为「必拍照片打卡点」</Text>
      </Pressable>
      {photoRequired && (
        <TextInput
          style={styles.editorInput}
          placeholder="拍照指引（选填）"
          placeholderTextColor={colors.inkMuted}
          value={photoPrompt}
          onChangeText={onChangePhotoPrompt}
        />
      )}
      <View style={styles.actionsRow}>
        <Pressable style={styles.cancelSmallBtn} onPress={onCancel}>
          <Text style={styles.cancelSmallBtnText}>取消</Text>
        </Pressable>
        <Pressable style={styles.confirmSmallBtn} onPress={onConfirm}>
          <Text style={styles.confirmSmallBtnText}>确认添加</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  inlineEditorCard: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.primary,
    gap: spacing.sm,
  },
  addStepBox: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.primary,
    gap: spacing.sm,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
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
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  toggleRowText: {
    fontSize: 13,
    color: colors.ink,
  },
  actionsRow: {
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
});
