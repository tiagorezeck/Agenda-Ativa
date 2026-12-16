import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

export type VersionCheckReason = 'init' | 'resume' | 'online' | 'interval' | 'manual';

export interface AppVersionState {
  currentVersion: string;
  latestVersion: string | null;
  hasUpdate: boolean;
  dismissedBanner: boolean;
  isChecking: boolean;
  isUpdating: boolean;
  lastCheckedAt: number | null;
  feedback: { type: 'info' | 'success' | 'update'; message: string } | null;
}

const CURRENT_APP_VERSION =
  typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__ ? String(__APP_VERSION__) : 'dev';

const RELOADED_VERSION_KEY = 'agenda_ativa_reloaded_to_version';
const INITIAL_AUTO_RELOAD_WINDOW_MS = 25_000;
const AUTO_CHECK_MIN_INTERVAL_MS = 20_000;
const PERIODIC_CHECK_INTERVAL_MS = 3 * 60 * 1000;

const appBootedAt = Date.now();
let watcherInitialized = false;
let checkInFlight: Promise<boolean> | null = null;
let lastCheckStartedAt = 0;
let feedbackTimer: number | null = null;
let swUpdateFn: ((reloadPage?: boolean) => Promise<void>) | null = null;

let state: AppVersionState = {
  currentVersion: CURRENT_APP_VERSION,
  latestVersion: null,
  hasUpdate: false,
  dismissedBanner: false,
  isChecking: false,
  isUpdating: false,
  lastCheckedAt: null,
  feedback: null,
};

const listeners = new Set<(next: AppVersionState) => void>();

function notify() {
  const snapshot = { ...state };
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {
      // ignore
    }
  });
}

function setState(patch: Partial<AppVersionState>) {
  state = { ...state, ...patch };
  notify();
}

function setTransientFeedback(
  feedback: { type: 'info' | 'success' | 'update'; message: string } | null,
  durationMs = 4500
) {
  if (feedbackTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(feedbackTimer);
    feedbackTimer = null;
  }
  setState({ feedback });
  if (feedback && durationMs > 0 && typeof window !== 'undefined') {
    feedbackTimer = window.setTimeout(() => {
      if (state.feedback === feedback) {
        setState({ feedback: null });
      }
      feedbackTimer = null;
    }, durationMs);
  }
}

function safeGetSession(key: string): string | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeSetSession(key: string, value: string): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(key, value);
    }
  } catch {
    // ignore
  }
}

async function clearAllBrowserCaches(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((key) => window.caches.delete(key)));
    }
  } catch {
    // ignore
  }

  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((reg) => reg.unregister().catch(() => false)));
    }
  } catch {
    // ignore
  }
}

export async function applyAppUpdateNow(targetVersion?: string | null): Promise<void> {
  if (typeof window === 'undefined') return;
  if (state.isUpdating) return;

  setState({ isUpdating: true });
  const versionToMark = targetVersion || state.latestVersion || `${CURRENT_APP_VERSION}_updated`;
  safeSetSession(RELOADED_VERSION_KEY, versionToMark);

  try {
    if (swUpdateFn) {
      await Promise.race([
        swUpdateFn(false).catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 1200)),
      ]);
    }
    await clearAllBrowserCaches();
  } finally {
    window.location.reload();
  }
}

export function dismissUpdateBanner(): void {
  setState({ dismissedBanner: true });
}

async function pingServiceWorkerRegistrations(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return false;
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    let hasWaiting = false;
    for (const reg of regs) {
      if (reg.waiting) hasWaiting = true;
      await reg.update().catch(() => {});
      if (reg.waiting) hasWaiting = true;
    }
    return hasWaiting;
  } catch {
    return false;
  }
}

