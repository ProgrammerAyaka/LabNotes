import React, { useRef } from 'react';
import {
  Animated,
  GestureResponderEvent,
  Pressable,
  PressableProps,
  StyleProp,
  ViewStyle,
} from 'react-native';

import { motion } from '../../theme/motion';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface ScalePressableProps extends Omit<PressableProps, 'style'> {
  style?: StyleProp<ViewStyle>;
  scaleTo?: number;
  activeOpacity?: number;
  children: React.ReactNode;
}

/**
 * 带轻量按压微缩放与弹簧回弹的 Pressable（纯视觉反馈，不触发任何震动）。
 * 基于 Animated.createAnimatedComponent(Pressable)，单节点保留 flex/padding/border 布局语义。
 */
export function ScalePressable({
  style,
  scaleTo = motion.pressScale,
  activeOpacity = motion.pressOpacity,
  disabled,
  onPressIn,
  onPressOut,
  children,
  ...rest
}: ScalePressableProps) {
  const scale = useRef(new Animated.Value(1)).current;
  const opacity = useRef(new Animated.Value(1)).current;

  const handlePressIn = (e: GestureResponderEvent) => {
    if (!disabled) {
      Animated.parallel([
        Animated.spring(scale, {
          toValue: scaleTo,
          tension: motion.springTension,
          friction: motion.springFriction,
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: activeOpacity,
          duration: 90,
          useNativeDriver: true,
        }),
      ]).start();
    }
    onPressIn?.(e);
  };

  const handlePressOut = (e: GestureResponderEvent) => {
    Animated.parallel([
      Animated.spring(scale, {
        toValue: 1,
        tension: motion.springTension,
        friction: motion.springFriction,
        useNativeDriver: true,
      }),
      Animated.timing(opacity, {
        toValue: 1,
        duration: 120,
        useNativeDriver: true,
      }),
    ]).start();
    onPressOut?.(e);
  };

  return (
    <AnimatedPressable
      disabled={disabled}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      style={[
        style,
        {
          opacity,
          transform: [{ scale }],
        },
      ]}
      {...rest}
    >
      {children}
    </AnimatedPressable>
  );
}
