import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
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

import {
  copySopPasscode,
  shareSopAsDualMarkdown,
  shareSopAsJsonFile,
  shareSopPasscodeNative,
} from '../services/sopShare';
import { colors, radii, spacing } from '../theme/colors';
import { PersonalSop } from '../types/lab';
import { showNotice } from '../utils/confirm';

interface ShareSopModalProps {
  visible: boolean;
  sop: PersonalSop | null;
  onClose: () => void;
}

export function ShareSopModal({ visible, sop, onClose }: ShareSopModalProps) {
  const [sharedBy, setSharedBy] = useState('');
  const [sharedNote, setSharedNote] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  if (!sop) return null;

  const runAction = async (
    key: string,
    fn: () => Promise<{ ok: boolean; message: string }>
  ) => {
    setBusyAction(key);
    try {
      const res = await fn();
      if (res.ok && res.message) {
        showNotice('分享已就绪', res.message);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      showNotice('分享失败', msg);
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerMeta}>
              <Text style={styles.title}>分享 SOP 给同学 / 实验室</Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {sop.name}（v{sop.version} · 全程 0 Token 无损导入）
              </Text>
            </View>
            <Pressable style={styles.closeBtn} onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={20} color={colors.ink} />
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={styles.body}
            keyboardShouldPersistTaps="handled"
          >
            {/* Optional Sharer Attribution */}
            <View style={styles.metaBox}>
              <Text style={styles.fieldLabel}>分享署名 / 备注（选填，会显示在对方导入的 SOP 里）</Text>
              <TextInput
                style={styles.input}
                value={sharedBy}
                onChangeText={setSharedBy}
                placeholder="署名（如：林同学 / 课题组）"
                placeholderTextColor={colors.inkMuted}
              />
              <TextInput
                style={styles.input}
                value={sharedNote}
                onChangeText={setSharedNote}
                placeholder="一句话备注（如：10%胶实测通过，脱色换两次液最清澈）"
                placeholderTextColor={colors.inkMuted}
              />
            </View>

            {/* Option 1: Dual-Mode .md File via System Share */}
            <Pressable
              style={({ pressed }) => [
                styles.optionCard,
                styles.optionRecommended,
                pressed && styles.pressed,
              ]}
              disabled={Boolean(busyAction)}
              onPress={() =>
                runAction('md', () =>
                  shareSopAsDualMarkdown(sop, sharedBy, sharedNote)
                )
              }
            >
              <View style={[styles.iconCircle, { backgroundColor: colors.primary }]}>
                {busyAction === 'md' ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Ionicons name="share-social-outline" size={20} color="#FFFFFF" />
                )}
              </View>
              <View style={styles.optionBody}>
                <View style={styles.optionTitleRow}>
                  <Text style={styles.optionTitle}>发送双模 .md 文件（推荐发群）</Text>
                  <Text style={styles.recPill}>推荐</Text>
                </View>
                <Text style={styles.optionDesc}>
                  直连安卓系统分享发微信：没装 App 的人点开直接读漂亮排版；装了 App 的同学导入此文件 0 Token 无损还原全部步骤、配方与避坑。
                </Text>
              </View>
            </Pressable>

            {/* Option 2: Compact WeChat Passcode (Clipboard + Native Text Share) */}
            <View style={styles.optionCardCol}>
              <View style={styles.optionTopRow}>
                <View
                  style={[styles.iconCircle, { backgroundColor: '#3730A3' }]}
                >
                  <Ionicons name="copy-outline" size={19} color="#FFFFFF" />
                </View>
                <View style={styles.optionBody}>
                  <Text style={styles.optionTitle}>微信分享口令（私聊最省事）</Text>
                  <Text style={styles.optionDesc}>
                    极简 4 行摘要 + 紧凑口令，对方复制消息进 App 一键粘贴导入，完全免找手机文件管理。
                  </Text>
                </View>
              </View>

              <View style={styles.passcodeBtnRow}>
                <Pressable
                  style={({ pressed }) => [
                    styles.passcodePrimaryBtn,
                    pressed && styles.pressed,
                  ]}
                  disabled={Boolean(busyAction)}
                  onPress={() =>
                    runAction('copy', () =>
                      copySopPasscode(sop, sharedBy, sharedNote)
                    )
                  }
                >
                  {busyAction === 'copy' ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <Ionicons name="clipboard-outline" size={15} color="#FFFFFF" />
                      <Text style={styles.passcodePrimaryText}>一键复制口令</Text>
                    </>
                  )}
                </Pressable>

                <Pressable
                  style={({ pressed }) => [
                    styles.passcodeSecondaryBtn,
                    pressed && styles.pressed,
                  ]}
                  disabled={Boolean(busyAction)}
                  onPress={() =>
                    runAction('textShare', () =>
                      shareSopPasscodeNative(sop, sharedBy, sharedNote)
                    )
                  }
                >
                  <Ionicons
                    name="paper-plane-outline"
                    size={15}
                    color="#2B3A8A"
                  />
                  <Text style={styles.passcodeSecondaryText}>直接发微信</Text>
                </Pressable>
              </View>
            </View>

            {/* Option 3: Pure JSON File Backup */}
            <Pressable
              style={({ pressed }) => [styles.optionCard, pressed && styles.pressed]}
              disabled={Boolean(busyAction)}
              onPress={() =>
                runAction('json', () =>
                  shareSopAsJsonFile(sop, sharedBy, sharedNote)
                )
              }
            >
              <View
                style={[styles.iconCircle, { backgroundColor: colors.surfaceMuted }]}
              >
                {busyAction === 'json' ? (
                  <ActivityIndicator size="small" color={colors.primaryDark} />
                ) : (
                  <Ionicons
                    name="code-working-outline"
                    size={20}
                    color={colors.primaryDark}
                  />
                )}
              </View>
              <View style={styles.optionBody}>
                <Text style={styles.optionTitle}>发送纯 .json 备份文件</Text>
                <Text style={styles.optionDesc}>
                  通过系统分享导出标准 .labnotes.json 数据包，适合长期备份或跨设备迁移。
                </Text>
              </View>
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(13, 24, 28, 0.58)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    maxHeight: '88%',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 8,
  },
  headerMeta: {
    flex: 1,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.ink,
  },
  subtitle: {
    fontSize: 12,
    color: colors.inkSecondary,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: radii.pill,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    padding: spacing.lg,
    gap: spacing.md,
    paddingBottom: spacing.xxl,
  },
  metaBox: {
    backgroundColor: colors.bg,
    borderRadius: radii.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
  },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 9,
    fontSize: 13,
    color: colors.ink,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: colors.bg,
    borderRadius: radii.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  optionRecommended: {
    backgroundColor: colors.primarySoft,
    borderColor: '#B5DFD7',
  },
  optionCardCol: {
    backgroundColor: '#F2F6FF',
    borderRadius: radii.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: '#D6E0FA',
    gap: spacing.sm + 2,
  },
  optionTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionBody: {
    flex: 1,
    gap: 4,
  },
  optionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  optionTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.ink,
  },
  recPill: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FFFFFF',
    backgroundColor: colors.primary,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.pill,
  },
  optionDesc: {
    fontSize: 12,
    lineHeight: 18,
    color: colors.inkSecondary,
  },
  passcodeBtnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  passcodePrimaryBtn: {
    flex: 1.2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#3730A3',
    paddingVertical: 10,
    borderRadius: radii.md,
  },
  passcodePrimaryText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  passcodeSecondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: '#C4D2F7',
    paddingVertical: 10,
    borderRadius: radii.md,
  },
  passcodeSecondaryText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#2B3A8A',
  },
  pressed: {
    opacity: 0.82,
  },
});
