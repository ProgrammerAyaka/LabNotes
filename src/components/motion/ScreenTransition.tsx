import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';

import { motion } from '../../theme/motion';

interface ScreenTransitionProps {
  /** 当该 key 变化时触发一次轻量进场过渡 */
  transitionKey: string;
  /** detail 模式采用右侧轻滑入+淡入；tab 模式采用柔和淡入+微上浮 */
  variant: 'tab' | 'detail';
  children: React.ReactNode;
}

export function ScreenTransition({
  transitionKey,
  variant,
  children,
}: ScreenTransitionProps) {
  const opacity = useRef(new Animated.Value(1)).current;
  const translateX = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(0)).current;
  const isFirstRender = useRef(true);

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    if (variant === 'detail') {
      opacity.setValue(0.25);
      translateX.setValue(motion.detailSlideOffsetPx);
      translateY.setValue(0);

      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: motion.detailSlideMs,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(translateX, {
          toValue: 0,
          duration: motion.detailSlideMs,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      opacity.setValue(0.35);
      translateX.setValue(0);
      translateY.setValue(motion.tabOffsetPx);

      Animated.parallel([
        Animated.timing(opacity, {
          toValue: 1,
          duration: motion.tabFadeMs,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: 0,
          duration: motion.tabFadeMs,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [transitionKey, variant, opacity, translateX, translateY]);

  return (
    <Animated.View
      style={[
        styles.container,
        {
          opacity,
          transform: [{ translateX }, { translateY }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
