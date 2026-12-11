import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Bell,
  BookmarkPlus,
  Check,
  Clock,
  Cpu,
  Crown,
  History,
  Lock,
  Radio,
  RefreshCw,
  Shield,
  ShieldCheck,
  Target,
  TrendingUp,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import {
  FREE_DAILY_AI_LIMIT,
  MARKET_LABELS_FR,
  computeMatchSafetyProfile,
  computePoissonExactScores,
  type AppLanguage,
  type DeepAnalysisResult,
  type DecisionEvaluation,
  type MatchDetailsPayload,
  type MatchKeyEvent,
  type SaasQuotaStatus,
  type SportsMatch,
  type TeamIndividualProfile,
  type TeamLineup,
} from '../shared/sportsData';
import {
  offlineCache,
  type AlertSubscriptionItem,
  type LocalUserPreferences,
} from '../services/offlineCache';
import { UI_TRANSLATIONS } from '../i18n/translations';

interface MatchDetailSheetProps {
  match: SportsMatch | null;
  onClose: () => void;
  evaluation?: DecisionEvaluation;
  analysis?: DeepAnalysisResult;
  ranking?: { personalizationScore: number; fitNormalized: number };
  prefs: LocalUserPreferences;
  saasQuota?: SaasQuotaStatus;
  unlockedMatchIds?: string[];
  quotaExceeded?: boolean;
  language: AppLanguage;
  isOnline: boolean;
  isEvaluating: boolean;
  isAnalyzing: boolean;
  apiError: string | null;
  alertSub?: AlertSubscriptionItem;
  isFollowingMatch?: boolean;
  onToggleFollowMatch?: (match: SportsMatch) => void;
  onRunDecision: (match: SportsMatch) => void;
  onRunDeepAnalysis: (match: SportsMatch) => void;
  onSavePick: (
    match: SportsMatch,
    market: string,
    odds: number,
    stake: number,
    confidence: number,
  ) => void;
  onToggleAlert: (match: SportsMatch) => void;
  onOpenPremium: () => void;
}

const StatBarRow: React.FC<{
  label: string;
  homeVal: number | string;
  awayVal: number | string;
  homePct: number;
}> = ({ label, homeVal, awayVal, homePct }) => {
  const clamped = Math.max(8, Math.min(92, homePct));
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-mono font-semibold text-emerald-400 tabular-nums shrink-0">
          {homeVal}
        </span>
        <span className="text-slate-300 text-center truncate">{label}</span>
        <span className="font-mono font-semibold text-slate-200 tabular-nums shrink-0">
          {awayVal}
        </span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden flex">
        <div
          className="h-full bg-emerald-500 transition-all duration-300"
          style={{ width: `${clamped}%` }}
        />
        <div
          className="h-full bg-slate-600 transition-all duration-300"
          style={{ width: `${100 - clamped}%` }}
        />
      </div>
    </div>
  );
};

const FormSequenceRow: React.FC<{ form: ('W' | 'D' | 'L')[] }> = ({ form }) => (
  <div className="inline-flex items-center gap-1">
    {form.map((res, idx) => (
      <span
        key={`${res}_${idx}`}
        className={`w-5 h-5 rounded-md inline-flex items-center justify-center font-mono text-[10px] font-bold border ${
          res === 'W'
            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400'
            : res === 'L'
              ? 'bg-rose-500/15 border-rose-500/35 text-rose-400'
              : 'bg-amber-500/15 border-amber-500/35 text-amber-300'
        }`}
      >
        {res === 'W' ? 'V' : res === 'L' ? 'D' : 'N'}
      </span>
    ))}
  </div>
);

