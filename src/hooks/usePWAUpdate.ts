import { useEffect, useRef } from 'react';
import { registerSW } from 'virtual:pwa-register';

async function purgeRuntimeCaches() {
  if (typeof caches === 'undefined') return;
  try {
    const names = await caches.keys();
    await Promise.all(
      names
        .filter((name) => name.includes('matches-api-cache') || name.includes('workbox-runtime'))
        .map((name) => caches.delete(name)),
    );
  } catch {
    // Non-fatal cache cleanup
  }
}

/**
 * Automatically checks and applies Service Worker / app updates on startup
 * and when the app/site regains focus, without displaying any manual button.
 */
export function usePWAUpdate() {
  const updateSWRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const hadControllerRef = useRef<boolean>(
    typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      Boolean(navigator.serviceWorker.controller),
  );
  const reloadingRef = useRef(false);

  useEffect(() => {
    if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    const handleControllerChange = () => {
      if (!hadControllerRef.current) {
        hadControllerRef.current = true;
        return;
      }
      if (reloadingRef.current) return;
      reloadingRef.current = true;
      void purgeRuntimeCaches().finally(() => {
        window.location.reload();
      });
    };

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);

    const applyUpdate = () => {
      void purgeRuntimeCaches().finally(() => {
        if (updateSWRef.current) {
          void updateSWRef.current(true);
        }
      });
    };

    let updateSW: ((reloadPage?: boolean) => Promise<void>) | null = null;
    try {
      updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
          applyUpdate();
        },
        onRegisteredSW(_swUrl, registration) {
          if (!registration) return;
          registrationRef.current = registration;
          // Immediately apply any pending update at launch
          if (registration.waiting) {
            applyUpdate();
            return;
          }
          registration.update().catch(() => {});
        },
        onRegisterError() {
          // Non-fatal in constrained webviews
        },
      });
    } catch {
      return () => {
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      };
    }
    updateSWRef.current = updateSW;

    const triggerCheck = () => {
      const reg = registrationRef.current;
      if (!reg) return;
      if (reg.waiting) {
        applyUpdate();
        return;
      }
      reg.update().catch(() => {});
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerCheck();
      }
    };

    const interval = window.setInterval(triggerCheck, 60 * 1000);

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', triggerCheck);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', triggerCheck);
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
    };
  }, []);
}