export async function checkForAppUpdate(opts?: {
  manual?: boolean;
  reason?: VersionCheckReason;
}): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const manual = Boolean(opts?.manual);
  const reason: VersionCheckReason = opts?.reason || (manual ? 'manual' : 'resume');

  if (checkInFlight) return checkInFlight;

  const now = Date.now();
  if (!manual && reason !== 'init' && reason !== 'online' && now - lastCheckStartedAt < AUTO_CHECK_MIN_INTERVAL_MS) {
    return state.hasUpdate;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (manual) {
      setTransientFeedback({
        type: 'info',
        message: 'Sem conexão com a internet para verificar atualizações.',
      });
    }
    return false;
  }

  lastCheckStartedAt = now;
  setState({ isChecking: true });

  checkInFlight = (async () => {
    try {
      const hasWaitingSw = await pingServiceWorkerRegistrations();

      const res = await fetch(`/version.json?t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
        },
      });

      let remoteVersion: string | null = null;
      if (res.ok) {
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const data = await res.json().catch(() => null);
          if (data && typeof data.version === 'string' && data.version.trim()) {
            remoteVersion = data.version.trim();
          }
        }
      }

      const versionChanged = Boolean(
        remoteVersion &&
          CURRENT_APP_VERSION &&
          remoteVersion !== CURRENT_APP_VERSION
      );

      const updateDetected = versionChanged || (reason !== 'init' && hasWaitingSw);

      if (updateDetected) {
        const effectiveTarget = remoteVersion || `${CURRENT_APP_VERSION}-sw`;
        const isInitialWindow = Date.now() - appBootedAt <= INITIAL_AUTO_RELOAD_WINDOW_MS;
        const alreadyReloaded = safeGetSession(RELOADED_VERSION_KEY);

        if (!manual && (reason === 'init' || isInitialWindow) && alreadyReloaded !== effectiveTarget) {
          await applyAppUpdateNow(effectiveTarget);
          return true;
        }

        setState({
          latestVersion: remoteVersion || state.latestVersion,
          hasUpdate: true,
          dismissedBanner: false,
          lastCheckedAt: Date.now(),
        });

        if (manual) {
          setTransientFeedback({
            type: 'update',
            message: 'Nova versão encontrada! Clique em Atualizar App Agora.',
          }, 6000);
        }
        return true;
      }

      setState({ lastCheckedAt: Date.now() });
      if (manual) {
        setTransientFeedback({
          type: 'success',
          message: 'Você já está usando a versão mais recente do app.',
        });
      }
      return false;
    } catch {
      if (manual) {
        setTransientFeedback({
          type: 'info',
          message: 'Não foi possível verificar atualizações agora.',
        });
      }
      return false;
    } finally {
      setState({ isChecking: false });
      checkInFlight = null;
    }
  })();

  return checkInFlight;
}

export function initAppVersionWatcher(): void {
  if (typeof window === 'undefined' || watcherInitialized) return;
  watcherInitialized = true;

  try {
    swUpdateFn = registerSW({
      immediate: true,
      onNeedRefresh() {
        const isInitialWindow = Date.now() - appBootedAt <= INITIAL_AUTO_RELOAD_WINDOW_MS;
        const marker = state.latestVersion || `${CURRENT_APP_VERSION}-sw`;
        if (isInitialWindow && safeGetSession(RELOADED_VERSION_KEY) !== marker) {
          void applyAppUpdateNow(marker);
        } else {
          setState({ hasUpdate: true, dismissedBanner: false });
        }
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        registration.update().catch(() => {});
      },
    });
  } catch {
    // ignore if SW disabled/unsupported
  }

  if ('serviceWorker' in navigator) {
    let hadController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) {
        hadController = true;
        return;
      }
      const isInitialWindow = Date.now() - appBootedAt <= INITIAL_AUTO_RELOAD_WINDOW_MS;
      const marker = state.latestVersion || `${CURRENT_APP_VERSION}-ctrl`;
      if (isInitialWindow && safeGetSession(RELOADED_VERSION_KEY) !== marker) {
        void applyAppUpdateNow(marker);
      } else {
        setState({ hasUpdate: true, dismissedBanner: false });
      }
    });
  }

  // 1. Verificação inicial ao abrir o app
  void checkForAppUpdate({ reason: 'init' });

  // 2. Ao retomar ou voltar para o app (PWA ou aba)
  const onResume = () => {
    if (document.visibilityState === 'visible') {
      void checkForAppUpdate({ reason: 'resume' });
    }
  };
  document.addEventListener('visibilitychange', onResume);
  window.addEventListener('focus', onResume);
  window.addEventListener('pageshow', (evt) => {
    if ((evt as PageTransitionEvent).persisted) {
      void checkForAppUpdate({ reason: 'resume' });
    }
  });

  // 3. Ao reconectar à internet
  window.addEventListener('online', () => {
    void checkForAppUpdate({ reason: 'online' });
  });

  // 4. Verificação periódica automática
  window.setInterval(() => {
    if (document.visibilityState === 'visible' && navigator.onLine !== false) {
      void checkForAppUpdate({ reason: 'interval' });
    }
  }, PERIODIC_CHECK_INTERVAL_MS);
}

export function useAppVersion(): AppVersionState & {
  checkNow: () => Promise<boolean>;
  applyUpdateNow: () => Promise<void>;
  dismissBanner: () => void;
} {
  const [snapshot, setSnapshot] = useState<AppVersionState>(() => ({ ...state }));

  useEffect(() => {
    const listener = (next: AppVersionState) => setSnapshot(next);
    listeners.add(listener);
    setSnapshot({ ...state });
    return () => {
      listeners.delete(listener);
    };
  }, []);

  return {
    ...snapshot,
    checkNow: () => checkForAppUpdate({ manual: true, reason: 'manual' }),
    applyUpdateNow: () => applyAppUpdateNow(snapshot.latestVersion),
    dismissBanner: dismissUpdateBanner,
  };
}
