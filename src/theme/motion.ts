import { LayoutAnimation, Platform } from 'react-native';

/**
 * 全局动效参数配置（克制科研风：顺滑、干脆、不拖沓、不加交互震动）。
 * 后续可在本地模拟器上直观体验并集中调整这里的时长与位移参数。
 */
export const motion = {
  /** 底部 Tab 切换淡入时长（ms） */
  tabFadeMs: 160,
  /** 底部 Tab 切换轻微上浮位移（px） */
  tabOffsetPx: 6,
  /** 进入详情页（实验运行 / 报告详情 / SOP 详情）过渡时长（ms） */
  detailSlideMs: 220,
  /** 详情页进入时的右侧轻滑位移（px） */
  detailSlideOffsetPx: 24,
  /** 按钮/卡片按压缩放系数（越接近 1 越克制） */
  pressScale: 0.975,
  /** 按钮按压时透明度 */
  pressOpacity: 0.88,
  /** 弹簧回弹张力与阻尼 */
  springTension: 280,
  springFriction: 22,
  /** 步骤卡片展开/收起布局动画时长（ms） */
  layoutEaseMs: 200,
  /** 实验顶部进度条补间时长（ms） */
  progressBarMs: 260,
};

/**
 * 触发一次克制的平滑布局过渡（用于步骤展开/收起、设置目录折叠/展开等）。
 * React Native New Architecture (Fabric) 原生支持 LayoutAnimation，不会触发任何震动反馈。
 */
export function configureSmoothLayoutTransition(
  durationMs: number = motion.layoutEaseMs
): void {
  if (Platform.OS === 'web') return;

  LayoutAnimation.configureNext({
    duration: durationMs,
    create: {
      type: LayoutAnimation.Types.easeInEaseOut,
      property: LayoutAnimation.Properties.opacity,
    },
    update: {
      type: LayoutAnimation.Types.easeInEaseOut,
    },
    delete: {
      type: LayoutAnimation.Types.easeInEaseOut,
      property: LayoutAnimation.Properties.opacity,
    },
  });
}
