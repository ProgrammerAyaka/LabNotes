import { useEffect, useRef } from 'react';
import { BackHandler, Platform } from 'react-native';

/**
 * Registers an Android system back button / edge-swipe back handler.
 * Keeps the latest callback in a ref so listener stack priority (LIFO)
 * remains stable across re-renders.
 *
 * Return `true` from `onBack` to consume the back event; return `false`
 * to allow it to bubble to parent handlers or exit the app.
 */
export function useHardwareBack(onBack: () => boolean, enabled = true): void {
  const handlerRef = useRef(onBack);
  handlerRef.current = onBack;

  useEffect(() => {
    if (!enabled || Platform.OS !== 'android') {
      return;
    }

    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => handlerRef.current()
    );

    return () => {
      subscription.remove();
    };
  }, [enabled]);
}
