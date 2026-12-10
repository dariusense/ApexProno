import { useCallback, useEffect, useRef, useState } from 'react';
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

export function usePWAUpdate() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const updateSWRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const hadControllerRef = useRef<boolean>(
    typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      Boolean(navigator.serviceWorker.controller),
  );
  const reloadingRef = useRef(false);

  useEffect(() => {
    // Only register Service Worker in production builds to avoid dev-mode SW module errors
    if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    const handleControllerChange = () => {
      // Only reload when replacing an already-active SW (never on initial install)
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

    let updateSW: ((reloadPage?: boolean) => Promise<void>) | null = null;
    try {
      updateSW = registerSW({
        immediate: true,
        onNeedRefresh() {
          setNeedRefresh(true);
          if (updateSWRef.current) {
            void updateSWRef.current(true);
          }
        },
        onRegisteredSW(_swUrl, registration) {
          if (!registration) return;
          registrationRef.current = registration;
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
      registrationRef.current?.update().catch(() => {});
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

  const checkAndForceUpdate = useCallback(async () => {
    setIsUpdating(true);
    try {
      if (registrationRef.current) {
        await registrationRef.current.update().catch(() => {});
      }
      await purgeRuntimeCaches();
      if (updateSWRef.current) {
        await updateSWRef.current(true);
      }
      window.location.reload();
    } finally {
      setIsUpdating(false);
    }
  }, []);

  return {
    needRefresh,
    isUpdating,
    checkAndForceUpdate,
  };
}
