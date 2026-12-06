import { useState, useEffect, useCallback } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type DevicePlatform = 'desktop' | 'android' | 'ios';

const STARTUP_PREF_KEY = 'agenda_ativa_pwa_startup_enabled';
const STARTUP_SESSION_KEY = 'agenda_ativa_pwa_startup_dismissed_session';
const PROMPT_CHANGE_EVENT = 'agenda_ativa_pwa_prompt_change';
const PREF_CHANGE_EVENT = 'agenda_ativa_pwa_pref_change';

let capturedDeferredPrompt: BeforeInstallPromptEvent | null = null;
let capturedInstalled = false;

const checkIsStandalone = (): boolean => {
  if (typeof window === 'undefined') return false;
  const matchStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.matchMedia?.('(display-mode: window-controls-overlay)').matches ||
    window.matchMedia?.('(display-mode: fullscreen)').matches;
  const iosStandalone =
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return Boolean(matchStandalone || iosStandalone || capturedInstalled);
};

// Captura antecipada do beforeinstallprompt caso o navegador dispare antes do React montar
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event: Event) => {
    event.preventDefault();
    capturedDeferredPrompt = event as BeforeInstallPromptEvent;
    window.dispatchEvent(new Event(PROMPT_CHANGE_EVENT));
  });

  window.addEventListener('appinstalled', () => {
    capturedInstalled = true;
    capturedDeferredPrompt = null;
    window.dispatchEvent(new Event(PROMPT_CHANGE_EVENT));
  });
}

const detectDevice = (): {
  platform: DevicePlatform;
  isIOS: boolean;
  isAndroid: boolean;
  isTablet: boolean;
  isMobile: boolean;
  isDesktop: boolean;
  deviceLabel: string;
} => {
  if (typeof navigator === 'undefined') {
    return {
      platform: 'desktop',
      isIOS: false,
      isAndroid: false,
      isTablet: false,
      isMobile: false,
      isDesktop: true,
      deviceLabel: 'Notebook / Computador',
    };
  }

  const ua = navigator.userAgent || '';
  const maxTouchPoints = navigator.maxTouchPoints || 0;

  const isIPad =
    /iPad/i.test(ua) || (navigator.platform === 'MacIntel' && maxTouchPoints > 1);
  const isIPhoneOrPod = /iPhone|iPod/i.test(ua);
  const isIOS = isIPad || isIPhoneOrPod;
  const isAndroid = /Android/i.test(ua);
  const isAndroidTablet = isAndroid && !/Mobile/i.test(ua);
  const isTablet = isIPad || isAndroidTablet || /Tablet/i.test(ua);
  const isMobile = (isIPhoneOrPod || (isAndroid && /Mobile/i.test(ua))) && !isTablet;
  const isDesktop = !isIOS && !isAndroid && !isTablet;

  if (isIOS) {
    return {
      platform: 'ios',
      isIOS: true,
      isAndroid: false,
      isTablet: isIPad,
      isMobile: !isIPad,
      isDesktop: false,
      deviceLabel: isIPad ? 'iPad (iPadOS)' : 'iPhone (iOS)',
    };
  }

  if (isAndroid) {
    return {
      platform: 'android',
      isIOS: false,
      isAndroid: true,
      isTablet: isAndroidTablet,
      isMobile: !isAndroidTablet,
      isDesktop: false,
      deviceLabel: isAndroidTablet ? 'Tablet Android' : 'Celular Android',
    };
  }

  return {
    platform: 'desktop',
    isIOS: false,
    isAndroid: false,
    isTablet: false,
    isMobile: false,
    isDesktop: true,
    deviceLabel: 'Notebook / Computador',
  };
};

export const getStartupPopupEnabled = (): boolean => {
  if (typeof localStorage === 'undefined') return true;
  const raw = localStorage.getItem(STARTUP_PREF_KEY);
  return raw === null ? true : raw === 'true';
};

export const setStartupPopupEnabledStorage = (enabled: boolean): void => {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(STARTUP_PREF_KEY, String(enabled));
  if (enabled && typeof sessionStorage !== 'undefined') {
    sessionStorage.removeItem(STARTUP_SESSION_KEY);
  }
  window.dispatchEvent(new Event(PREF_CHANGE_EVENT));
};

export const isStartupDismissedThisSession = (): boolean => {
  if (typeof sessionStorage === 'undefined') return false;
  return sessionStorage.getItem(STARTUP_SESSION_KEY) === 'true';
};

export const dismissStartupForSession = (): void => {
  if (typeof sessionStorage === 'undefined') return;
  sessionStorage.setItem(STARTUP_SESSION_KEY, 'true');
};

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => capturedDeferredPrompt
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => checkIsStandalone());
  const [isInstalling, setIsInstalling] = useState<boolean>(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [startupPopupEnabled, setStartupPopupEnabledState] = useState<boolean>(() =>
    getStartupPopupEnabled()
  );

  const device = detectDevice();
  const isEmbeddedIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  useEffect(() => {
    const syncPrompt = () => {
      setDeferredPrompt(capturedDeferredPrompt);
      setIsInstalled(checkIsStandalone());
    };

    const syncPref = () => {
      setStartupPopupEnabledState(getStartupPopupEnabled());
    };

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    const mediaQuery = window.matchMedia?.('(display-mode: standalone)');
    const onDisplayModeChange = () => setIsInstalled(checkIsStandalone());

    window.addEventListener(PROMPT_CHANGE_EVENT, syncPrompt);
    window.addEventListener(PREF_CHANGE_EVENT, syncPref);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    mediaQuery?.addEventListener?.('change', onDisplayModeChange);

    syncPrompt();

    return () => {
      window.removeEventListener(PROMPT_CHANGE_EVENT, syncPrompt);
      window.removeEventListener(PREF_CHANGE_EVENT, syncPref);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      mediaQuery?.removeEventListener?.('change', onDisplayModeChange);
    };
  }, []);

  const install = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const promptEvent = deferredPrompt || capturedDeferredPrompt;
    if (!promptEvent) return 'unavailable';

    setIsInstalling(true);
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      capturedDeferredPrompt = null;
      setDeferredPrompt(null);
      if (outcome === 'accepted') {
        capturedInstalled = true;
        setIsInstalled(true);
      }
      window.dispatchEvent(new Event(PROMPT_CHANGE_EVENT));
      return outcome;
    } catch {
      return 'unavailable';
    } finally {
      setIsInstalling(false);
    }
  }, [deferredPrompt]);

  const setStartupPopupEnabled = useCallback((enabled: boolean) => {
    setStartupPopupEnabledStorage(enabled);
    setStartupPopupEnabledState(enabled);
  }, []);

  return {
    isInstalled,
    isInstallable: Boolean(deferredPrompt) && !isInstalled,
    isInstalling,
    isOnline,
    isEmbeddedIframe,
    startupPopupEnabled,
    setStartupPopupEnabled,
    install,
    ...device,
  };
}
