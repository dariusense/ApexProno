import React from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  Cloud,
  Crown,
  LogIn,
  LogOut,
  RefreshCw,
  Sliders,
  Star,
  Trash2,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import {
  AVAILABLE_LEAGUES,
  FREE_DAILY_AI_LIMIT,
  evaluatePickOutcome,
  type AppLanguage,
  type RiskProfile,
  type SaasQuotaStatus,
  type SportId,
  type SportsMatch,
} from '../shared/sportsData';
import { LANGUAGE_OPTIONS } from '../i18n/translations';
import type { LocalUserPreferences, SavedPickItem } from '../services/offlineCache';
import { PWAInstallButton } from './PWAInstallButton';
import { SupportContactCard } from './SupportContactCard';

interface ProfileAndOfflineViewProps {
  user: User | null;
  authReady: boolean;
  prefs: LocalUserPreferences;
  saasQuota?: SaasQuotaStatus;
  language: AppLanguage;
  onChangeLanguage: (lang: AppLanguage) => void;
  picks: SavedPickItem[];
  matches: SportsMatch[];
  isOnline: boolean;
  manualOfflineMode: boolean;
  lastSync: string | null;
  needAppRefresh?: boolean;
  isUpdatingApp?: boolean;
  isRefreshingMatches?: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onUpdatePrefs: (patch: Partial<LocalUserPreferences>) => void;
  onSettlePick: (pickId: string, status: 'won' | 'lost') => void;
  onDeletePick: (pickId: string) => void;
  onToggleManualOffline: (offline: boolean) => void;
  onForceAppUpdate?: () => void;
  onRefreshMatches?: () => void;
  onOpenPremium?: () => void;
}

const SPORTS_OPTIONS: { id: SportId; label: string }[] = [
  { id: 'football', label: 'Football · Grands Championnats & Coupes' },
];

const RISK_OPTIONS: { id: RiskProfile; label: string; desc: string }[] = [
  { id: 'prudent', label: 'Prudent', desc: 'Priorité aux cotes sûres & Kelly 0.25x' },
  { id: 'equilibre', label: 'Équilibré', desc: 'Compromis EV+ & Kelly 0.45x' },
  { id: 'audacieux', label: 'Audacieux', desc: 'Value bets à forte cote & Kelly 0.70x' },
];

