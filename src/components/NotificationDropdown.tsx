import React, { useEffect, useRef } from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  ChevronRight,
  Clock,
  Radio,
  X,
} from 'lucide-react';
import type { SportsMatch } from '../shared/sportsData';
import type { AlertSubscriptionItem } from '../services/offlineCache';
import type { LiveAlertNotification } from '../hooks/usePushAlerts';

interface NotificationDropdownProps {
  isOpen: boolean;
  onClose: () => void;
  matches: SportsMatch[];
  alertSubs: Record<string, AlertSubscriptionItem>;
  notifications: LiveAlertNotification[];
  permission: NotificationPermission;
  pushAlertsEnabled: boolean;
  onToggleGlobalPush: (enabled: boolean) => void;
  onRequestPermission: () => Promise<NotificationPermission>;
  onToggleMatchAlert: (match: SportsMatch) => void;
  onUpdateTrigger: (
    match: SportsMatch,
    trigger: 'goal' | 'momentum' | 'odds_shift' | 'final_whistle',
  ) => void;
  onMarkAllRead: () => void;
  onSelectMatch: (match: SportsMatch) => void;
  dailyReminderEnabled?: boolean;
  dailyReminderTimezone?: string;
  onToggleDailyReminder?: (enabled: boolean) => void;
  onTestDailyReminder?: () => void;
}

const TRIGGER_LABELS: {
  id: 'goal' | 'momentum' | 'odds_shift' | 'final_whistle';
  label: string;
}[] = [
  { id: 'goal', label: 'Buts' },
  { id: 'momentum', label: 'Momentum' },
  { id: 'odds_shift', label: 'Cotes' },
  { id: 'final_whistle', label: 'Fin' },
];

