import { useCallback, useEffect, useRef, useState } from 'react';

declare const __APP_BUILD_ID__: string;

const CURRENT_BUILD_ID = typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : 'dev';
const UPDATED_GUARD_KEY = 'tunely_updated_to_build';

interface VersionPayload {
  buildId: string;
  builtAt?: string;
}

async function fetchRemoteVersion(): Promise<VersionPayload | null> {
  const stamp = Date.now();
  const candidates = [`/api/version?t=${stamp}`, `/version.json?t=${stamp}`];
  for (const url of candidates) {
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 5000);
      const res = await fetch(url, {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
        signal: controller.signal,
      });
      window.clearTimeout(timer);
      if (!res.ok) continue;
      const data = await res.json();
      if (data && typeof data.buildId === 'string' && data.buildId.trim()) {
        return { buildId: data.buildId.trim(), builtAt: data.builtAt };
      }
    } catch {
      // try next candidate
    }
  }
  return null;
}

async function clearAppCachesOnly(): Promise<void> {
  // Unregister outdated Service Workers so the fresh build takes over immediately.
  // This never clears localStorage or IndexedDB (playlists, likes, history & offline songs stay safe).
  if ('serviceWorker' in navigator) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        regs.map(async (reg) => {
          try {
            reg.waiting?.postMessage({ type: 'SKIP_WAITING' });
          } catch {
            // ignore
          }
          try {
            await reg.unregister();
          } catch {
            // ignore
          }
        })
      );
    } catch {
      // ignore
    }
  }

  if ('caches' in window) {
    try {
      const names = await window.caches.keys();
      await Promise.all(names.map((name) => window.caches.delete(name).catch(() => false)));
    } catch {
      // ignore
    }
  }
}

export function useAppUpdater(isPlaying: boolean, onToast?: (msg: string) => void) {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [remoteBuildId, setRemoteBuildId] = useState<string | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);

  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;

  const toastRef = useRef(onToast);
  toastRef.current = onToast;

  const applyingRef = useRef(false);
  const checkingRef = useRef(false);

  // Strip temporary cache-busting query param once loaded cleanly
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('_v')) {
        url.searchParams.delete('_v');
        const next = `${url.pathname}${url.search}${url.hash}`;
        window.history.replaceState(null, '', next);
      }
    } catch {
      // ignore
    }
  }, []);

  const applyUpdate = useCallback(async (targetBuildId?: string | null) => {
    if (applyingRef.current) return;
    applyingRef.current = true;
    setIsUpdating(true);

    const nextBuild = targetBuildId || remoteBuildId || String(Date.now());
    try {
      sessionStorage.setItem(UPDATED_GUARD_KEY, nextBuild);
    } catch {
      // ignore
    }

    toastRef.current?.('Updating app to the latest version…');
    await clearAppCachesOnly();

    try {
      const url = new URL(window.location.href);
      url.searchParams.set('_v', nextBuild);
      window.location.replace(url.toString());
    } catch {
      window.location.reload();
    }
  }, [remoteBuildId]);

  const checkForUpdate = useCallback(
    async (manual = false) => {
      if (checkingRef.current || applyingRef.current) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (manual) toastRef.current?.('You are offline — connect to check for updates.');
        return;
      }

      checkingRef.current = true;
      setIsChecking(true);

      try {
        // 1. Ask Service Worker to check the server for a newer sw.js
        let swHasWaiting = false;
        if ('serviceWorker' in navigator) {
          try {
            const regs = await navigator.serviceWorker.getRegistrations();
            await Promise.all(regs.map((r) => r.update().catch(() => {})));
            swHasWaiting = regs.some((r) => Boolean(r.waiting));
          } catch {
            // ignore
          }
        }

        // 2. Compare deployed build fingerprint directly from server (never cached)
        const remote = await fetchRemoteVersion();
        const isDevMode = CURRENT_BUILD_ID === 'dev' || remote?.buildId === 'dev';

        const versionMismatch = Boolean(
          remote &&
            !isDevMode &&
            remote.buildId !== CURRENT_BUILD_ID
        );

        let alreadyAttemptedBuild: string | null = null;
        try {
          alreadyAttemptedBuild = sessionStorage.getItem(UPDATED_GUARD_KEY);
        } catch {
          // ignore
        }

        if (versionMismatch && remote) {
          setRemoteBuildId(remote.buildId);
          setUpdateAvailable(true);

          // Auto-update immediately when not actively playing (guarded against reload loops)
          if (alreadyAttemptedBuild !== remote.buildId && (!isPlayingRef.current || manual)) {
            await applyUpdate(remote.buildId);
            return;
          }
          if (manual) {
            toastRef.current?.('New version found — tap Update to reload.');
          }
          return;
        }

        if (swHasWaiting) {
          setUpdateAvailable(true);
          if (manual) {
            await applyUpdate(`sw-${Date.now()}`);
            return;
          }
          return;
        }

        if (manual) {
          toastRef.current?.('Tunely is already up to date.');
        }
      } finally {
        checkingRef.current = false;
        setIsChecking(false);
      }
    },
    [applyUpdate]
  );

  // Check automatically on launch, when returning to tab/PWA, when back online, and every 5 minutes
  useEffect(() => {
    const startTimer = window.setTimeout(() => {
      void checkForUpdate(false);
    }, 1200);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdate(false);
      }
    };
    const onFocus = () => {
      void checkForUpdate(false);
    };
    const onOnline = () => {
      void checkForUpdate(false);
    };

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkForUpdate(false);
      }
    }, 5 * 60 * 1000);

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);

    return () => {
      window.clearTimeout(startTimer);
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
    };
  }, [checkForUpdate]);

  return {
    updateAvailable,
    isChecking,
    isUpdating,
    checkForUpdate,
    applyUpdate,
  };
}