const LineupCard: React.FC<{
  lineup: TeamLineup | undefined;
  fallbackTeamName: string;
  officialLabel: string;
  prematchLabel: string;
  startersLabel: string;
  substitutesLabel: string;
  teamEvents?: MatchKeyEvent[];
}> = ({
  lineup,
  fallbackTeamName,
  officialLabel,
  prematchLabel,
  startersLabel,
  substitutesLabel,
  teamEvents = [],
}) => {
  if (!lineup) {
    return (
      <div className="bg-[#0b0f17] border border-white/10 rounded-2xl p-4 space-y-2">
        <div className="text-sm font-semibold text-white truncate">{fallbackTeamName}</div>
        <p className="text-xs text-slate-400">
          Composition officielle en attente de publication par l’organisateur.
        </p>
      </div>
    );
  }

  const findPlayerBadges = (playerName: string) => {
    const clean = playerName.toLowerCase().trim();
    const last = clean.split(/\s+/).at(-1) || clean;
    if (!clean || last.length < 3) return { goals: 0, yellow: false, red: false };
    let goals = 0;
    let yellow = false;
    let red = false;
    for (const ev of teamEvents) {
      const target = `${ev.playerName || ''} ${ev.detail || ''}`.toLowerCase();
      if (!target.includes(clean) && !target.includes(last)) continue;
      if (ev.type === 'goal') goals += 1;
      if (ev.type === 'yellow') yellow = true;
      if (ev.type === 'red') red = true;
    }
    return { goals, yellow, red };
  };

  return (
    <div className="bg-[#0b0f17] border border-white/10 rounded-2xl p-4 space-y-3.5 min-w-0">
      <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-white/10">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-white truncate">{lineup.teamName}</div>
          <div className="text-[11px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5">
            <span
              className={
                lineup.status === 'official'
                  ? 'text-emerald-400 font-semibold'
                  : 'text-amber-300 font-semibold'
              }
            >
              {lineup.status === 'official' ? officialLabel : prematchLabel}
            </span>
            {lineup.formation && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono font-semibold text-slate-200 tabular-nums">
                  {lineup.formation}
                </span>
              </>
            )}
            {lineup.coach && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate">Coach : {lineup.coach}</span>
              </>
            )}
          </div>
        </div>
      </div>

      {lineup.starters.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-400">
            {startersLabel} ({lineup.starters.length})
          </div>
          <div className="divide-y divide-white/5">
            {lineup.starters.map((p, idx) => {
              const badges = findPlayerBadges(p.name);
              return (
                <div
                  key={`${p.name}_${idx}`}
                  className="py-1.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-6 font-mono text-[11px] font-semibold text-emerald-400 tabular-nums shrink-0">
                      {p.number ? `#${p.number}` : `${idx + 1}.`}
                    </span>
                    <span className="text-slate-100 font-medium truncate">{p.name}</span>
                    {badges.goals > 0 && (
                      <span
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-[10px] font-bold shrink-0"
                        title="Buteur"
                      >
                        ⚽{badges.goals > 1 ? `×${badges.goals}` : ''}
                      </span>
                    )}
                    {badges.yellow && (
                      <span
                        className="w-2.5 h-3.5 rounded-[2px] bg-amber-400 shrink-0"
                        title="Carton jaune"
                      />
                    )}
                    {badges.red && (
                      <span
                        className="w-2.5 h-3.5 rounded-[2px] bg-rose-500 shrink-0"
                        title="Carton rouge"
                      />
                    )}
                  </div>
                  <span className="text-[11px] text-slate-400 shrink-0">{p.position}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {lineup.substitutes.length > 0 && (
        <div className="space-y-1.5 pt-2 border-t border-white/10">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
            {substitutesLabel} ({lineup.substitutes.length})
          </div>
          <div className="divide-y divide-white/5">
            {lineup.substitutes.map((p, idx) => {
              const badges = findPlayerBadges(p.name);
              return (
                <div
                  key={`sub_${p.name}_${idx}`}
                  className="py-1.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-6 font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
                      {p.number ? `#${p.number}` : '·'}
                    </span>
                    <span className="text-slate-300 truncate">{p.name}</span>
                    {badges.goals > 0 && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-[10px] font-bold shrink-0">
                        ⚽{badges.goals > 1 ? `×${badges.goals}` : ''}
                      </span>
                    )}
                    {badges.yellow && (
                      <span className="w-2.5 h-3.5 rounded-[2px] bg-amber-400 shrink-0" />
                    )}
                    {badges.red && (
                      <span className="w-2.5 h-3.5 rounded-[2px] bg-rose-500 shrink-0" />
                    )}
                  </div>
                  <span className="text-[11px] text-slate-500 shrink-0">{p.position}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export const MatchDetailSheet: React.FC<MatchDetailSheetProps> = ({
  match,
  onClose,
  evaluation,
  analysis,
  ranking,
  prefs,
  saasQuota,
  unlockedMatchIds = [],
  quotaExceeded = false,
  language,
  isOnline,
  isEvaluating,
  isAnalyzing,
  apiError,
  alertSub,
  isFollowingMatch = false,
  onToggleFollowMatch,
  onRunDecision,
  onRunDeepAnalysis,
  onSavePick,
  onToggleAlert,
  onOpenPremium,
}) => {
  const t = UI_TRANSLATIONS[language];
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [mobileLineupSide, setMobileLineupSide] = useState<'home' | 'away'>('home');
  const [matchDetails, setMatchDetails] = useState<MatchDetailsPayload | null>(null);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const [isRefreshingLive, setIsRefreshingLive] = useState(false);
  const autoTriggeredRef = useRef<Set<string>>(new Set());
  const lastDetailsSignatureRef = useRef<string>('');
  const lastSheetScrollRef = useRef<number>(0);

  const fetchDetails = useCallback(
    async (manual = false, signal?: AbortSignal) => {
      if (!match || !isOnline || !match.espnSportPath || !match.espnEventId) {
        setIsLoadingDetails(false);
        return;
      }
      if (!manual && Date.now() - lastSheetScrollRef.current < 2500) {
        return;
      }
      if (manual) setIsRefreshingLive(true);

      const qs = new URLSearchParams({
        matchId: match.id,
        sportPath: match.espnSportPath,
        eventId: match.espnEventId,
        homeTeam: match.homeTeam,
        awayTeam: match.awayTeam,
      });

      try {
        const resp = await fetch(`/api/matches/details?${qs.toString()}`, {
          cache: 'no-store',
          signal,
        });
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const rawText = await resp.text();
        const payload = JSON.parse(rawText) as MatchDetailsPayload;
        if (signal?.aborted) return;
        const signature = JSON.stringify({ ...payload, fetchedAt: '' });
        if (!manual && signature === lastDetailsSignatureRef.current) {
          return;
        }
        lastDetailsSignatureRef.current = signature;
        setMatchDetails(payload);
        offlineCache.saveMatchDetails(payload);
      } catch {
        // Keep cached details on transient errors or aborted requests
      } finally {
        if (!signal?.aborted) {
          setIsLoadingDetails(false);
          setIsRefreshingLive(false);
        }
      }
    },
    [match?.id, match?.espnSportPath, match?.espnEventId, match?.homeTeam, match?.awayTeam, isOnline],
  );

  useEffect(() => {
    if (!match) {
      setMatchDetails(null);
      lastDetailsSignatureRef.current = '';
      return;
    }
    setMobileLineupSide('home');
    const cached = offlineCache.getMatchDetails(match.id);
    setMatchDetails(cached || null);
    lastDetailsSignatureRef.current = cached
      ? JSON.stringify({ ...cached, fetchedAt: '' })
      : '';
    if (!isOnline || !match.espnSportPath || !match.espnEventId) {
      setIsLoadingDetails(false);
      return;
    }
    const controller = new AbortController();
    setIsLoadingDetails(!cached);
    void fetchDetails(false, controller.signal);

    let intervalId: number | undefined;
    if (match.status === 'live') {
      intervalId = window.setInterval(() => {
        void fetchDetails(false, controller.signal);
      }, 20000);
    }
    return () => {
      controller.abort();
      if (intervalId !== undefined) window.clearInterval(intervalId);
    };
  }, [match?.id, match?.status, match?.espnSportPath, match?.espnEventId, isOnline, fetchDetails]);

  const isPremium = prefs.subscriptionTier === 'premium';
  const effectiveUnlockedIds = (
    unlockedMatchIds.length > 0 ? unlockedMatchIds : saasQuota?.unlockedMatchIds || []
  ).slice(0, FREE_DAILY_AI_LIMIT);
  const effectiveUsedToday = Math.max(saasQuota?.usedToday ?? 0, effectiveUnlockedIds.length);
  const isMatchUnlocked = Boolean(
    match && (isPremium || effectiveUnlockedIds.includes(match.id)),
  );
  const isQuotaReached =
    !isPremium &&
    (quotaExceeded ||
      effectiveUsedToday >= (saasQuota?.dailyLimit ?? FREE_DAILY_AI_LIMIT));
  // Zero-tolerance lock: once 3/3 trials are used, any non-unlocked match is strictly locked
  // regardless of any previously cached evaluation/analysis.
  const isDecisionLocked = Boolean(match && !isPremium && isQuotaReached && !isMatchUnlocked);
  const isAnalysisLocked = isDecisionLocked;

  useEffect(() => {
    if (!match || !isOnline) return;
    const matchId = match.id;
    if (isDecisionLocked || (!isPremium && !isMatchUnlocked && isQuotaReached)) {
      return;
    }
    if (
      !isDecisionLocked &&
      !evaluation &&
      !isEvaluating &&
      !autoTriggeredRef.current.has(`eval:${matchId}`)
    ) {
      autoTriggeredRef.current.add(`eval:${matchId}`);
      onRunDecision(match);
    }
    if (
      !isAnalysisLocked &&
      !analysis &&
      !isAnalyzing &&
      !autoTriggeredRef.current.has(`analysis:${matchId}`)
    ) {
      autoTriggeredRef.current.add(`analysis:${matchId}`);
      onRunDeepAnalysis(match);
    }
  }, [
    match?.id,
    evaluation,
    analysis,
    isPremium,
    isMatchUnlocked,
    isQuotaReached,
    isDecisionLocked,
    isAnalysisLocked,
    isOnline,
    isEvaluating,
    isAnalyzing,
    onRunDecision,
    onRunDeepAnalysis,
  ]);

  if (!match) return null;

  const safety = computeMatchSafetyProfile(match);
  const poissonScores = computePoissonExactScores(match, 3);
  const liveHomeScore =
    matchDetails?.liveHomeScore !== undefined ? matchDetails.liveHomeScore : match.homeScore;
  const liveAwayScore =
    matchDetails?.liveAwayScore !== undefined ? matchDetails.liveAwayScore : match.awayScore;
  const liveTimeText = matchDetails?.liveStatusLabel || match.minuteOrTime;

  const stats = match.stats || {
    possessionHome: 50,
    possessionAway: 50,
    xgHome: 1,
    xgAway: 1,
    shotsOnTargetHome: 0,
    shotsOnTargetAway: 0,
    dangerAttacksHome: 0,
    dangerAttacksAway: 0,
    efficiencyIndexHome: 50,
    efficiencyIndexAway: 50,
  };
  const totalPoss = stats.possessionHome + stats.possessionAway || 100;
  const totalXg = stats.xgHome + stats.xgAway || 1;
  const totalShots = stats.shotsOnTargetHome + stats.shotsOnTargetAway || 1;
  const totalDanger = stats.dangerAttacksHome + stats.dangerAttacksAway || 1;

  const activeMarketLabel =
    evaluation?.recommendedMarketLabel || `${match.homeTeam} (${match.odds.home.toFixed(2)})`;
  const activeOdds =
    evaluation?.recommendedMarketKey === 'away_win'
      ? match.odds.away
      : evaluation?.recommendedMarketKey === 'draw' && match.odds.draw
        ? match.odds.draw
        : evaluation?.recommendedMarketKey === 'over_2_5'
          ? match.odds.overOdds
          : evaluation?.recommendedMarketKey === 'btts_yes' && match.odds.bttsOdds
            ? match.odds.bttsOdds
            : match.odds.home;
  const suggestedStakeEur = Math.max(
    5,
    Math.round(((evaluation?.kellyStakePct ?? 2.0) / 100) * prefs.bankroll),
  );
  const confidenceValue = evaluation
    ? Math.round(evaluation.confidenceNormalized)
    : match.aiBaselineWinProb.home;

  const handleSave = () => {
    onSavePick(match, activeMarketLabel, activeOdds, suggestedStakeEur, confidenceValue);
    setSavedFeedback(true);
    setTimeout(() => setSavedFeedback(false), 1800);
  };

  const renderEventIcon = (type: MatchKeyEvent['type']) => {
    if (type === 'goal') {
      return (
        <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
      );
    }
    if (type === 'yellow') {
      return (
        <span className="w-2.5 h-3.5 rounded-[2px] bg-amber-400 shrink-0" aria-hidden="true" />
      );
    }
    if (type === 'red') {
      return (
        <span className="w-2.5 h-3.5 rounded-[2px] bg-rose-500 shrink-0" aria-hidden="true" />
      );
    }
    return <span className="w-2.5 h-2.5 rounded-full bg-sky-400 shrink-0" aria-hidden="true" />;
  };

  const hasComparisonStats =
    Boolean(matchDetails?.matchStatsComparison && matchDetails.matchStatsComparison.length > 0);
  const hasLineups = Boolean(matchDetails?.homeLineup || matchDetails?.awayLineup);
  const hasEvents = Boolean(matchDetails?.keyEvents && matchDetails.keyEvents.length > 0);

  const allEvents = matchDetails?.keyEvents || [];
  const homeGoalEvents = allEvents.filter((e) => e.type === 'goal' && e.teamSide === 'home');
  const awayGoalEvents = allEvents.filter((e) => e.type === 'goal' && e.teamSide === 'away');
  const neutralGoalEvents = allEvents.filter((e) => e.type === 'goal' && e.teamSide === 'neutral');
  const homeCardEvents = allEvents.filter(
    (e) => (e.type === 'yellow' || e.type === 'red') && e.teamSide === 'home',
  );
  const awayCardEvents = allEvents.filter(
    (e) => (e.type === 'yellow' || e.type === 'red') && e.teamSide === 'away',
  );
  const neutralCardEvents = allEvents.filter(
    (e) => (e.type === 'yellow' || e.type === 'red') && e.teamSide === 'neutral',
  );
  const homeTeamEvents = allEvents.filter((e) => e.teamSide === 'home');
  const awayTeamEvents = allEvents.filter((e) => e.teamSide === 'away');

  return (
    <div
      className="fixed inset-0 z-50 flex items-end lg:items-center justify-center bg-black/75 backdrop-blur-sm overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-label={`Détails du match ${match.homeTeam} contre ${match.awayTeam}`}
    >
      <div className="w-full max-w-full lg:max-w-4xl max-h-[95dvh] bg-[#131a26] border-t lg:border border-white/10 rounded-t-3xl lg:rounded-3xl flex flex-col overflow-hidden">
        {/* Drag handle mobile */}
        <div className="lg:hidden pt-3 pb-1 flex justify-center">
          <div className="w-10 h-1.5 rounded-full bg-slate-700" />
        </div>

        {/* Sticky Sheet Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-white/10 flex items-center justify-between gap-2.5">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs text-slate-400 truncate">
              {match.status === 'live' && (
                <>
                  <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold shrink-0">
                    <Radio className="w-3.5 h-3.5" />
                    {t.liveBadge}
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {match.status === 'finished' && (
                <>
                  <span className="text-slate-300 font-semibold shrink-0">{t.finishedBadge}</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {match.category === 'friendly' && (
                <>
                  <span className="text-sky-300 font-semibold shrink-0">{t.friendlyBadge}</span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              {match.category === 'international' && (
                <>
                  <span className="text-amber-300 font-semibold shrink-0">
                    {t.internationalBadge}
                  </span>
                  <span aria-hidden="true">·</span>
                </>
              )}
              <span className="truncate">{match.league}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums shrink-0">{liveTimeText}</span>
            </div>
            <h2 className="font-display text-lg sm:text-2xl font-bold text-white truncate mt-0.5">
              {match.homeTeam} vs {match.awayTeam}
            </h2>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onToggleAlert(match)}
              className={`min-h-[44px] min-w-[44px] px-2.5 rounded-xl border text-xs font-medium flex items-center justify-center transition-colors ${
                alertSub?.enabled
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
              aria-label="Activer les alertes en direct"
            >
              <Bell className="w-4 h-4" />
            </button>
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

        {/* Scrollable Body */}
        <div
          onScroll={() => {
            lastSheetScrollRef.current = Date.now();
          }}
          onTouchMove={() => {
            lastSheetScrollRef.current = Date.now();
          }}
          className="flex-1 overflow-y-auto overscroll-contain no-scroll-anchor p-4 sm:p-5 space-y-5"
        >
          {/* SECTION 1 (FIRST ON OPEN): AI CALIBRATED DECISION ENGINE */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-white">
                  Moteur de Décision Calibré (IA)
                </h3>
              </div>
              <button
                type="button"
                disabled={isDecisionLocked || isEvaluating || !isOnline}
                onClick={() => onRunDecision(match)}
                className={
                  isDecisionLocked
                    ? 'min-h-[44px] px-4 py-2 rounded-xl border border-white/15 bg-white/5 text-slate-400 font-medium text-xs opacity-60 cursor-not-allowed whitespace-nowrap shrink-0'
                    : 'min-h-[44px] px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs hover:bg-emerald-400 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0'
                }
              >
                {isDecisionLocked
                  ? 'Évaluer avec l’IA'
                  : isEvaluating
                    ? 'Calcul calibré...'
                    : evaluation
                      ? 'Recalculer'
                      : 'Évaluer avec l’IA'}
              </button>
            </div>

            {isDecisionLocked ? (
              <div className="bg-[#0b0f17] border border-amber-500/35 rounded-2xl p-4 space-y-3">
                <div className="flex items-start gap-2.5 text-xs text-amber-200">
                  <Crown className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-semibold text-white">
                      Quota quotidien Starter atteint ({saasQuota?.usedToday ?? FREE_DAILY_AI_LIMIT}/
                      {saasQuota?.dailyLimit ?? FREE_DAILY_AI_LIMIT})
                    </div>
                    <p className="text-slate-300 leading-relaxed">
                      Vos accès gratuits du jour sont épuisés. Les statistiques temps réel, classements et compositions restent disponibles. Passez à l’offre Pro Élite pour débloquer le Moteur de Décision IA sans limite.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenPremium}
                  className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-amber-400 text-slate-950 font-bold text-xs hover:bg-amber-300 transition-colors"
                >
                  Découvrir Pro Élite (Analyses illimitées)
                </button>
              </div>
            ) : (
              <>
                {/* Priority Safety Edge Card */}
                <div
                  className={`rounded-2xl p-3.5 border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs ${
                    safety.priorityTier === 'priority_safe'
                      ? 'bg-emerald-500/10 border-emerald-500/35'
                      : 'bg-[#0b0f17] border-white/10'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <ShieldCheck
                      className={`w-4 h-4 shrink-0 mt-0.5 ${
                        safety.priorityTier === 'priority_safe' ? 'text-emerald-400' : 'text-slate-400'
                      }`}
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-semibold text-white flex flex-wrap items-center gap-1.5">
                        <span>
                          {safety.priorityTier === 'priority_safe'
                            ? 'Priorité Analyse Sûre'
                            : safety.priorityTier === 'high_edge'
                              ? 'Fiabilité Élevée'
                              : 'Analyse Standard'}
                        </span>
                        <span className="font-mono text-emerald-400 tabular-nums">
                          · Indice {safety.safetyScore}%
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-300 leading-snug">
                        Option sécurisée : <strong className="text-white">{safety.safeMarketLabel}</strong>{' '}
                        (couverture ~{safety.doubleChanceProb}% · cote est. {safety.safeMarketOddsEstimate.toFixed(2)})
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-[11px] px-2.5 py-1 rounded-lg bg-[#0b0f17]/80 border border-white/10 text-slate-300 shrink-0 self-start sm:self-center">
                    {isPremium
                      ? 'Pro Élite · Illimité'
                      : `Starter · ${Math.min(FREE_DAILY_AI_LIMIT, effectiveUsedToday)}/${saasQuota?.dailyLimit ?? FREE_DAILY_AI_LIMIT} analyses/j`}
                  </span>
                </div>

                {evaluation ? (
                  <div className="bg-[#0b0f17] border border-emerald-500/25 rounded-2xl p-4 space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div>
                        <div className="text-[11px] text-slate-400">Value Bet détectée</div>
                        <div
                          className={`text-sm font-semibold mt-0.5 tabular-nums ${
                            evaluation.isValueBet ? 'text-emerald-400' : 'text-amber-300'
                          }`}
                        >
                          {evaluation.isValueBet ? 'Oui' : 'Neutre'} · {evaluation.valueBetProb}%
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">Indice Fiabilité</div>
                        <div className="text-sm font-semibold text-white font-mono tabular-nums mt-0.5">
                          {evaluation.confidenceNormalized}% ({evaluation.confidenceScore}/4)
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">Volatilité Live</div>
                        <div className="text-sm font-semibold text-slate-200 font-mono tabular-nums mt-0.5">
                          {evaluation.volatilityNormalized}% ({evaluation.volatilityScore}/3)
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">
                          Mise Kelly ({prefs.riskProfile})
                        </div>
                        <div className="text-sm font-semibold text-emerald-400 font-mono tabular-nums mt-0.5">
                          {evaluation.kellyStakePct}% ({suggestedStakeEur} €)
                        </div>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-white/10 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-400">Marché optimal recommandé</span>
                        <span className="font-semibold text-emerald-300">
                          {evaluation.recommendedMarketLabel}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        {evaluation.confidenceLabel}
                      </p>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2">
                        {Object.entries(evaluation.marketProbabilities)
                          .sort(([, a], [, b]) => b - a)
                          .slice(0, 3)
                          .map(([k, prob]) => (
                            <div
                              key={k}
                              className="px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs flex items-center justify-between gap-2"
                            >
                              <span className="text-slate-300 truncate">
                                {MARKET_LABELS_FR[k] || k}
                              </span>
                              <span className="font-mono font-semibold text-white tabular-nums shrink-0">
                                {Math.round(prob * 100)}%
                              </span>
                            </div>
                          ))}
                      </div>
                    </div>
                  </div>
                ) : isEvaluating ? (
                  <div className="bg-[#0b0f17] border border-emerald-500/20 rounded-2xl p-4 space-y-2.5 animate-pulse">
                    <div className="text-xs font-medium text-emerald-300">
                      Calibrage statistique en cours sur {match.homeTeam} vs {match.awayTeam}...
                    </div>
                    <div className="h-4 w-3/4 rounded bg-white/5" />
                    <div className="h-3 w-1/2 rounded bg-white/5" />
                  </div>
                ) : (
                  <div className="bg-[#0b0f17] border border-white/10 rounded-2xl p-4 text-xs text-slate-400 leading-relaxed">
                    Appuyez sur « Évaluer avec l’IA » pour croiser les xG, la forme récente et les
                    cotes en direct avec votre profil{' '}
                    <strong className="text-slate-200">{prefs.riskProfile}</strong>.
                  </div>
                )}

                {match.sport === 'football' && (
                  <div className="bg-[#0b0f17] border border-white/10 rounded-2xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                        <Target className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>Scores exacts probables (Modèle Poisson)</span>
                      </span>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        xG attendus : {poissonScores.expectedHomeGoals.toFixed(2)} –{' '}
                        {poissonScores.expectedAwayGoals.toFixed(2)}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {poissonScores.exactScores.map((sc, idx) => (
                        <button
                          key={`poisson_${sc.score}`}
                          type="button"
                          onClick={() => {
                            onSavePick(
                              match,
                              `Score exact ${sc.score}`,
                              sc.impliedFairOdds,
                              Math.max(5, Math.round(prefs.bankroll * 0.01)),
                              Math.round(sc.probabilityPct),
                            );
                            setSavedFeedback(true);
                            setTimeout(() => setSavedFeedback(false), 1800);
                          }}
                          className={`min-h-[58px] rounded-xl px-2.5 py-2 border text-center space-y-0.5 transition-colors hover:border-emerald-400/60 ${
                            idx === 0
                              ? 'bg-emerald-500/10 border-emerald-500/35'
                              : 'bg-[#131a26] border-white/10'
                          }`}
                        >
                          <div className="font-display text-xl font-bold text-white tabular-nums leading-tight">
                            {sc.score}
                          </div>
                          <div className="font-mono text-[11px] text-emerald-400 font-semibold tabular-nums">
                            {sc.probabilityPct}% · ~{sc.impliedFairOdds.toFixed(2)}
                          </div>
                        </button>
                      ))}
                    </div>
                    <p className="text-[11px] text-slate-400 leading-snug">
                      Touchez un score pour l’ajouter à vos pronostics suivis (estimation statistique, sans garantie).
                    </p>
                  </div>
                )}
              </>
            )}
          </section>

          {/* Scoreboard Summary */}
          <div className="bg-[#0b0f17] border border-white/10 rounded-2xl p-4 space-y-3">
            {/* Fix 1: liveTimeText centered pill above Home / VS / Away block */}
            <div className="flex justify-center">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-mono font-semibold text-emerald-300 tabular-nums">
                {match.status === 'live' && <Radio className="w-3 h-3 text-emerald-400" />}
                <span>{liveTimeText}</span>
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="flex-1 text-left min-w-0">
                <div className="text-sm font-semibold text-white truncate">{match.homeTeam}</div>
                <div className="mt-1.5">
                  <FormSequenceRow form={match.homeForm} />
                </div>
              </div>
              <div className="px-3 text-center shrink-0">
                <div className="font-display text-3xl sm:text-4xl font-bold text-white tabular-nums tracking-tight">
                  {match.status === 'live' || match.status === 'finished'
                    ? `${liveHomeScore} - ${liveAwayScore}`
                    : 'VS'}
                </div>
                {ranking && (
                  <div className="text-[10px] font-mono text-slate-400 mt-0.5 tabular-nums">
                    Affinité {ranking.fitNormalized}%
                  </div>
                )}
              </div>
              <div className="flex-1 text-right min-w-0">
                <div className="text-sm font-semibold text-white truncate">{match.awayTeam}</div>
                <div className="mt-1.5 flex justify-end">
                  <FormSequenceRow form={match.awayForm} />
                </div>
              </div>
            </div>

            {(match.status === 'live' || match.status === 'upcoming' || isFollowingMatch || isOnline) && (
              <div className="pt-2.5 border-t border-white/10 flex items-center justify-between gap-2 text-[11px] text-slate-400">
                <div className="flex items-center gap-1.5 min-w-0 truncate">
                  {match.status === 'live' || isFollowingMatch ? (
                    <>
                      <Radio className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="text-emerald-300 font-medium truncate">
                        {t.autoRefreshLive}
                      </span>
                    </>
                  ) : (
                    <>
                      <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{match.matchDateLabel}</span>
                    </>
                  )}
                  {matchDetails?.fetchedAt && (
                    <span className="font-mono text-slate-500 tabular-nums shrink-0">
                      ·{' '}
                      {new Date(matchDetails.fetchedAt).toLocaleTimeString(
                        language === 'en' ? 'en-GB' : language === 'es' ? 'es-ES' : 'fr-FR',
                        { hour: '2-digit', minute: '2-digit', second: '2-digit' },
                      )}
                    </span>
                  )}
                </div>

                {isOnline && (
                  <button
                    type="button"
                    disabled={isRefreshingLive}
                    onClick={() => void fetchDetails(true)}
                    className="min-h-[32px] px-2.5 rounded-lg bg-white/5 border border-white/10 text-slate-200 hover:bg-white/10 inline-flex items-center gap-1 text-[11px] font-medium shrink-0"
                  >
                    <RefreshCw className={`w-3 h-3 ${isRefreshingLive ? 'animate-spin' : ''}`} />
                    <span>Actualiser</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Dedicated Goalscorers & Cautioned Players Section */}
          {(match.status === 'live' || match.status === 'finished' || allEvents.length > 0) && (
            <section className="bg-[#0b0f17] border border-white/10 rounded-2xl p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
                <h3 className="text-sm font-semibold text-white">{t.scorersAndCardsTitle}</h3>
                {isLoadingDetails && (
                  <span className="text-[11px] text-slate-400">Synchronisation...</span>
                )}
              </div>

              <div className="grid sm:grid-cols-2 gap-4 text-xs">
                {/* Home & Neutral Scorers + Cards */}
                <div className="space-y-2.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-400 truncate">
                    {match.homeTeam}
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] text-slate-400 font-medium">{t.scorersLabel}</div>
                    {homeGoalEvents.length > 0 ? (
                      homeGoalEvents.map((ev, idx) => (
                        <div
                          key={`hg_${idx}`}
                          className="flex items-center gap-2 text-slate-100"
                        >
                          <span className="font-mono font-bold text-emerald-400 tabular-nums w-8 shrink-0">
                            {ev.minute || '·'}
                          </span>
                          <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                          <span className="truncate">
                            {ev.playerName || ev.detail.replace(/^But\s*·\s*/i, '')}
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="text-[11px] text-slate-500">{t.noGoalsYet}</div>
                    )}
                  </div>
                  <div className="space-y-1.5 pt-1">
                    <div className="text-[11px] text-slate-400 font-medium">
                      {t.bookedPlayersLabel}
                    </div>
                    {homeCardEvents.length > 0 ? (
                      homeCardEvents.map((ev, idx) => (
                        <div
                          key={`hc_${idx}`}
                          className="flex items-center gap-2 text-slate-200"
                        >
                          <span className="font-mono font-semibold text-slate-400 tabular-nums w-8 shrink-0">
                            {ev.minute || '·'}
                          </span>
                          {renderEventIcon(ev.type)}
                          <span className="truncate">
                            {ev.playerName || ev.detail.replace(/^Carton (?:jaune|rouge)\s*·\s*/i, '')}
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="text-[11px] text-slate-500">{t.noCardsYet}</div>
                    )}
                  </div>
                </div>

                {/* Away Scorers + Cards */}
                <div className="space-y-2.5 sm:border-l sm:border-white/10 sm:pl-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-300 truncate">
                    {match.awayTeam}
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[11px] text-slate-400 font-medium">{t.scorersLabel}</div>
                    {awayGoalEvents.length > 0 ? (
                      awayGoalEvents.map((ev, idx) => (
                        <div
                          key={`ag_${idx}`}
                          className="flex items-center gap-2 text-slate-100"
                        >
                          <span className="font-mono font-bold text-emerald-400 tabular-nums w-8 shrink-0">
                            {ev.minute || '·'}
                          </span>
                          <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                          <span className="truncate">
                            {ev.playerName || ev.detail.replace(/^But\s*·\s*/i, '')}
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="text-[11px] text-slate-500">{t.noGoalsYet}</div>
                    )}
                  </div>
                  <div className="space-y-1.5 pt-1">
                    <div className="text-[11px] text-slate-400 font-medium">
                      {t.bookedPlayersLabel}
                    </div>
                    {awayCardEvents.length > 0 ? (
                      awayCardEvents.map((ev, idx) => (
                        <div
                          key={`ac_${idx}`}
                          className="flex items-center gap-2 text-slate-200"
                        >
                          <span className="font-mono font-semibold text-slate-400 tabular-nums w-8 shrink-0">
                            {ev.minute || '·'}
                          </span>
                          {renderEventIcon(ev.type)}
                          <span className="truncate">
                            {ev.playerName || ev.detail.replace(/^Carton (?:jaune|rouge)\s*·\s*/i, '')}
                          </span>
                        </div>
                      ))
                    ) : (
                      <div className="text-[11px] text-slate-500">{t.noCardsYet}</div>
                    )}
                  </div>
                </div>
              </div>

              {(neutralGoalEvents.length > 0 || neutralCardEvents.length > 0) && (
                <div className="pt-2 border-t border-white/10 space-y-1 text-xs">
                  {[...neutralGoalEvents, ...neutralCardEvents].map((ev, idx) => (
                    <div key={`neu_${idx}`} className="flex items-center gap-2 text-slate-200">
                      <span className="font-mono text-emerald-400 tabular-nums w-8 shrink-0">
                        {ev.minute || '·'}
                      </span>
                      {renderEventIcon(ev.type)}
                      <span className="truncate">{ev.detail}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {!isOnline && (
            <div className="flex items-center gap-3 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs">
              <WifiOff className="w-4 h-4 shrink-0 text-amber-400" />
              <span>
                Mode hors-ligne actif : affichage des statistiques et pronostics mis en cache.
              </span>
            </div>
          )}

          {apiError && (
            <div className="flex items-start gap-3 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
              <span>{apiError}</span>
            </div>
          )}

          {/* SECTION 2: LIVE & FULL MATCH STATS */}
          <div className="space-y-5">
              <section className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Activity className="w-4 h-4 text-emerald-400" />
                    <h3 className="text-sm font-semibold text-white">{t.fullMatchStatsTitle}</h3>
                  </div>
                  {isLoadingDetails && (
                    <span className="text-[11px] text-slate-400">Synchronisation...</span>
                  )}
                </div>

                {hasComparisonStats ? (
                  <div className="bg-[#0b0f17] border border-white/10 rounded-2xl p-4 space-y-3.5">
                    {matchDetails!.matchStatsComparison!.map((st) => (
                      <StatBarRow
                        key={st.key}
                        label={st.label}
                        homeVal={st.homeValue}
                        awayVal={st.awayValue}
                        homePct={st.homePct}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="bg-[#0b0f17] border border-white/10 rounded-2xl p-4 space-y-3.5">
                    <StatBarRow
                      label="Possession / Contrôle"
                      homeVal={`${stats.possessionHome}%`}
                      awayVal={`${stats.possessionAway}%`}
                      homePct={(stats.possessionHome / totalPoss) * 100}
                    />
                    <StatBarRow
                      label={
                        match.sport === 'football' ? 'Expected Goals (xG)' : 'Projection Offensive'
                      }
                      homeVal={stats.xgHome}
                      awayVal={stats.xgAway}
                      homePct={(stats.xgHome / totalXg) * 100}
                    />
                    <StatBarRow
                      label="Actions / Tirs cadrés"
                      homeVal={stats.shotsOnTargetHome}
                      awayVal={stats.shotsOnTargetAway}
                      homePct={(stats.shotsOnTargetHome / totalShots) * 100}
                    />
                    <StatBarRow
                      label="Attaques dangereuses"
                      homeVal={stats.dangerAttacksHome}
                      awayVal={stats.dangerAttacksAway}
                      homePct={(stats.dangerAttacksHome / totalDanger) * 100}
                    />
                  </div>
                )}
              </section>

              {/* Key Match Events / Timeline */}
              {hasEvents && (
                <section className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-emerald-400" />
                    <h3 className="text-sm font-semibold text-white">{t.keyEventsTitle}</h3>
                  </div>
                  <div className="bg-[#0b0f17] border border-white/10 rounded-2xl p-4 divide-y divide-white/5">
                    {matchDetails!.keyEvents!.map((ev, idx) => (
                      <div
                        key={`${ev.minute}_${idx}`}
                        className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="font-mono font-bold text-emerald-400 tabular-nums w-9 shrink-0">
                            {ev.minute || '·'}
                          </span>
                          {renderEventIcon(ev.type)}
                          <span className="text-slate-200 truncate">{ev.detail}</span>
                        </div>
                        <span className="text-[11px] font-mono text-slate-400 shrink-0">
                          {ev.teamSide === 'home'
                            ? match.homeShort
                            : ev.teamSide === 'away'
                              ? match.awayShort
                              : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )}

          </div>

          {/* SECTION 3: LINEUPS (OFFICIAL & PRE-MATCH SQUADS) */}
          <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm font-semibold text-white">{t.tabLineups}</h3>
                </div>
                {isLoadingDetails && (
                  <span className="text-[11px] text-slate-400">Chargement des compositions...</span>
                )}
              </div>

              {!hasLineups && isLoadingDetails ? (
                <div className="grid sm:grid-cols-2 gap-3">
                  {[0, 1].map((idx) => (
                    <div
                      key={idx}
                      className="bg-[#0b0f17] border border-white/10 rounded-2xl p-4 h-64 animate-pulse"
                    />
                  ))}
                </div>
              ) : !hasLineups ? (
                <div className="bg-[#0b0f17] border border-white/10 rounded-2xl p-5 text-xs text-slate-300 space-y-2">
                  <p>{t.noLineupYet}</p>
                </div>
              ) : (
                <>
                  {/* Mobile Home/Away Toggle */}
                  <div className="sm:hidden grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0b0f17] border border-white/10">
                    <button
                      type="button"
                      onClick={() => setMobileLineupSide('home')}
                      className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold truncate transition-colors ${
                        mobileLineupSide === 'home'
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-300'
                      }`}
                    >
                      {match.homeTeam}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMobileLineupSide('away')}
                      className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold truncate transition-colors ${
                        mobileLineupSide === 'away'
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-300'
                      }`}
                    >
                      {match.awayTeam}
                    </button>
                  </div>

                  {/* Mobile single-team lineup view */}
                  <div className="sm:hidden">
                    {mobileLineupSide === 'home' ? (
                      <LineupCard
                        lineup={matchDetails?.homeLineup}
                        fallbackTeamName={match.homeTeam}
                        officialLabel={t.officialLineup}
                        prematchLabel={t.prematchLineup}
                        startersLabel={t.startersLabel}
                        substitutesLabel={t.substitutesLabel}
                        teamEvents={homeTeamEvents}
                      />
                    ) : (
                      <LineupCard
                        lineup={matchDetails?.awayLineup}
                        fallbackTeamName={match.awayTeam}
                        officialLabel={t.officialLineup}
                        prematchLabel={t.prematchLineup}
                        startersLabel={t.startersLabel}
                        substitutesLabel={t.substitutesLabel}
                        teamEvents={awayTeamEvents}
                      />
                    )}
                  </div>

                  {/* Desktop/Tablet 2-column lineup grid */}
                  <div className="hidden sm:grid sm:grid-cols-2 gap-3.5">
                    <LineupCard
                      lineup={matchDetails?.homeLineup}
                      fallbackTeamName={match.homeTeam}
                      officialLabel={t.officialLineup}
                      prematchLabel={t.prematchLineup}
                      startersLabel={t.startersLabel}
                      substitutesLabel={t.substitutesLabel}
                      teamEvents={homeTeamEvents}
                    />
                    <LineupCard
                      lineup={matchDetails?.awayLineup}
                      fallbackTeamName={match.awayTeam}
                      officialLabel={t.officialLineup}
                      prematchLabel={t.prematchLineup}
                      startersLabel={t.startersLabel}
                      substitutesLabel={t.substitutesLabel}
                      teamEvents={awayTeamEvents}
                    />
                  </div>
                </>
              )}
          </div>

          {/* SECTION 4: FORM STATE, INDIVIDUAL TEAM STATS & H2H */}
          <div className="space-y-5">
              <section className="space-y-3">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm font-semibold text-white">
                    État de forme & Statistiques Individuelles
                  </h3>
                </div>

                {isLoadingDetails && !matchDetails ? (
                  <div className="grid sm:grid-cols-2 gap-3">
                    {[0, 1].map((idx) => (
                      <div
                        key={idx}
                        className="bg-[#0b0f17] border border-white/10 rounded-2xl p-4 h-48 animate-pulse"
                      />
                    ))}
                  </div>
                ) : (
                  <div className="grid sm:grid-cols-2 gap-3">
                    {(['home', 'away'] as const).map((side) => {
                      const profile: TeamIndividualProfile | undefined =
                        side === 'home' ? matchDetails?.homeProfile : matchDetails?.awayProfile;
                      const fallbackName = side === 'home' ? match.homeTeam : match.awayTeam;
                      const fallbackForm = side === 'home' ? match.homeForm : match.awayForm;

                      return (
                        <div
                          key={side}
                          className="bg-[#0b0f17] border border-white/10 rounded-2xl p-4 space-y-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-white truncate">
                                {profile?.teamName || fallbackName}
                              </div>
                              <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                                {profile?.standingSummary || profile?.recordSummary || ''}
                              </div>
                            </div>
                            <FormSequenceRow form={fallbackForm} />
                          </div>

                          {profile && profile.stats.length > 0 && (
                            <div className="space-y-1.5 pt-2 border-t border-white/10">
                              {profile.stats.map((st) => (
                                <div
                                  key={st.label}
                                  className="flex items-center justify-between gap-2 text-xs"
                                >
                                  <span className="text-slate-400 truncate">{st.label}</span>
                                  <span className="font-mono font-semibold text-slate-100 tabular-nums shrink-0">
                                    {st.value}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                          {profile && profile.recentMatches.length > 0 && (
                            <div className="pt-2 border-t border-white/10 space-y-1.5">
                              <div className="text-[11px] font-semibold text-slate-400">
                                5 derniers matchs
                              </div>
                              {profile.recentMatches.map((rm, idx) => (
                                <div
                                  key={`${rm.dateLabel}_${idx}`}
                                  className="flex items-center justify-between gap-2 text-xs"
                                >
                                  <div className="min-w-0 truncate text-slate-300">
                                    <span className="text-slate-500 font-mono tabular-nums mr-1.5">
                                      {rm.dateLabel}
                                    </span>
                                    <span>vs {rm.opponent}</span>
                                  </div>
                                  <div className="flex items-center gap-1.5 font-mono tabular-nums shrink-0">
                                    <span className="text-white font-semibold">{rm.score}</span>
                                    <span
                                      className={
                                        rm.result === 'W'
                                          ? 'text-emerald-400 font-bold'
                                          : rm.result === 'L'
                                            ? 'text-rose-400 font-bold'
                                            : 'text-amber-300 font-bold'
                                      }
                                    >
                                      {rm.result === 'W' ? 'V' : rm.result === 'L' ? 'D' : 'N'}
                                    </span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="space-y-3">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm font-semibold text-white">
                    Dernières rencontres face à face (H2H)
                  </h3>
                </div>

                <div className="bg-[#0b0f17] border border-white/10 rounded-2xl p-4 space-y-3">
                  <p className="text-xs text-slate-300">
                    {matchDetails?.h2hSummary || match.h2hSummary}
                  </p>

                  {matchDetails && matchDetails.h2hMeetings.length > 0 ? (
                    <div className="divide-y divide-white/10">
                      {matchDetails.h2hMeetings.map((meeting, idx) => (
                        <div
                          key={`${meeting.dateLabel}_${idx}`}
                          className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="text-[11px] text-slate-400">
                              {meeting.dateLabel} · {meeting.competition}
                            </div>
                            <div className="font-medium text-slate-200 truncate mt-0.5">
                              {meeting.homeTeam} vs {meeting.awayTeam}
                            </div>
                          </div>
                          <div className="font-mono font-bold text-white tabular-nums shrink-0">
                            {meeting.homeScore} – {meeting.awayScore}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-xs text-slate-400">
                      Aucune confrontation directe récente enregistrée cette saison entre ces deux
                      équipes.
                    </div>
                  )}
                </div>
              </section>
          </div>

          {/* SECTION 5: DEEP ALGORITHMIC ANALYSIS */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-white">
                  Analyse Algorithmique Personnalisée
                </h3>
              </div>
              <button
                type="button"
                disabled={isAnalysisLocked || isAnalyzing || !isOnline}
                onClick={() => onRunDeepAnalysis(match)}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-white/15 bg-white/5 text-white font-medium text-xs hover:bg-white/10 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                {isAnalysisLocked
                  ? 'Générer l’analyse'
                  : isAnalyzing
                    ? 'Synthèse en cours...'
                    : analysis
                      ? 'Actualiser'
                      : 'Générer l’analyse'}
              </button>
            </div>

            {isAnalysisLocked ? (
              <div className="bg-[#0b0f17] border border-amber-500/35 rounded-2xl p-4 space-y-3">
                <div className="flex items-start gap-2.5 text-xs text-amber-200">
                  <Crown className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-semibold text-white">
                      Quota quotidien Starter atteint ({saasQuota?.usedToday ?? FREE_DAILY_AI_LIMIT}/
                      {saasQuota?.dailyLimit ?? FREE_DAILY_AI_LIMIT})
                    </div>
                    <p className="text-slate-300 leading-relaxed">
                      Les statistiques temps réel, classements et compositions restent disponibles. Passez à l’offre Pro Élite pour débloquer les analyses IA illimitées et stratégies exclusives.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onOpenPremium}
                  className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-amber-400 text-slate-950 font-bold text-xs hover:bg-amber-300 transition-colors"
                >
                  Découvrir Pro Élite (Analyses illimitées)
                </button>
              </div>
            ) : analysis ? (
              <div className="bg-[#0b0f17] border border-white/10 rounded-2xl p-4 space-y-3">
                <h4 className="text-sm font-semibold text-emerald-300">{analysis.headline}</h4>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {analysis.tacticalSummary}
                </p>
                <ul className="space-y-1.5 text-xs text-slate-300">
                  {analysis.keyStatisticalDrivers.map((driver, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="font-mono text-emerald-400 shrink-0">0{i + 1}.</span>
                      <span>{driver}</span>
                    </li>
                  ))}
                </ul>
                <div className="pt-2 border-t border-white/10 text-xs space-y-1.5">
                  <p className="text-slate-300">
                    <strong className="text-white">Signal live à surveiller : </strong>
                    {analysis.liveTriggerWatch}
                  </p>
                  <p className="text-slate-300">
                    <strong className="text-white">Gestion de mise : </strong>
                    {analysis.riskAdjustedRecommendation}
                  </p>
                </div>

                {isPremium && analysis.premiumExpertStrategy ? (
                  <div className="mt-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 space-y-1">
                    <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                      <Crown className="w-3.5 h-3.5" />
                      <span>Stratégie Exclusive Pro Élite</span>
                    </div>
                    <p className="leading-relaxed">{analysis.premiumExpertStrategy}</p>
                  </div>
                ) : !isPremium ? (
                  <button
                    type="button"
                    onClick={onOpenPremium}
                    className="w-full min-h-[44px] mt-1 px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-medium flex items-center justify-between hover:bg-amber-500/15 transition-colors"
                  >
                    <span className="flex items-center gap-2">
                      <Lock className="w-3.5 h-3.5" />
                      Débloquer la stratégie de couverture Pro Élite
                    </span>
                    <span className="underline shrink-0">Passer Premium</span>
                  </button>
                ) : null}
              </div>
            ) : isAnalyzing ? (
              <div className="bg-[#0b0f17] border border-white/10 rounded-2xl p-4 space-y-2.5 animate-pulse">
                <div className="text-xs font-medium text-emerald-300">
                  Synthèse tactique et données H2H en cours...
                </div>
                <div className="h-4 w-4/5 rounded bg-white/5" />
                <div className="h-3 w-2/3 rounded bg-white/5" />
              </div>
            ) : (
              <div className="bg-[#0b0f17] border border-white/10 rounded-2xl p-4 text-xs text-slate-400 leading-relaxed">
                {apiError ? (
                  <span className="text-rose-300">{apiError}</span>
                ) : (
                  'Appuyez sur « Générer l’analyse » pour obtenir la lecture tactique complète avec les statistiques récentes et H2H.'
                )}
              </div>
            )}
          </section>
        </div>

        {/* Fixed Bottom Action CTA */}
        <div className="px-4 pt-3.5 pb-safe border-t border-white/10 bg-[#0b0f17]/95 flex items-center justify-between gap-3">
          {isDecisionLocked ? (
            <>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-amber-300 truncate">
                  Moteur IA verrouillé ({Math.min(FREE_DAILY_AI_LIMIT, effectiveUsedToday)}/
                  {saasQuota?.dailyLimit ?? FREE_DAILY_AI_LIMIT})
                </div>
                <div className="text-[11px] text-slate-400 truncate">
                  Passez Pro Élite pour débloquer les pronostics IA
                </div>
              </div>
              <button
                type="button"
                onClick={onOpenPremium}
                className="min-h-[44px] sm:min-h-[48px] px-4 sm:px-5 py-2.5 rounded-xl bg-amber-400 text-slate-950 font-bold text-xs sm:text-sm flex items-center gap-2 hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0"
              >
                <Crown className="w-4 h-4" />
                <span>Passer Pro Élite</span>
              </button>
            </>
          ) : (
            <>
              <div className="min-w-0">
                <div className="text-xs text-slate-400 truncate">{activeMarketLabel}</div>
                <div className="text-xs sm:text-sm font-mono font-semibold text-white tabular-nums truncate">
                  Cote {activeOdds.toFixed(2)} · Mise {suggestedStakeEur} €
                </div>
              </div>
              <button
                type="button"
                onClick={handleSave}
                className="min-h-[44px] sm:min-h-[48px] px-4 sm:px-5 py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-xs sm:text-sm flex items-center gap-2 hover:bg-emerald-400 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
              >
                {savedFeedback ? <Check className="w-4 h-4" /> : <BookmarkPlus className="w-4 h-4" />}
                <span>{savedFeedback ? 'Pronostic suivi' : 'Suivre ce prono'}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
