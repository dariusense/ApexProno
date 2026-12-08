import { useCallback, useEffect, useState } from 'react';

export interface LiveAlertNotification {
  id: string;
  matchId: string;
  title: string;
  body: string;
  timestamp: string;
  category: 'goal' | 'momentum' | 'odds_shift' | 'ai_signal';
  read: boolean;
}

export function usePushAlerts(enabled: boolean) {
  const [permission, setPermission] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default',
  );
  const [alerts, setAlerts] = useState<LiveAlertNotification[]>([
    {
      id: 'init_alert_1',
      matchId: 'psg_bayern_ucl_01',
      title: 'Signal Momentum · PSG 2-1 Bayern',
      body: 'Indice d’attaque dangereuse PSG à 74% sur les 10 dernières minutes (xG 2.18).',
      timestamp: new Date().toISOString(),
      category: 'momentum',
      read: false,
    },
    {
      id: 'init_alert_2',
      matchId: 'bos_den_nba_02',
      title: 'Variation Cote · Celtics -4.5',
      body: 'La cote domicile passe de 1.62 à 1.54 suite à une série 11-2 dans le Q3.',
      timestamp: new Date(Date.now() - 4 * 60000).toISOString(),
      category: 'odds_shift',
      read: true,
    },
  ]);

  useEffect(() => {
    if (typeof Notification !== 'undefined') {
      setPermission(Notification.permission);
    }
  }, []);

  const requestPushPermission = useCallback(async () => {
    if (typeof Notification === 'undefined') return 'denied' as NotificationPermission;
    const res = await Notification.requestPermission();
    setPermission(res);
    return res;
  }, []);

  const dispatchAlert = useCallback(
    async (payload: Omit<LiveAlertNotification, 'id' | 'timestamp' | 'read'>) => {
      const entry: LiveAlertNotification = {
        ...payload,
        id: `alert_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        read: false,
      };
      setAlerts((prev) => [entry, ...prev].slice(0, 20));

      if (enabled && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          if ('serviceWorker' in navigator) {
            const reg = await navigator.serviceWorker.ready;
            if (reg && typeof reg.showNotification === 'function') {
              await reg.showNotification(payload.title, {
                body: payload.body,
                icon: '/pwa-192x192.png',
                badge: '/pwa-192x192.png',
                tag: payload.matchId,
              });
              return entry;
            }
          }
          new Notification(payload.title, {
            body: payload.body,
            icon: '/pwa-192x192.png',
          });
        } catch {
          // Fallback silently to in-app alert feed if browser blocks SW notification in iframe
        }
      }
      return entry;
    },
    [enabled],
  );

  const markAllRead = useCallback(() => {
    setAlerts((prev) => prev.map((a) => ({ ...a, read: true })));
  }, []);

  return {
    permission,
    alerts,
    unreadCount: alerts.filter((a) => !a.read).length,
    requestPushPermission,
    dispatchAlert,
    markAllRead,
  };
}
