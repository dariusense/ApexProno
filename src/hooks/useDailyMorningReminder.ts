import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { offlineCache } from '../services/offlineCache';
import type { AppLanguage } from '../shared/sportsData';

export const MORNING_REMINDER_MATCH_ID = '__daily_morning_reminder__';

interface ReminderCopy {
  title: string;
  body: string;
}

const REMINDER_COPY: Record<AppLanguage, ReminderCopy> = {
  fr: {
    title: 'Bonjour · Vos pronostics du jour sont prêts',
    body: 'Il est 08h00 : connectez-vous à ApexProno pour découvrir les matchs à forte fiabilité et les analyses IA gratuites.',
  },
  en: {
    title: 'Good morning · Today’s predictions are ready',
    body: 'It’s 8:00 AM: open ApexProno to explore high-reliability picks and free AI match analyses.',
  },
  es: {
    title: 'Buenos días · Tus pronósticos de hoy están listos',
    body: 'Son las 08:00: entra en ApexProno para consultar los partidos más fiables y los análisis IA gratuitos.',
  },
};

function getLocalDateKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMsUntilNextEightAM(now = new Date()): number {
  const target = new Date(now);
  target.setHours(8, 0, 0, 0);
  if (target.getTime() <= now.getTime()) {
    target.setDate(target.getDate() + 1);
  }
  // Guard minimum 1s and cap below 2^31-1 ms
  return Math.min(Math.max(1000, target.getTime() - now.getTime()), 24 * 60 * 60 * 1000);
}

async function sendOsMorningNotification(title: string, body: string, tag: string) {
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
    // Browser/iframe blocked OS notification; in-app banner still runs
  }
}

interface UseDailyMorningReminderOptions {
  language: AppLanguage;
  onTriggerBanner: (payload: { title: string; body: string }) => void;
  onRequestPermission?: () => Promise<NotificationPermission>;
}

export function useDailyMorningReminder({
  language,
  onTriggerBanner,
  onRequestPermission,
}: UseDailyMorningReminderOptions) {
  const [enabled, setEnabled] = useState<boolean>(
    () => offlineCache.getDailyReminderState().enabled,
  );
  const [lastSentDate, setLastSentDate] = useState<string>(
    () => offlineCache.getDailyReminderState().lastSentDate,
  );
  const lastSentRef = useRef(lastSentDate);
  lastSentRef.current = lastSentDate;

  const timezone = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
    } catch {
      return 'Local';
    }
  }, []);

  const copy = REMINDER_COPY[language] || REMINDER_COPY.fr;
  const copyRef = useRef(copy);
  copyRef.current = copy;

  const onTriggerBannerRef = useRef(onTriggerBanner);
  onTriggerBannerRef.current = onTriggerBanner;

  const fireReminder = useCallback(async (isTest = false) => {
    const todayKey = getLocalDateKey();
    const { title, body } = copyRef.current;

    if (!isTest) {
      if (lastSentRef.current === todayKey) return;
      lastSentRef.current = todayKey;
      setLastSentDate(todayKey);
      offlineCache.saveDailyReminderState({ enabled: true, lastSentDate: todayKey });
    }

    onTriggerBannerRef.current({
      title: isTest ? `[Test 08h00] ${title}` : title,
      body,
    });

    await sendOsMorningNotification(
      isTest ? `[Test 08h00] ${title}` : title,
      body,
      isTest ? `apexprono_daily_0800_test_${Date.now()}` : `apexprono_daily_0800_${todayKey}`,
    );
  }, []);

  const checkAndTriggerIfDue = useCallback(() => {
    if (!enabled) return;
    const now = new Date();
    const todayKey = getLocalDateKey(now);
    const hour = now.getHours();

    // Trigger at 08:00 sharp, or catch-up between 08:00 and 11:59 local time
    if (hour >= 8 && hour < 12 && lastSentRef.current !== todayKey) {
      void fireReminder(false);
    }
  }, [enabled, fireReminder]);

  useEffect(() => {
    if (!enabled) return;

    checkAndTriggerIfDue();

    let timeoutId: number | null = null;
    const scheduleNext = () => {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      const delay = getMsUntilNextEightAM(new Date());
      timeoutId = window.setTimeout(() => {
        checkAndTriggerIfDue();
        scheduleNext();
      }, delay);
    };
    scheduleNext();

    const intervalId = window.setInterval(checkAndTriggerIfDue, 60 * 1000);
    const onWake = () => {
      if (document.visibilityState === 'visible') {
        checkAndTriggerIfDue();
      }
    };

    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);

    return () => {
      if (timeoutId !== null) window.clearTimeout(timeoutId);
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
    };
  }, [enabled, checkAndTriggerIfDue]);

  const toggleEnabled = useCallback(
    async (next: boolean) => {
      setEnabled(next);
      offlineCache.saveDailyReminderState({
        enabled: next,
        lastSentDate: lastSentRef.current,
      });
      if (next && onRequestPermission) {
        try {
          if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
            await onRequestPermission();
          }
        } catch {
          // ignore
        }
      }
    },
    [onRequestPermission],
  );

  const sendTestReminder = useCallback(async () => {
    if (onRequestPermission && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try {
        await onRequestPermission();
      } catch {
        // ignore
      }
    }
    await fireReminder(true);
  }, [fireReminder, onRequestPermission]);

  return {
    enabled,
    timezone,
    lastSentDate,
    toggleEnabled,
    sendTestReminder,
  };
}
