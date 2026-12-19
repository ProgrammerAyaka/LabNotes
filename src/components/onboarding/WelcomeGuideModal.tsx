import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { colors, radii, spacing } from '../../theme/colors';

interface WelcomeGuideModalProps {
  visible: boolean;
  onClose: () => void;
  onLoadSampleData: () => void;
  onOpenInstallGuide?: () => void;
}

interface GuideStep {
  badge: string;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  bullets: Array<{ icon: keyof typeof Ionicons.glyphMap; text: string }>;
}

const GUIDE_STEPS: GuideStep[] = [
  {
    badge: 'STEP 1 / 3 · 开箱即用',
    icon: 'sparkles',
    title: '欢迎使用 LabNotes AI 实验助手',
    subtitle:
      '专为生物/化学湿实验场景打造的移动实验记录本。打开即可使用内置 AI，无需配置 API Key，也不用注册账号。',
    bullets: [
      {
        icon: 'flash-outline',
        text: '已预置内置 AI，零配置直接体验步骤规划、识图与报告生成',
      },
      {
        icon: 'lock-closed-outline',
        text: '实验记录与实验照片仅存储在你自己的设备本地，随时支持一键导出备份',
      },
      {
        icon: 'phone-portrait-outline',
        text: '支持 iPhone Safari 与 Android Chrome 添加到手机主屏幕，像原生 App 一样全屏使用',
      },
    ],
  },
  {
    badge: 'STEP 2 / 3 · 核心工作流',
    icon: 'flask',
    title: '3 步搞定一次完整湿实验',
    subtitle: '把零碎的口头交代、台前碎字和手机里的胶图，自动变成规范实验档案。',
    bullets: [
      {
        icon: 'camera-outline',
        text: '① 开做前：写个大概标题，或直接拍下纸质/白板 SOP，AI 秒拆步骤与必拍打卡点',
      },
      {
        icon: 'timer-outline',
        text: '② 实验台前：一键启动步骤倒计时、随手记碎字、拍照自动写规范图注 + AI 质检排错',
      },
      {
        icon: 'document-text-outline',
        text: '③ 结束后：一键生成结构化实验报告（支持导出 PDF / Markdown），并沉淀为个人 SOP 技能',
      },
    ],
  },
  {
    badge: 'STEP 3 / 3 · 立刻上手',
    icon: 'rocket',
    title: '准备好开始你的第一次实验了吗？',
    subtitle:
      '你可以直接在首页输入今天要做的实验，也可以先载入一份内置的「SDS-PAGE 蛋白电泳」示例数据，5 秒逛完项目档案、配方计算器和结构化报告！',
    bullets: [
      {
        icon: 'calculator-outline',
        text: '示例 SOP 内含 10% 分离胶配方表，可直接体验按目标体积自动倍比换算',
      },
      {
        icon: 'library-outline',
        text: '示例数据使用独立标记，绝不会影响你的真实记录，熟悉后可随时一键删除',
      },
      {
        icon: 'settings-outline',
        text: '日后如需切换成你自己的 API Key 或导入/导出备份，随时点击底栏「AI 设置」',
      },
    ],
  },
];

