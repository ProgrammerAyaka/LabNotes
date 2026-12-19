import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{
    outcome: 'accepted' | 'dismissed';
    platform: string;
  }>;
  prompt: () => Promise<void>;
}

export interface WebEnvironmentInfo {
  isWeb: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isMobileWeb: boolean;
  isSafari: boolean;
  isWeChat: boolean;
  isQQ: boolean;
  isInAppBrowser: boolean;
  isStandalonePwa: boolean;
}

const DEFAULT_ENV: WebEnvironmentInfo = {
  isWeb: false,
  isIOS: false,
  isAndroid: false,
  isMobileWeb: false,
  isSafari: false,
  isWeChat: false,
  isQQ: false,
  isInAppBrowser: false,
  isStandalonePwa: false,
};

export function detectWebEnvironment(): WebEnvironmentInfo {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof navigator === 'undefined') {
    return DEFAULT_ENV;
  }

  const ua = navigator.userAgent || '';
  const isWeChat = /MicroMessenger/i.test(ua);
  const isQQ = /\bQQ\//i.test(ua) || /MQQBrowser/i.test(ua);
  const isDingTalk = /DingTalk/i.test(ua);
  const isWeibo = /Weibo/i.test(ua);

  const isIPadOS =
    navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1;
  const isIOS = /iPhone|iPad|iPod/i.test(ua) || isIPadOS;
  const isAndroid = /Android/i.test(ua);
  const isMobileWeb = isIOS || isAndroid || window.innerWidth <= 768;

  const isSafari =
    isIOS &&
    /Safari/i.test(ua) &&
    !/CriOS|FxiOS|EdgiOS|OPiOS|MicroMessenger|QQ\//i.test(ua);

  const navStandalone = (navigator as unknown as { standalone?: boolean }).standalone === true;
  const mediaStandalone =
    typeof window.matchMedia === 'function' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches);

  return {
    isWeb: true,
    isIOS,
    isAndroid,
    isMobileWeb,
    isSafari,
    isWeChat,
    isQQ,
    isInAppBrowser: isWeChat || isQQ || isDingTalk || isWeibo,
    isStandalonePwa: navStandalone || mediaStandalone,
  };
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedFlag = false;
const promptListeners = new Set<() => void>();
let globalListenersBound = false;

function bindGlobalInstallListeners() {
  if (globalListenersBound || Platform.OS !== 'web' || typeof window === 'undefined') {
    return;
  }
  globalListenersBound = true;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    promptListeners.forEach((fn) => fn());
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installedFlag = true;
    promptListeners.forEach((fn) => fn());
  });
}

export function useWebInstallEnvironment() {
  const [env, setEnv] = useState<WebEnvironmentInfo>(() => detectWebEnvironment());
  const [, setTick] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    bindGlobalInstallListeners();
    setEnv(detectWebEnvironment());

    const notify = () => setTick((t) => t + 1);
    promptListeners.add(notify);
    return () => {
      promptListeners.delete(notify);
    };
  }, []);

  const canTriggerNativeInstall = Boolean(deferredPrompt) && !installedFlag;

  const triggerNativeInstall = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    if (!deferredPrompt) return 'unavailable';
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      deferredPrompt = null;
      if (choice.outcome === 'accepted') {
        installedFlag = true;
      }
      promptListeners.forEach((fn) => fn());
      return choice.outcome;
    } catch {
      return 'unavailable';
    }
  };

  return {
    env,
    canTriggerNativeInstall,
    isInstalled: env.isStandalonePwa || installedFlag,
    triggerNativeInstall,
  };
}
