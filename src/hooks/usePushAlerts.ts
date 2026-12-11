import { useCallback, useEffect, useRef, useState } from 'react';
import { offlineCache } from '../services/offlineCache';

export interface LiveAlertNotification {
  id: string;
  matchId: string;
  title: string;
  body: string;
  timestamp: string;
  category: 'goal' | 'momentum' | 'odds_shift' | 'ai_signal';
  read: boolean;
}

function playNotificationTone() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.09, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);
    gain.connect(ctx.destination);

    const osc1 = ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(660, now);
    osc1.frequency.setValueAtTime(880, now + 0.11);
    osc1.connect(gain);
    osc1.start(now);
    osc1.stop(now + 0.36);

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 500);
  } catch {
    // WebAudio blocked prior to gesture — fail safely
  }
}

async function trySystemNotification(title: string, body: string, tag: string) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
    return;
  }

  try {
    if ('serviceWorker' in navigator) {
      const existingReg = await navigator.serviceWorker.getRegistration();
      const swReg =
        existingReg ||
        (await Promise.race<ServiceWorkerRegistration | undefined>([
          navigator.serviceWorker.ready,
          new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 500)),
        ]));
      if (swReg && typeof swReg.showNotification === 'function') {
        const opts: NotificationOptions & { renotify?: boolean; vibrate?: number[] } = {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag,
          renotify: true,
          vibrate: [120, 40, 120],
        };
        await swReg.showNotification(title, opts);
        return;
      }
    }

    // Fallback when SW isn't active (Vite dev / iOS / iframe)
    const notif = new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag,
    });
    notif.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore
      }
      notif.close();
    };
  } catch {
    // Restricted iframe or browser environment — in-app toast already handled
  }
}

export function usePushAlerts(enabled: boolean) {
  const [permission, setPermission] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default',
  );
  const [alerts, setAlerts] = useState<LiveAlertNotification[]>(() => offlineCache.getAlertsLog());
  const [latestToast, setLatestToast] = useState<LiveAlertNotification | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const seenDedupIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (typeof Notification !== 'undefined') {
      setPermission(Notification.permission);
    }
  }, []);

  useEffect(() => {
    offlineCache.saveAlertsLog(alerts);
  }, [alerts]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const dismissToast = useCallback(() => {
    setLatestToast(null);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  const requestPushPermission = useCallback(async () => {
    if (typeof Notification === 'undefined') return 'denied' as NotificationPermission;
    try {
      const res = await Notification.requestPermission();
      setPermission(res);
      return res;
    } catch {
      return permission;
    }
  }, [permission]);

  const dispatchAlert = useCallback(
    async (
      payload: Omit<LiveAlertNotification, 'id' | 'timestamp' | 'read'> & {
        dedupId?: string;
      },
    ) => {
      if (payload.dedupId) {
        if (seenDedupIdsRef.current.has(payload.dedupId)) {
          return null;
        }
        seenDedupIdsRef.current.add(payload.dedupId);
        if (seenDedupIdsRef.current.size > 400) {
          const oldest = seenDedupIdsRef.current.values().next().value;
          if (oldest) seenDedupIdsRef.current.delete(oldest);
        }
      }

      const { dedupId, ...rest } = payload;
      const entry: LiveAlertNotification = {
        ...rest,
        id: dedupId || `alert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        read: false,
      };

      setAlerts((prev) => {
        if (prev.some((item) => item.id === entry.id)) return prev;
        return [entry, ...prev].slice(0, 40);
      });

      if (enabled) {
        setLatestToast(entry);
        if (toastTimerRef.current !== null) {
          window.clearTimeout(toastTimerRef.current);
        }
        toastTimerRef.current = window.setTimeout(() => {
          setLatestToast((cur) => (cur?.id === entry.id ? null : cur));
        }, 6500);

        playNotificationTone();
        try {
          navigator.vibrate?.([100, 50, 100]);
        } catch {
          // ignore
        }

        await trySystemNotification(payload.title, payload.body, entry.id);
      }

      return entry;
    },
    [enabled],
  );

  const markAllRead = useCallback(() => {
    setAlerts((prev) => prev.map((a) => ({ ...a, read: true })));
  }, []);

  const clearAlertsForMatch = useCallback((matchId: string) => {
    setAlerts((prev) => prev.filter((a) => a.matchId !== matchId));
  }, []);

  const pruneUnsubscribedAlerts = useCallback((enabledIds: Set<string>) => {
    setAlerts((prev) => {
      const filtered = prev.filter((a) => enabledIds.has(a.matchId));
      return filtered.length === prev.length ? prev : filtered;
    });
  }, []);

  return {
    permission,
    alerts,
    unreadCount: alerts.filter((a) => !a.read).length,
    latestToast,
    dismissToast,
    requestPushPermission,
    dispatchAlert,
    markAllRead,
    clearAlertsForMatch,
    pruneUnsubscribedAlerts,
  };
}