export const ProfileAndOfflineView: React.FC<ProfileAndOfflineViewProps> = ({
  user,
  authReady,
  prefs,
  saasQuota,
  language,
  onChangeLanguage,
  picks,
  matches,
  isOnline,
  manualOfflineMode,
  lastSync,
  needAppRefresh,
  isUpdatingApp,
  isRefreshingMatches,
  onSignIn,
  onSignOut,
  onUpdatePrefs,
  onSettlePick,
  onDeletePick,
  onToggleManualOffline,
  onForceAppUpdate,
  onRefreshMatches,
  onOpenPremium,
}) => {
  const isPremium = prefs.subscriptionTier === 'premium';
  const toggleSport = (sportId: SportId) => {
    const exists = prefs.favoriteSports.includes(sportId);
    const next = exists
      ? prefs.favoriteSports.filter((s) => s !== sportId)
      : [...prefs.favoriteSports, sportId];
    onUpdatePrefs({ favoriteSports: next });
  };

  const toggleLeague = (leagueName: string) => {
    const exists = prefs.favoriteLeagues.includes(leagueName);
    if (!exists && prefs.favoriteLeagues.length >= 10) return;
    const next = exists
      ? prefs.favoriteLeagues.filter((l) => l !== leagueName)
      : [...prefs.favoriteLeagues, leagueName];
    onUpdatePrefs({ favoriteLeagues: next });
  };

  return (
    <div className="space-y-6">
      <div className="grid lg:grid-cols-12 gap-6">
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

            <div className="pt-4 border-t border-white/10 space-y-3">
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
              <p className="text-xs text-slate-400 leading-relaxed">
                Les matchs, statistiques, décisions IA et votre coupon restent consultables même sans réseau.
                {lastSync && (
                  <>
                    {' '}
                    Dernière synchro :{' '}
                    <span className="font-mono text-slate-300">
                      {new Date(lastSync).toLocaleTimeString('fr-FR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                    .
                  </>
                )}
              </p>

              <div className="grid sm:grid-cols-2 gap-2 pt-1">
                {onRefreshMatches && (
                  <button
                    type="button"
                    disabled={!isOnline || isRefreshingMatches}
                    onClick={onRefreshMatches}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-white/5 border border-white/15 text-slate-200 text-xs font-semibold flex items-center justify-center gap-2 hover:bg-white/10 disabled:opacity-50 transition-colors"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 text-emerald-400 ${isRefreshingMatches ? 'animate-spin' : ''}`} />
                    <span>{isRefreshingMatches ? 'Actualisation...' : 'Actualiser matchs'}</span>
                  </button>
                )}
                {onForceAppUpdate && (
                  <button
                    type="button"
                    disabled={isUpdatingApp}
                    onClick={onForceAppUpdate}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                      needAppRefresh
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400 hover:bg-emerald-400'
                        : 'bg-white/5 border-white/15 text-slate-200 hover:bg-white/10'
                    }`}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isUpdatingApp ? 'animate-spin' : ''}`} />
                    <span>{isUpdatingApp ? 'Mise à jour...' : 'Mettre à jour l’app'}</span>
                  </button>
                )}
              </div>

              <div className="pt-2">
                <PWAInstallButton variant="full" />
              </div>
            </div>
          </div>

          {/* Personalized Algorithm Settings */}
          <div className="bg-[#131a26] border border-white/10 rounded-2xl p-5 space-y-5">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-emerald-400" />
              <h3 className="font-display text-2xl font-bold text-white">
                Algorithme Personnalisé
              </h3>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-300">Profil de risque</div>
              <div className="grid gap-2">
                {RISK_OPTIONS.map((opt) => {
                  const active = prefs.riskProfile === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdatePrefs({ riskProfile: opt.id })}
                      className={`min-h-[48px] px-4 py-2.5 rounded-xl border text-left transition-colors ${
                        active
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-white'
                          : 'bg-[#0b0f17] border-white/10 text-slate-300 hover:bg-white/5'
                      }`}
                    >
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-300">Langue de l’application</div>
              <div className="grid grid-cols-3 gap-2">
                {LANGUAGE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeLanguage(opt.id)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                      language === opt.id
                        ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                        : 'bg-[#0b0f17] border-white/10 text-slate-300 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-300">Discipline ciblée</span>
                <div className="flex items-center gap-3">
                  {(prefs.favoriteSports.length > 0 || prefs.favoriteLeagues.length > 0) && (
                    <button
                      type="button"
                      onClick={() => onUpdatePrefs({ favoriteSports: [], favoriteLeagues: [] })}
                      className="text-rose-300 hover:text-rose-200 underline text-[11px]"
                    >
                      Tout décocher
                    </button>
                  )}
                  <span className="font-mono text-emerald-400 tabular-nums">100% Football</span>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2">
                {SPORTS_OPTIONS.map((s) => {
                  const active = prefs.favoriteSports.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => toggleSport(s.id)}
                      className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 transition-colors ${
                        active
                          ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                          : 'bg-[#0b0f17] border-white/10 text-slate-400 hover:text-white'
                      }`}
                    >
                      <span>{s.label}</span>
                      <Star
                        className={`w-3.5 h-3.5 shrink-0 ${
                          active ? 'text-amber-400 fill-amber-400' : 'text-slate-600'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-300">Ligues favorites (priorité maximale)</span>
                <span className="font-mono text-slate-400 tabular-nums">
                  {prefs.favoriteLeagues.length} sélectionnée{prefs.favoriteLeagues.length > 1 ? 's' : ''}
                </span>
              </div>
              <div className="grid gap-2">
                {AVAILABLE_LEAGUES.map((lg) => {
                  const active = prefs.favoriteLeagues.includes(lg.name);
                  return (
                    <button
                      key={lg.name}
                      type="button"
                      onClick={() => toggleLeague(lg.name)}
                      className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 transition-colors ${
                        active
                          ? 'bg-amber-500/10 border-amber-500/40 text-amber-200'
                          : 'bg-[#0b0f17] border-white/10 text-slate-300 hover:text-white'
                      }`}
                    >
                      <span className="truncate">
                        {lg.name} <span className="text-slate-500">· {lg.country}</span>
                      </span>
                      <Star
                        className={`w-3.5 h-3.5 shrink-0 ${
                          active ? 'text-amber-400 fill-amber-400' : 'text-slate-600'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="block space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-slate-300 font-medium">Capital Bankroll (€)</span>
                <span className="font-mono font-semibold text-emerald-400 tabular-nums">
                  {prefs.bankroll} €
                </span>
              </div>
              <input
                type="range"
                min="100"
                max="5000"
                step="50"
                value={prefs.bankroll}
                onChange={(e) => onUpdatePrefs({ bankroll: Number(e.target.value) })}
                className="w-full accent-emerald-500 min-h-[44px]"
              />
            </label>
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
