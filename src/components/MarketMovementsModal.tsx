import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  Crown,
  Lock,
  RefreshCw,
  ShieldCheck,
  Target,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  FREE_DAILY_AI_LIMIT,
  computeMatchSafetyProfile,
  type MarketMovementMatch,
  type MarketMovementsResponse,
  type SaasQuotaStatus,
  type SportsMatch,
} from '../shared/sportsData';

interface MarketMovementsModalProps {
  isOpen: boolean;
  onClose: () => void;
  isPremium: boolean;
  isQuotaExhausted: boolean;
  saasQuota?: SaasQuotaStatus;
  unlockedMatchIds?: string[];
  isOnline: boolean;
  onSelectMatch: (match: SportsMatch) => void;
  onOpenPremium: () => void;
}

export const MarketMovementsModal: React.FC<MarketMovementsModalProps> = ({
  isOpen,
  onClose,
  isPremium,
  isQuotaExhausted,
  saasQuota,
  unlockedMatchIds = [],
  isOnline,
  onSelectMatch,
  onOpenPremium,
}) => {
  const [movements, setMovements] = useState<MarketMovementMatch[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatedTime, setUpdatedTime] = useState<string>('');

  const isLocked = !isPremium && isQuotaExhausted;

  const fetchMovements = useCallback(
    async (force = false) => {
      if (!isOnline || isLocked) return;
      setIsLoading(true);
      setError(null);
      try {
        const resp = await fetch(`/api/market-movements${force ? '?force=1' : ''}`, {
          cache: 'no-store',
        });
        if (!resp.ok) {
          throw new Error(`Impossible de charger les cotes (HTTP ${resp.status}).`);
        }
        const data = (await resp.json()) as MarketMovementsResponse;
        setMovements(Array.isArray(data.movements) ? data.movements.slice(0, 5) : []);
        setUpdatedTime(
          new Date(data.serverTime || Date.now()).toLocaleTimeString('fr-FR', {
            hour: '2-digit',
            minute: '2-digit',
          }),
        );
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Erreur lors du chargement des mouvements de cotes.',
        );
      } finally {
        setIsLoading(false);
      }
    },
    [isOnline, isLocked],
  );

  useEffect(() => {
    if (!isOpen || isLocked) return;
    void fetchMovements(false);
  }, [isOpen, isLocked, fetchMovements]);

  if (!isOpen) return null;

  const effectiveUnlocked = (
    unlockedMatchIds.length > 0 ? unlockedMatchIds : saasQuota?.unlockedMatchIds || []
  ).slice(0, FREE_DAILY_AI_LIMIT);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end lg:items-center justify-center bg-black/75 backdrop-blur-sm overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-label="Mouvements de cotes et scores exacts probables"
    >
      <div className="w-full max-w-full lg:max-w-4xl max-h-[94dvh] bg-[#131a26] border-t lg:border border-white/10 rounded-t-3xl lg:rounded-3xl flex flex-col overflow-hidden">
        <div className="lg:hidden pt-3 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-slate-700" />
        </div>

        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-emerald-400 font-semibold">
              <TrendingUp className="w-4 h-4 shrink-0" />
              <span>Flux Bookmaker Réel · Top 5 Variations Ouverture / Actuel</span>
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white truncate mt-0.5">
              Mouvements de Cotes &amp; Scores Exacts
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isLocked && (
              <button
                type="button"
                disabled={isLoading || !isOnline}
                onClick={() => void fetchMovements(true)}
                aria-label="Actualiser les mouvements de cotes"
                className="min-h-[44px] min-w-[44px] px-3 rounded-xl border border-white/10 bg-white/5 text-slate-200 hover:bg-white/10 disabled:opacity-50 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Actualiser</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-white/5 text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4">
          {isLocked ? (
            <div className="rounded-2xl bg-[#0b0f17] border border-amber-500/35 p-5 sm:p-6 space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-400 flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div className="space-y-1.5">
                  <div className="text-base font-semibold text-white">
                    Section verrouillée · Quota Starter épuisé (
                    {saasQuota?.usedToday ?? FREE_DAILY_AI_LIMIT}/
                    {saasQuota?.dailyLimit ?? FREE_DAILY_AI_LIMIT})
                  </div>
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                    Vos 3 accès gratuits du jour ont été utilisés. Passez à{' '}
                    <strong className="text-amber-300">Pro Élite</strong> pour consulter les
                    mouvements de cotes en temps réel et les probabilités de scores exacts sans
                    limitation.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPremium();
                }}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-amber-400 text-slate-950 font-bold text-sm hover:bg-amber-300 transition-colors inline-flex items-center justify-center gap-2"
              >
                <Crown className="w-4 h-4 shrink-0" />
                <span>Débloquer avec Pro Élite</span>
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                <span>
                  Comparaison stricte sur la même ligne (DraftKings / ESPN) &amp; modèle statistique
                  Poisson pour les scores exacts.
                </span>
                {updatedTime && (
                  <span className="font-mono text-slate-300 tabular-nums shrink-0">
                    MàJ {updatedTime}
                  </span>
                )}
              </div>

              {!isOnline && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5 text-xs text-amber-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>Connexion requise pour actualiser les mouvements de cotes en direct.</span>
                </div>
              )}

              {error && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 text-xs text-rose-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {isLoading && movements.length === 0 ? (
                <div className="space-y-3">
                  {[1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className="rounded-2xl bg-[#0b0f17] border border-white/10 p-5 space-y-3 animate-pulse"
                    >
                      <div className="h-4 w-1/2 rounded bg-white/5" />
                      <div className="h-6 w-3/4 rounded bg-white/5" />
                      <div className="h-14 w-full rounded bg-white/5" />
                    </div>
                  ))}
                </div>
              ) : movements.length === 0 ? (
                <div className="rounded-2xl bg-[#0b0f17] border border-white/10 p-6 text-center space-y-2">
                  <TrendingUp className="w-6 h-6 text-slate-400 mx-auto" />
                  <div className="text-sm font-semibold text-white">
                    Aucun mouvement notable détecté pour le moment
                  </div>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">
                    Les cotes d’ouverture et actuelles sont actuellement stables sur les rencontres
                    à venir. Réessayez à l’approche des coups d’envoi.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {movements.map((item, idx) => {
                    const { match } = item;
                    const safety = computeMatchSafetyProfile(match);
                    const isAlreadyUnlocked =
                      isPremium || effectiveUnlocked.includes(match.id);
                    const willHitLock =
                      !isAlreadyUnlocked &&
                      (isQuotaExhausted || effectiveUnlocked.length >= FREE_DAILY_AI_LIMIT);

                    return (
                      <article
                        key={match.id}
                        className="rounded-2xl bg-[#0b0f17] border border-white/10 p-4 sm:p-5 space-y-4"
                      >
                        {/* Top Metadata Row (Zero static pill clusters) */}
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="font-mono font-bold text-emerald-400 tabular-nums">
                              0{idx + 1}.
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="text-slate-200 font-medium truncate">
                              {match.league}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {match.matchDateLabel} · {match.minuteOrTime}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{item.provider}</span>
                          </div>

                          <div className="inline-flex items-center gap-2 font-mono text-[11px] font-semibold tabular-nums shrink-0">
                            <span className="inline-flex items-center gap-1 text-emerald-400">
                              <ShieldCheck className="w-3.5 h-3.5" />
                              Sûreté {safety.safetyScore}%
                            </span>
                            <span aria-hidden="true" className="text-slate-600">
                              ·
                            </span>
                            <span className="text-slate-300">
                              Var. max {item.maxAbsDeltaPct.toFixed(1)}%
                            </span>
                          </div>
                        </div>

                        {/* Match Heading & Current 1X2 */}
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <h3 className="text-base sm:text-lg font-bold text-white">
                            {match.homeTeam} vs {match.awayTeam}
                          </h3>
                          <div className="flex items-center gap-2 font-mono text-xs tabular-nums text-slate-300">
                            <span>1: {match.odds.home.toFixed(2)}</span>
                            <span aria-hidden="true" className="text-slate-600">
                              /
                            </span>
                            <span>X: {(match.odds.draw ?? 3.4).toFixed(2)}</span>
                            <span aria-hidden="true" className="text-slate-600">
                              /
                            </span>
                            <span>2: {match.odds.away.toFixed(2)}</span>
                          </div>
                        </div>

                        {/* Verified Opening -> Current Shifts */}
                        <div className="space-y-2 pt-3 border-t border-white/10">
                          <div className="text-[11px] font-semibold text-slate-400">
                            Variations de cotes observées (Ouverture → Actuel)
                          </div>
                          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            {item.shifts.slice(0, 3).map((shift) => {
                              const isDrop = shift.deltaPct < 0;
                              return (
                                <div
                                  key={`${match.id}_${shift.market}`}
                                  className="rounded-xl bg-[#131a26] border border-white/10 px-3 py-2.5 space-y-1"
                                >
                                  <div className="flex items-center justify-between gap-2 text-xs">
                                    <span className="font-medium text-slate-200 truncate">
                                      {shift.market}
                                    </span>
                                    <span
                                      className={`inline-flex items-center gap-0.5 font-mono font-bold tabular-nums shrink-0 ${
                                        isDrop ? 'text-emerald-400' : 'text-amber-300'
                                      }`}
                                    >
                                      {isDrop ? (
                                        <ArrowDownRight className="w-3.5 h-3.5" />
                                      ) : (
                                        <ArrowUpRight className="w-3.5 h-3.5" />
                                      )}
                                      {shift.deltaPct > 0 ? `+${shift.deltaPct}%` : `${shift.deltaPct}%`}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
                                    <span>
                                      {shift.openOdds.toFixed(2)} →{' '}
                                      <strong className="text-white">
                                        {shift.closeOdds.toFixed(2)}
                                      </strong>
                                    </span>
                                    <span>
                                      {shift.openImpliedProb}% → {shift.closeImpliedProb}%
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Exact Score Probabilities (Poisson) */}
                        <div className="space-y-2 pt-3 border-t border-white/10">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300">
                              <Target className="w-3.5 h-3.5 text-emerald-400" />
                              Scores exacts les plus probables (Modèle Poisson)
                            </span>
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                              xG espérés : {item.expectedHomeGoals.toFixed(2)} –{' '}
                              {item.expectedAwayGoals.toFixed(2)}
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            {item.exactScores.map((sc, sIdx) => (
                              <div
                                key={`${match.id}_score_${sc.score}`}
                                className={`rounded-xl px-3 py-2 border text-center space-y-0.5 ${
                                  sIdx === 0
                                    ? 'bg-emerald-500/10 border-emerald-500/35'
                                    : 'bg-[#131a26] border-white/10'
                                }`}
                              >
                                <div className="font-display text-lg font-bold text-white tabular-nums leading-tight">
                                  {sc.score}
                                </div>
                                <div className="font-mono text-[11px] text-emerald-400 font-semibold tabular-nums">
                                  {sc.probabilityPct}% · ~{sc.impliedFairOdds.toFixed(2)}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>

                        {/* Action Footer */}
                        <div className="pt-2 flex items-center justify-between gap-3">
                          <span className="text-[11px] text-slate-400 truncate">
                            {safety.safeMarketLabel} (~{safety.doubleChanceProb}%)
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onSelectMatch(match);
                            }}
                            className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                              willHitLock
                                ? 'bg-amber-500/15 border border-amber-500/35 text-amber-300 hover:bg-amber-500/25'
                                : 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                            }`}
                          >
                            {willHitLock && <Lock className="w-3.5 h-3.5 shrink-0" />}
                            <span>{willHitLock ? 'Verrouillé · Pro Élite' : 'Ouvrir le match'}</span>
                            {!willHitLock && <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              <p className="text-[11px] text-slate-400 leading-relaxed pt-1">
                Information statistique : les variations proviennent des cotes publiques d’ouverture
                et actuelles. Les scores exacts sont calculés mathématiquement par loi de Poisson
                (probabilités indicatives, sans garantie de résultat).
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
