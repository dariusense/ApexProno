import { useCallback, useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

export function usePWAUpdate() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const updateSWRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);

  useEffect(() => {
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        setNeedRefresh(true);
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        registrationRef.current = registration;
        registration.update().catch(() => {});
      },
    });
    updateSWRef.current = updateSW;

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        registrationRef.current?.update().catch(() => {});
      }
    };

    const interval = setInterval(() => {
      registrationRef.current?.update().catch(() => {});
    }, 3 * 60 * 1000);

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const checkAndForceUpdate = useCallback(async () => {
    setIsUpdating(true);
    try {
      if (registrationRef.current) {
        await registrationRef.current.update().catch(() => {});
      }
      if (typeof caches !== 'undefined') {
        const names = await caches.keys();
        await Promise.all(
          names
            .filter((name) => name.includes('matches-api-cache'))
            .map((name) => caches.delete(name)),
        );
      }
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