export function WelcomeGuideModal({
  visible,
  onClose,
  onLoadSampleData,
  onOpenInstallGuide,
}: WelcomeGuideModalProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const current = GUIDE_STEPS[stepIndex];
  const isLast = stepIndex === GUIDE_STEPS.length - 1;

  const handleClose = () => {
    setStepIndex(0);
    onClose();
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleClose}
    >
      <View style={styles.overlay}>
        <View style={styles.card}>
          {/* Top Bar */}
          <View style={styles.topBar}>
            <View style={styles.badgePill}>
              <Text style={styles.badgeText}>{current.badge}</Text>
            </View>
            <Pressable onPress={handleClose} hitSlop={10}>
              <Text style={styles.skipText}>跳过</Text>
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={styles.body}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.heroIconWrap}>
              <Ionicons name={current.icon} size={30} color={colors.primary} />
            </View>

            <Text style={styles.title}>{current.title}</Text>
            <Text style={styles.subtitle}>{current.subtitle}</Text>

            <View style={styles.bulletList}>
              {current.bullets.map((b, idx) => (
                <View key={idx} style={styles.bulletItem}>
                  <View style={styles.bulletIconWrap}>
                    <Ionicons name={b.icon} size={16} color={colors.primaryDark} />
                  </View>
                  <Text style={styles.bulletText}>{b.text}</Text>
                </View>
              ))}
            </View>
          </ScrollView>

          {/* Progress Dots */}
          <View style={styles.dotsRow}>
            {GUIDE_STEPS.map((_, idx) => (
              <Pressable
                key={idx}
                onPress={() => setStepIndex(idx)}
                style={[
                  styles.dot,
                  idx === stepIndex && styles.dotActive,
                ]}
              />
            ))}
          </View>

          {/* Actions */}
          {isLast ? (
            <View style={styles.finalActions}>
              <Pressable
                style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
                onPress={handleClose}
              >
                <Ionicons name="flask-outline" size={17} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>直接开始我的第一个实验</Text>
              </Pressable>

              <Pressable
                style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
                onPress={() => {
                  handleClose();
                  onLoadSampleData();
                }}
              >
                <Ionicons name="sparkles-outline" size={16} color={colors.primaryDark} />
                <Text style={styles.secondaryBtnText}>一键载入示例数据逛一逛</Text>
              </Pressable>

              {Platform.OS === 'web' && onOpenInstallGuide && (
                <Pressable
                  style={styles.textLinkBtn}
                  onPress={() => {
                    handleClose();
                    onOpenInstallGuide();
                  }}
                >
                  <Text style={styles.textLink}>
                    查看如何添加到手机桌面（iPhone / Android）→
                  </Text>
                </Pressable>
              )}
            </View>
          ) : (
            <View style={styles.navRow}>
              {stepIndex > 0 ? (
                <Pressable
                  style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
                  onPress={() => setStepIndex((i) => Math.max(0, i - 1))}
                >
                  <Text style={styles.backBtnText}>上一步</Text>
                </Pressable>
              ) : (
                <View style={styles.navSpacer} />
              )}

              <Pressable
                style={({ pressed }) => [styles.nextBtn, pressed && styles.pressed]}
                onPress={() =>
                  setStepIndex((i) => Math.min(GUIDE_STEPS.length - 1, i + 1))
                }
              >
                <Text style={styles.nextBtnText}>下一步</Text>
                <Ionicons name="arrow-forward" size={16} color="#FFFFFF" />
              </Pressable>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(13, 24, 28, 0.56)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 410,
    maxHeight: '88%',
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: spacing.lg,
    gap: spacing.md,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  badgePill: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.primaryDark,
    letterSpacing: 0.4,
  },
  skipText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  body: {
    gap: spacing.sm + 2,
    paddingVertical: 4,
  },
  heroIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: '#C5E6E0',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 2,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    color: colors.ink,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 20,
    color: colors.inkSecondary,
    textAlign: 'center',
  },
  bulletList: {
    gap: 10,
    marginTop: 4,
  },
  bulletItem: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: 11,
  },
  bulletIconWrap: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  bulletText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.ink,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.borderStrong,
  },
  dotActive: {
    width: 22,
    backgroundColor: colors.primary,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  navSpacer: {
    flex: 1,
  },
  backBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.inkSecondary,
  },
  nextBtn: {
    flex: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
  },
  nextBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  finalActions: {
    gap: 9,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 13,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: radii.md,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: '#C5E6E0',
  },
  secondaryBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  textLinkBtn: {
    paddingVertical: 4,
    alignItems: 'center',
  },
  textLink: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
  },
  pressed: {
    opacity: 0.82,
  },
});
