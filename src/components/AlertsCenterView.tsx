import React from 'react';
import { Bell, BellRing, CheckCheck, Radio, Zap } from 'lucide-react';
import type { SportsMatch } from '../shared/sportsData';
import type { AlertSubscriptionItem } from '../services/offlineCache';
import type { LiveAlertNotification } from '../hooks/usePushAlerts';

interface AlertsCenterViewProps {
  matches: SportsMatch[];
  alertSubs: Record<string, AlertSubscriptionItem>;
  notifications: LiveAlertNotification[];
  permission: NotificationPermission;
  onRequestPermission: () => Promise<NotificationPermission>;
  onToggleMatchAlert: (match: SportsMatch) => void;
  onUpdateTrigger: (
    match: SportsMatch,
    trigger: 'goal' | 'momentum' | 'odds_shift' | 'final_whistle',
  ) => void;
  onSendTestAlert: (match: SportsMatch) => void;
  onMarkAllRead: () => void;
}

const TRIGGER_LABELS: {
  id: 'goal' | 'momentum' | 'odds_shift' | 'final_whistle';
  label: string;
}[] = [
  { id: 'goal', label: 'Buts / Points clés' },
  { id: 'momentum', label: 'Bascules Momentum' },
  { id: 'odds_shift', label: 'Mouvement de cotes' },
  { id: 'final_whistle', label: 'Fin de match' },
];

export const AlertsCenterView: React.FC<AlertsCenterViewProps> = ({
  matches,
  alertSubs,
  notifications,
  permission,
  onRequestPermission,
  onToggleMatchAlert,
  onUpdateTrigger,
  onSendTestAlert,
  onMarkAllRead,
}) => {
  return (
    <div className="space-y-6">
      {/* Push Notification Permission Control */}
      <section className="bg-[#131a26] border border-white/10 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <BellRing className="w-4 h-4 text-emerald-400" />
            <span>Alertes Push Temps Réel</span>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            {permission === 'granted'
              ? 'Les notifications système sont autorisées pour vos matchs suivis.'
              : permission === 'denied'
                ? 'Notifications bloquées par le navigateur ; les alertes restent visibles ici en direct.'
                : 'Autorisez les notifications push pour recevoir chaque but, bascule xG et variation de cote.'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {permission !== 'granted' && (
            <button
              type="button"
              onClick={onRequestPermission}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs hover:bg-emerald-400 transition-colors whitespace-nowrap"
            >
              Autoriser les notifications
            </button>
          )}
          {matches[0] && (
            <button
              type="button"
              onClick={() => onSendTestAlert(matches[0])}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-white/15 bg-white/5 text-slate-200 font-medium text-xs flex items-center gap-1.5 hover:bg-white/10 transition-colors whitespace-nowrap"
            >
              <Zap className="w-3.5 h-3.5 text-amber-400" />
              <span>Simuler alerte live</span>
            </button>
          )}
        </div>
      </section>

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Match Subscriptions Configuration */}
        <section className="lg:col-span-7 space-y-3">
          <h3 className="font-display text-2xl font-bold text-white">
            Déclencheurs par Rencontre
          </h3>
          <div className="space-y-3">
            {matches.map((match) => {
              const sub = alertSubs[match.id];
              const isEnabled = !!sub?.enabled;
              const activeTriggers = sub?.triggers || ['goal', 'momentum'];

              return (
                <div
                  key={match.id}
                  className="bg-[#131a26] border border-white/10 rounded-2xl p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-slate-400">
                        {match.status === 'live' && (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                            <Radio className="w-3 h-3" />
                            EN DIRECT
                          </span>
                        )}
                        <span className="truncate">{match.league}</span>
                      </div>
                      <div className="text-sm font-semibold text-white truncate mt-0.5">
                        {match.homeTeam} vs {match.awayTeam}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onToggleMatchAlert(match)}
                      className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors shrink-0 ${
                        isEnabled
                          ? 'bg-emerald-500 text-slate-950'
                          : 'bg-white/5 border border-white/10 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <Bell className="w-3.5 h-3.5" />
                      <span>{isEnabled ? 'Activé' : 'Activer'}</span>
                    </button>
                  </div>

                  {isEnabled && (
                    <div className="flex flex-wrap gap-2 pt-2 border-t border-white/10">
                      {TRIGGER_LABELS.map((t) => {
                        const selected = activeTriggers.includes(t.id);
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => onUpdateTrigger(match, t.id)}
                            className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                              selected
                                ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300'
                                : 'bg-[#0b0f17] border border-white/10 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {t.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Live Alert Feed */}
        <section className="lg:col-span-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-2xl font-bold text-white">Journal des Alertes</h3>
            <button
              type="button"
              onClick={onMarkAllRead}
              className="min-h-[40px] px-3 py-1.5 rounded-lg text-xs text-slate-300 hover:text-white flex items-center gap-1.5 hover:bg-white/5 transition-colors"
            >
              <CheckCheck className="w-4 h-4 text-emerald-400" />
              <span>Tout marquer lu</span>
            </button>
          </div>

          <div className="bg-[#131a26] border border-white/10 rounded-2xl divide-y divide-white/10">
            {notifications.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                Aucune alerte enregistrée pour le moment.
              </div>
            ) : (
              notifications.map((item) => (
                <div key={item.id} className="p-4 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs font-semibold ${
                        item.read ? 'text-slate-300' : 'text-emerald-400'
                      }`}
                    >
                      {item.title}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500 tabular-nums shrink-0">
                      {new Date(item.timestamp).toLocaleTimeString('fr-FR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">{item.body}</p>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
