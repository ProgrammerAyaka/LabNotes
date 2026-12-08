import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { colors, radii, spacing } from '../theme/colors';
import { LabProject } from '../types/lab';

interface ProjectModalProps {
  visible: boolean;
  editingProject?: LabProject | null;
  onClose: () => void;
  onSubmit: (name: string, description: string) => void;
}

export function ProjectModal({
  visible,
  editingProject,
  onClose,
  onSubmit,
}: ProjectModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (visible) {
      setName(editingProject?.name ?? '');
      setDescription(editingProject?.description ?? '');
    }
  }, [visible, editingProject]);

  const handleSave = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onSubmit(trimmed, description.trim());
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.card}>
          <View style={styles.header}>
            <Text style={styles.title}>
              {editingProject ? '编辑实验项目' : '新建实验项目'}
            </Text>
            <Pressable style={styles.closeBtn} onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={20} color={colors.ink} />
            </Pressable>
          </View>

          <Text style={styles.hint}>
            用大项目把连续几天的实验串起来（如「MMP9 表达纯化」），方便随时回看昨天做到哪一步、接下来做什么。
          </Text>

          <View style={styles.field}>
            <Text style={styles.label}>项目名称 *</Text>
            <TextInput
              style={styles.input}
              placeholder="例如：MMP9 表达纯化"
              placeholderTextColor={colors.inkMuted}
              value={name}
              onChangeText={setName}
              autoFocus
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>项目目标 / 背景说明（选填）</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              placeholder="例如：大肠杆菌 BL21 诱导表达带 His 标签的 MMP9，经镍柱纯化后跑胶验证纯度"
              placeholderTextColor={colors.inkMuted}
              value={description}
              onChangeText={setDescription}
              multiline
            />
          </View>

          <View style={styles.actions}>
            <Pressable style={styles.cancelBtn} onPress={onClose}>
              <Text style={styles.cancelText}>取消</Text>
            </Pressable>
            <Pressable
              style={[styles.saveBtn, !name.trim() && styles.disabled]}
              onPress={handleSave}
              disabled={!name.trim()}
            >
              <Text style={styles.saveText}>
                {editingProject ? '保存修改' : '创建项目'}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(13, 24, 28, 0.58)',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: spacing.lg,
    gap: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.ink,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.inkSecondary,
  },
  field: {
    gap: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
    fontSize: 14,
    color: colors.ink,
  },
  textArea: {
    minHeight: 74,
    textAlignVertical: 'top',
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
    marginTop: 4,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceMuted,
  },
  cancelText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.inkSecondary,
  },
  saveBtn: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
  },
  saveText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  disabled: {
    opacity: 0.5,
  },
});
