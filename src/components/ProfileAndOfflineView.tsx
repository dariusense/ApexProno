import React from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  Cloud,
  Crown,
  LogIn,
  LogOut,
  Trash2,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import {
  FREE_DAILY_AI_LIMIT,
  evaluatePickOutcome,
  type SaasQuotaStatus,
  type SportsMatch,
} from '../shared/sportsData';
import type { LocalUserPreferences, SavedPickItem } from '../services/offlineCache';
import { SupportContactCard } from './SupportContactCard';

interface ProfileAndOfflineViewProps {
  user: User | null;
  authReady: boolean;
  prefs: LocalUserPreferences;
  saasQuota?: SaasQuotaStatus;
  picks: SavedPickItem[];
  matches: SportsMatch[];
  isOnline: boolean;
  manualOfflineMode: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onSettlePick: (pickId: string, status: 'won' | 'lost') => void;
  onDeletePick: (pickId: string) => void;
  onToggleManualOffline: (offline: boolean) => void;
  onOpenPremium?: () => void;
}

export const ProfileAndOfflineView: React.FC<ProfileAndOfflineViewProps> = ({
  user,
  authReady,
  prefs,
  saasQuota,
  picks,
  matches,
  isOnline,
  manualOfflineMode,
  onSignIn,
  onSignOut,
  onSettlePick,
  onDeletePick,
  onToggleManualOffline,
  onOpenPremium,
}) => {
  const isPremium = prefs.subscriptionTier === 'premium';

  return (
    <div className="space-y-6">
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Account & Offline Mode */}
        <section className="lg:col-span-5 space-y-4">
          <div className="bg-[#131a26] border border-white/10 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-2xl font-bold text-white">Compte & Synchronisation</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {user
                    ? `Connecté : ${user.displayName || user.email}`
                    : 'Synchronisez vos pronostics et préférences entre vos appareils'}
                </p>
              </div>
              <Cloud className="w-5 h-5 text-emerald-400 shrink-0" />
            </div>

            {authReady && (
              <div>
                {user ? (
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-white/15 bg-white/5 text-slate-200 text-xs font-semibold flex items-center justify-center gap-2 hover:bg-white/10 transition-colors"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Se déconnecter</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-xl bg-emerald-500 text-slate-950 text-sm font-semibold flex items-center justify-center gap-2 hover:bg-emerald-400 transition-colors"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>Connexion Google (Sync Cloud)</span>
                  </button>
                )}
              </div>
            )}

            {/* SaaS Plan & Quota Card */}
            <div className="p-3.5 rounded-xl bg-[#0b0f17] border border-white/10 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                  <Crown className={`w-3.5 h-3.5 ${isPremium ? 'text-amber-400' : 'text-emerald-400'}`} />
                  <span>{isPremium ? 'Plan Pro Élite · Actif' : 'Plan Starter · Gratuit (0 €/mois)'}</span>
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                  {isPremium
                    ? 'Analyses IA & stratégies illimitées'
                    : `Quota IA : ${saasQuota?.usedToday ?? 0}/${saasQuota?.dailyLimit ?? FREE_DAILY_AI_LIMIT} analyses aujourd’hui`}
                </div>
              </div>
              {!isPremium && onOpenPremium && (
                <button
                  type="button"
                  onClick={onOpenPremium}
                  className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-400 text-slate-950 text-xs font-bold hover:bg-amber-300 transition-colors shrink-0"
                >
                  Pro Élite
                </button>
              )}
            </div>

            <div className="pt-4 border-t border-white/10">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  {isOnline ? (
                    <Wifi className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <WifiOff className="w-4 h-4 text-amber-400" />
                  )}
                  <span>Mode Hors-Ligne (Cache Local)</span>
                </div>
                <button
                  type="button"
                  onClick={() => onToggleManualOffline(!manualOfflineMode)}
                  className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                    manualOfflineMode
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-white/5 border border-white/15 text-slate-200 hover:bg-white/10'
                  }`}
                >
                  {manualOfflineMode ? 'Désactiver simulation' : 'Tester hors-ligne'}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Tracked Picks History */}
        <section className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-2xl font-bold text-white">
              Mes Pronostics Suivis ({picks.length})
            </h3>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              Gagnés : {picks.filter((p) => p.status === 'won').length} · En cours :{' '}
              {picks.filter((p) => p.status === 'pending').length}
            </span>
          </div>

          {picks.length === 0 ? (
            <div className="bg-[#131a26] border border-white/10 rounded-2xl p-8 text-center text-sm text-slate-400">
              Aucun pronostic suivi pour le moment. Sélectionnez un match et appuyez sur « Suivre ce prono » pour démarrer votre historique.
            </div>
          ) : (
            <div className="space-y-3">
              {picks.map((pick) => {
                const linkedMatch = matches.find((m) => m.id === pick.matchId);
                const autoOutcome = linkedMatch ? evaluatePickOutcome(pick.market, linkedMatch) : null;
                const effectiveStatus =
                  pick.status !== 'pending'
                    ? pick.status
                    : autoOutcome ?? 'pending';

                const statusLabel =
                  effectiveStatus === 'won'
                    ? 'Gagné'
                    : effectiveStatus === 'lost'
                      ? 'Perdu'
                      : effectiveStatus === 'void'
                        ? 'Annulé'
                        : 'En cours';

                return (
                  <div
                    key={pick.id}
                    className="bg-[#131a26] border border-white/10 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="text-xs text-slate-400 flex flex-wrap items-center gap-1.5">
                        <span>{pick.sport.toUpperCase()}</span>
                        <span aria-hidden="true">·</span>
                        <span>Fiabilité {pick.confidence}%</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            effectiveStatus === 'won'
                              ? 'text-emerald-400'
                              : effectiveStatus === 'lost'
                                ? 'text-rose-400'
                                : 'text-amber-300'
                          }`}
                        >
                          {effectiveStatus === 'won' && <CheckCircle2 className="w-3.5 h-3.5" />}
                          {effectiveStatus === 'lost' && <XCircle className="w-3.5 h-3.5" />}
                          <span>Statut : {statusLabel}</span>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-sm font-semibold text-white truncate">
                          {pick.matchTitle}
                        </div>
                        {linkedMatch && (
                          <div className="font-mono text-xs font-bold tabular-nums shrink-0 px-2.5 py-0.5 rounded-lg bg-[#0b0f17] border border-white/10 text-slate-100">
                            {linkedMatch.status === 'live'
                              ? `Score ${linkedMatch.homeScore} – ${linkedMatch.awayScore} · ${linkedMatch.minuteOrTime}`
                              : linkedMatch.status === 'finished'
                                ? `Score final ${linkedMatch.homeScore} – ${linkedMatch.awayScore}`
                                : `Coup d’envoi ${linkedMatch.minuteOrTime}`}
                          </div>
                        )}
                      </div>

                      <div className="text-xs text-slate-300 font-mono tabular-nums">
                        {pick.market} · Cote {pick.odds.toFixed(2)} · Mise {pick.stake} €
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {effectiveStatus === 'pending' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => onSettlePick(pick.id, 'won')}
                            className="min-h-[44px] px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-medium flex items-center gap-1 hover:bg-emerald-500/25 transition-colors"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Gagné</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onSettlePick(pick.id, 'lost')}
                            className="min-h-[44px] px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-medium flex items-center gap-1 hover:bg-rose-500/25 transition-colors"
                          >
                            <XCircle className="w-4 h-4" />
                            <span>Perdu</span>
                          </button>
                        </>
                      ) : (
                        <div
                          className={`min-h-[40px] px-3.5 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${
                            effectiveStatus === 'won'
                              ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                              : effectiveStatus === 'lost'
                                ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
                                : 'bg-white/5 border-white/10 text-slate-300'
                          }`}
                        >
                          {effectiveStatus === 'won' && <CheckCircle2 className="w-4 h-4" />}
                          {effectiveStatus === 'lost' && <XCircle className="w-4 h-4" />}
                          <span>{statusLabel}</span>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeletePick(pick.id)}
                        aria-label="Supprimer le pronostic"
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-white/5 text-slate-400 hover:text-rose-300 hover:bg-white/10 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <SupportContactCard user={user} isOnline={isOnline} onSignIn={onSignIn} />
    </div>
  );
};