export const NotificationDropdown: React.FC<NotificationDropdownProps> = ({
  isOpen,
  onClose,
  matches,
  alertSubs,
  notifications,
  permission,
  pushAlertsEnabled,
  onToggleGlobalPush,
  onRequestPermission,
  onToggleMatchAlert,
  onUpdateTrigger,
  onMarkAllRead,
  onSelectMatch,
  dailyReminderEnabled = true,
  dailyReminderTimezone = 'Local',
  onToggleDailyReminder,
  onTestDailyReminder,
}) => {
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-notif-trigger="true"]')) return;
      if (panelRef.current && !panelRef.current.contains(target)) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const enabledSubs = Object.values(alertSubs).filter((s) => Boolean(s?.enabled));
  const enabledMatchIds = new Set(enabledSubs.map((s) => s.matchId));

  const activatedEntries = enabledSubs
    .map((sub) => {
      const liveMatch = matches.find((m) => m.id === sub.matchId);
      return { sub, match: liveMatch };
    })
    .sort((a, b) => {
      const statusWeight = (m?: SportsMatch) =>
        m?.status === 'live' ? 0 : m?.status === 'upcoming' ? 1 : 2;
      return statusWeight(a.match) - statusWeight(b.match);
    });

  const subscribedNotifications = notifications.filter((n) => enabledMatchIds.has(n.matchId));
  const unreadSubscribed = subscribedNotifications.filter((n) => !n.read).length;

  return (
    <div
      ref={panelRef}
      role="region"
      aria-label="Notifications des matchs activés"
      className="fixed top-14 md:top-[68px] left-3 right-3 md:left-auto md:right-6 md:w-[440px] max-h-[78dvh] z-50 rounded-2xl bg-[#131a26] border border-white/15 shadow-2xl flex flex-col overflow-hidden"
    >
      {/* Dropdown Header */}
      <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2 bg-[#0b0f17]/70">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold text-white">
            <BellRing className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="truncate">
              Notifications Live ({activatedEntries.length})
            </span>
          </div>
          <div className="text-[11px] text-slate-400 truncate mt-0.5">
            {permission === 'granted'
              ? 'Push temps réel activé'
              : 'Bannière live & son actifs'}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {permission !== 'granted' && (
            <button
              type="button"
              onClick={() => void onRequestPermission()}
              className="min-h-[36px] px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 font-semibold text-[11px] hover:bg-emerald-400 transition-colors whitespace-nowrap"
            >
              Activer Push
            </button>
          )}
          <button
            type="button"
            onClick={() => onToggleGlobalPush(!pushAlertsEnabled)}
            className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors whitespace-nowrap ${
              pushAlertsEnabled
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
            }`}
          >
            {pushAlertsEnabled ? 'Son ON' : 'Son OFF'}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer les notifications"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-white/5 text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Daily 08:00 Reminder Bar */}
      {onToggleDailyReminder && (
        <div className="px-4 py-2.5 border-b border-white/10 bg-[#0e141f] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
              <Clock className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-white truncate">
                Rappel quotidien · 08h00
              </div>
              <div className="text-[10px] text-slate-400 truncate">
                Fuseau : {dailyReminderTimezone}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onTestDailyReminder && (
              <button
                type="button"
                onClick={onTestDailyReminder}
                className="min-h-[30px] px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-[10px] font-semibold text-slate-200 hover:bg-white/10 transition-colors whitespace-nowrap"
              >
                Tester
              </button>
            )}
            <button
              type="button"
              onClick={() => onToggleDailyReminder(!dailyReminderEnabled)}
              aria-pressed={dailyReminderEnabled}
              className={`min-h-[30px] px-2.5 py-1 rounded-lg border text-[10px] font-semibold transition-colors whitespace-nowrap ${
                dailyReminderEnabled
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                  : 'bg-white/5 border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              {dailyReminderEnabled ? 'Activé' : 'Désactivé'}
            </button>
          </div>
        </div>
      )}

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto overscroll-contain divide-y divide-white/10">
        {activatedEntries.length === 0 ? (
          <div className="p-6 text-center space-y-2">
            <Bell className="w-6 h-6 text-slate-500 mx-auto" />
            <div className="text-sm font-semibold text-white">
              Aucun match activé en notification
            </div>
            <p className="text-xs text-slate-400 leading-relaxed max-w-xs mx-auto">
              Appuyez sur l’icône cloche d’un match pour afficher son score en direct ici et
              recevoir ses alertes push instantanées.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/10">
            {activatedEntries.map(({ sub, match }) => {
              const activeTriggers = sub.triggers || ['goal', 'momentum', 'final_whistle'];
              const fallbackMatch: SportsMatch = match || {
                id: sub.matchId,
                sport: 'football',
                league: 'Match suivi',
                country: 'International',
                status: 'upcoming',
                matchDate: '',
                matchDateLabel: '',
                minuteOrTime: '--:--',
                homeTeam: sub.matchTitle.split(' vs ')[0] || sub.matchTitle,
                awayTeam: sub.matchTitle.split(' vs ')[1] || '',
                homeShort: 'DOM',
                awayShort: 'EXT',
                homeScore: 0,
                awayScore: 0,
                homeForm: ['W', 'D', 'W', 'L', 'W'],
                awayForm: ['D', 'W', 'L', 'W', 'D'],
                h2hSummary: '',
                tacticalContext: '',
                stats: {
                  possessionHome: 50,
                  possessionAway: 50,
                  xgHome: 1.2,
                  xgAway: 1.1,
                  shotsOnTargetHome: 3,
                  shotsOnTargetAway: 2,
                  dangerAttacksHome: 25,
                  dangerAttacksAway: 22,
                  efficiencyIndexHome: 70,
                  efficiencyIndexAway: 68,
                },
                odds: {
                  home: 2.1,
                  draw: 3.3,
                  away: 3.2,
                  overLine: 'Plus de 2,5 buts',
                  overOdds: 1.88,
                  bttsOdds: 1.75,
                  trend: 'stable',
                },
                momentumSeries: [],
                aiBaselineWinProb: { home: 40, draw: 28, away: 32 },
                isPremiumFeatured: false,
              };

              return (
                <div
                  key={sub.matchId}
                  onClick={() => {
                    onSelectMatch(fallbackMatch);
                    onClose();
                  }}
                  className="p-3.5 hover:bg-white/[0.03] transition-colors cursor-pointer space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5 text-[11px] text-slate-400 truncate">
                        {match?.status === 'live' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold shrink-0">
                            <Radio className="w-3 h-3" />
                            <span>{match.minuteOrTime}</span>
                          </span>
                        ) : match?.status === 'finished' ? (
                          <span className="text-slate-300 font-semibold shrink-0">Terminé</span>
                        ) : (
                          <span className="font-mono text-amber-300 tabular-nums shrink-0">
                            {match?.minuteOrTime || 'Programmé'}
                          </span>
                        )}
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{match?.league || 'Compétition'}</span>
                      </div>

                      <div className="text-xs sm:text-sm font-semibold text-white truncate">
                        {match ? `${match.homeTeam} vs ${match.awayTeam}` : sub.matchTitle}
                      </div>
                    </div>

                    {/* Score & Disable Notification */}
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="px-2.5 py-1 rounded-lg bg-[#0b0f17] border border-white/10 font-mono text-sm font-bold tabular-nums text-white">
                        {match
                          ? match.status === 'upcoming'
                            ? '0 – 0'
                            : `${match.homeScore} – ${match.awayScore}`
                          : '–'}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleMatchAlert(fallbackMatch);
                        }}
                        aria-label={`Désactiver la notification pour ${sub.matchTitle}`}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-white/5 border border-white/10 text-slate-300 hover:text-rose-400 hover:border-rose-500/40 transition-colors"
                      >
                        <BellOff className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Per-match Push Triggers */}
                  <div
                    className="flex items-center gap-1.5 flex-wrap"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {TRIGGER_LABELS.map((tr) => {
                      const active = activeTriggers.includes(tr.id);
                      return (
                        <button
                          key={tr.id}
                          type="button"
                          onClick={() => onUpdateTrigger(fallbackMatch, tr.id)}
                          className={`px-2 py-1 rounded-md text-[10px] font-medium transition-colors ${
                            active
                              ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300'
                              : 'bg-[#0b0f17] border border-white/10 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {tr.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Recent Real-Time Push Events for Activated Matches Only */}
        {subscribedNotifications.length > 0 && (
          <div className="p-3.5 bg-[#0b0f17]/50 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-300">
                Dernières alertes reçues ({subscribedNotifications.length})
              </span>
              {unreadSubscribed > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>Tout lu</span>
                </button>
              )}
            </div>

            <div className="space-y-2">
              {subscribedNotifications.slice(0, 8).map((item) => {
                const matched = matches.find((m) => m.id === item.matchId);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (matched) {
                        onSelectMatch(matched);
                        onClose();
                      }
                    }}
                    className="w-full text-left p-2.5 rounded-xl bg-[#131a26] border border-white/10 hover:border-emerald-500/35 transition-colors space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-xs font-semibold truncate flex items-center gap-1 ${
                          item.read ? 'text-slate-300' : 'text-emerald-400'
                        }`}
                      >
                        <span className="truncate">{item.title}</span>
                        {matched && <ChevronRight className="w-3 h-3 shrink-0" />}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500 tabular-nums shrink-0">
                        {new Date(item.timestamp).toLocaleTimeString('fr-FR', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-snug line-clamp-2">
                      {item.body}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
