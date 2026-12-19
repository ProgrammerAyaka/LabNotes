import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import React, { useEffect, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { colors, radii, spacing } from '../../theme/colors';
import { showNotice } from '../../utils/confirm';
import { useWebInstallEnvironment } from '../../utils/webEnvironment';

const DISMISS_KEY = '@labnotes/pwa_banner_dismissed_at_v1';
const DISMISS_COOLDOWN_MS = 7 * 24 * 3600 * 1000; // 7 days

interface PwaInstallBannerProps {
  /** 从设置页或新手引导手动触发弹出安装指引弹窗 */
  manualModalVisible: boolean;
  onCloseManualModal: () => void;
}

export function PwaInstallBanner({
  manualModalVisible,
  onCloseManualModal,
}: PwaInstallBannerProps) {
  const { env, canTriggerNativeInstall, isInstalled, triggerNativeInstall } =
    useWebInstallEnvironment();
  const [dismissed, setDismissed] = useState(true);
  const [guideOpen, setGuideOpen] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let mounted = true;
    void AsyncStorage.getItem(DISMISS_KEY).then((raw) => {
      if (!mounted) return;
      if (!raw) {
        setDismissed(false);
        return;
      }
      const ts = Number.parseInt(raw, 10);
      if (!Number.isFinite(ts) || Date.now() - ts > DISMISS_COOLDOWN_MS) {
        setDismissed(false);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  if (Platform.OS !== 'web') return null;

  const isModalShown = guideOpen || manualModalVisible;
  const closeModal = () => {
    setGuideOpen(false);
    onCloseManualModal();
  };

  const handleDismissBanner = () => {
    setDismissed(true);
    void AsyncStorage.setItem(DISMISS_KEY, String(Date.now())).catch(() => {});
  };

  const handleCopyCurrentUrl = async () => {
    const href = typeof window !== 'undefined' ? window.location.href : '';
    if (!href) return;
    try {
      await Clipboard.setStringAsync(href);
      showNotice(
        '链接已复制',
        '请打开手机自带的 Safari（iPhone）或 Chrome/系统浏览器（Android），粘贴访问即可添加到主屏幕。'
      );
    } catch {
      showNotice('请手动复制网址', href);
    }
  };

  const handlePrimaryAction = async () => {
    if (env.isInAppBrowser) {
      setGuideOpen(true);
      return;
    }
    if (canTriggerNativeInstall) {
      const outcome = await triggerNativeInstall();
      if (outcome === 'accepted') {
        setDismissed(true);
        showNotice('正在添加到桌面', 'LabNotes 图标将出现在你的手机桌面，之后可像原生 App 一样全屏打开。');
        return;
      }
    }
    setGuideOpen(true);
  };

  // 微信/QQ 内置浏览器始终显示顶栏提示（除非已手动关闭），独立已安装 PWA 隐藏顶栏
  const showTopBanner =
    !isInstalled && !dismissed && (env.isInAppBrowser || env.isMobileWeb || canTriggerNativeInstall);

  const bannerTitle = env.isInAppBrowser
    ? '当前在微信/应用内打开，建议切换系统浏览器'
    : env.isIOS
    ? '添加到 iPhone 主屏幕，像原生 App 一样全屏用'
    : canTriggerNativeInstall
    ? '一键安装 LabNotes 到手机桌面'
    : '将 LabNotes 添加到手机桌面，随时秒开';

  const bannerCta = env.isInAppBrowser
    ? '查看方法'
    : canTriggerNativeInstall
    ? '立即安装'
    : '添加指引';

  return (
    <>
      {showTopBanner && (
        <View
          style={[
            styles.banner,
            env.isInAppBrowser ? styles.bannerWarn : styles.bannerTeal,
          ]}
        >
          <Ionicons
            name={env.isInAppBrowser ? 'open-outline' : 'phone-portrait-outline'}
            size={16}
            color={env.isInAppBrowser ? '#9A5506' : colors.primaryDark}
          />
          <Text
            style={[
              styles.bannerText,
              env.isInAppBrowser && { color: '#7C4304' },
            ]}
            numberOfLines={1}
          >
            {bannerTitle}
          </Text>
          <Pressable
            style={({ pressed }) => [
              styles.bannerCta,
              env.isInAppBrowser && styles.bannerCtaWarn,
              pressed && styles.pressed,
            ]}
            onPress={() => void handlePrimaryAction()}
          >
            <Text style={styles.bannerCtaText}>{bannerCta}</Text>
          </Pressable>
          <Pressable
            onPress={handleDismissBanner}
            hitSlop={8}
            style={styles.closeIconBtn}
          >
            <Ionicons
              name="close"
              size={16}
              color={env.isInAppBrowser ? '#9A5506' : colors.inkMuted}
            />
          </Pressable>
        </View>
      )}

      <Modal
        visible={isModalShown}
        transparent
        animationType="fade"
        onRequestClose={closeModal}
      >
        <View style={styles.overlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {env.isInAppBrowser
                  ? '在系统浏览器中打开 LabNotes'
                  : '添加到手机桌面（像原生 App 一样用）'}
              </Text>
              <Pressable onPress={closeModal} hitSlop={10}>
                <Ionicons name="close" size={21} color={colors.inkMuted} />
              </Pressable>
            </View>

            {env.isInAppBrowser ? (
              <View style={styles.guideBody}>
                <View style={styles.wechatHintBox}>
                  <Ionicons name="arrow-up-circle" size={20} color="#B45309" />
                  <Text style={styles.wechatHintText}>
                    微信/QQ 内置浏览器会限制桌面安装、PDF 导出与后台倒计时，建议 2 步切到系统浏览器：
                  </Text>
                </View>

                <StepRow
                  num="1"
                  text="点击屏幕右上角的「⋯」菜单按钮"
                />
                <StepRow
                  num="2"
                  text={
                    env.isIOS
                      ? '选择「在默认浏览器中打开」（Safari），之后点底部分享即可添加到主屏幕'
                      : '选择「在浏览器打开」（Chrome / 系统浏览器），打开后一键安装到桌面'
                  }
                />

                <Pressable
                  style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
                  onPress={() => void handleCopyCurrentUrl()}
                >
                  <Ionicons name="copy-outline" size={16} color="#FFFFFF" />
                  <Text style={styles.primaryBtnText}>一键复制当前网址</Text>
                </Pressable>
              </View>
            ) : env.isIOS ? (
              <View style={styles.guideBody}>
                <Text style={styles.guideLead}>
                  在 iPhone / iPad 的 Safari 中按以下 3 步操作，即可获得无地址栏的全屏实验记录本：
                </Text>
                <StepRow
                  num="1"
                  text="点击 Safari 浏览器底部正中的「分享」图标（方框带向上箭头 📤）"
                />
                <StepRow
                  num="2"
                  text="在弹出菜单中向上滑动，点击「添加到主屏幕」"
                />
                <StepRow
                  num="3"
                  text="点击右上角「添加」，桌面上就会出现 LabNotes 图标（你的所有数据会自动保留）"
                />
              </View>
            ) : (
              <View style={styles.guideBody}>
                <Text style={styles.guideLead}>
                  在 Android 手机（Chrome / Edge / 系统浏览器）中添加到桌面，可离线秒开并支持倒计时通知：
                </Text>
                {canTriggerNativeInstall ? (
                  <Pressable
                    style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
                    onPress={async () => {
                      const res = await triggerNativeInstall();
                      if (res === 'accepted') closeModal();
                    }}
                  >
                    <Ionicons name="download-outline" size={17} color="#FFFFFF" />
                    <Text style={styles.primaryBtnText}>一键安装到手机桌面</Text>
                  </Pressable>
                ) : (
                  <>
                    <StepRow
                      num="1"
                      text="点击浏览器右上角的「⋮」菜单按钮（或在地址栏右侧找到安装图标）"
                    />
                    <StepRow
                      num="2"
                      text="选择「安装应用」或「添加到主屏幕」，确认即可在桌面看到 LabNotes 图标"
                    />
                  </>
                )}
              </View>
            )}

            <Pressable style={styles.doneBtn} onPress={closeModal}>
              <Text style={styles.doneBtnText}>知道了</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}

function StepRow({ num, text }: { num: string; text: string }) {
  return (
    <View style={styles.stepRow}>
      <View style={styles.stepCircle}>
        <Text style={styles.stepNum}>{num}</Text>
      </View>
      <Text style={styles.stepText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  bannerTeal: {
    backgroundColor: '#E5F5F2',
    borderBottomColor: '#C5E6E0',
  },
  bannerWarn: {
    backgroundColor: '#FEF3E2',
    borderBottomColor: '#F5D099',
  },
  bannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  bannerCta: {
    backgroundColor: colors.primary,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
  },
  bannerCtaWarn: {
    backgroundColor: '#D97706',
  },
  bannerCtaText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  closeIconBtn: {
    padding: 2,
  },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(13, 24, 28, 0.56)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: colors.surface,
    borderRadius: radii.xl,
    padding: spacing.lg,
    gap: spacing.md,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  modalTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '800',
    color: colors.ink,
  },
  guideBody: {
    gap: 10,
  },
  guideLead: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.inkSecondary,
  },
  wechatHintBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#FEF3E2',
    borderWidth: 1,
    borderColor: '#F5D099',
    borderRadius: radii.md,
    padding: 11,
  },
  wechatHintText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '600',
    color: '#8C4D04',
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: 11,
  },
  stepCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  stepNum: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  stepText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
    color: colors.ink,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: radii.md,
    marginTop: 2,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  doneBtn: {
    paddingVertical: 11,
    borderRadius: radii.md,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
  },
  doneBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.inkSecondary,
  },
  pressed: {
    opacity: 0.82,
  },
});
