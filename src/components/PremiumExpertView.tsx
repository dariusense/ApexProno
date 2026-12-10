import React, { useState } from 'react';
import { Check, CreditCard, Crown, Lock, RefreshCw, ShieldAlert, ShieldCheck, TrendingUp, Zap } from 'lucide-react';
import {
  FREE_DAILY_AI_LIMIT,
  computeMatchSafetyProfile,
  type SaasQuotaStatus,
  type SportsMatch,
} from '../shared/sportsData';
import type { LocalUserPreferences } from '../services/offlineCache';

interface PremiumExpertViewProps {
  matches: SportsMatch[];
  prefs: LocalUserPreferences;
  saasQuota: SaasQuotaStatus;
  quotaExceeded?: boolean;
  isAuthenticated: boolean;
  isOnline: boolean;
  onSignIn: () => void;
  onVerifySubscription: () => Promise<boolean>;
  onSelectMatch: (match: SportsMatch) => void;
}

export const PremiumExpertView: React.FC<PremiumExpertViewProps> = ({
  matches,
  prefs,
  saasQuota,
  quotaExceeded = false,
  isAuthenticated,
  isOnline,
  onSignIn,
  onVerifySubscription,
  onSelectMatch,
}) => {
  const isPremium = prefs.subscriptionTier === 'premium';
  const isQuotaExhausted =
    !isPremium &&
    (quotaExceeded ||
      (saasQuota?.dailyLimit != null && saasQuota.usedToday >= saasQuota.dailyLimit));
  const [kellyOdds, setKellyOdds] = useState(1.88);
  const [kellyProb, setKellyProb] = useState(61);
  const [imgErrors, setImgErrors] = useState<Record<string, boolean>>({});
  const [isCheckingPayment, setIsCheckingPayment] = useState(false);
  const [paymentMessage, setPaymentMessage] = useState<string | null>(null);

  const b = Math.max(0.05, kellyOdds - 1);
  const p = kellyProb / 100;
  const rawKelly = (b * p - (1 - p)) / b;
  const recommendedPct = Math.max(0, Math.min(10, rawKelly * 100 * 0.5));
  const recommendedEur = Math.round((recommendedPct / 100) * prefs.bankroll);

  const expertMatches = [...matches]
    .filter((m) => m.status !== 'finished' && (m.isPremiumFeatured || m.expertNote || computeMatchSafetyProfile(m).priorityTier === 'priority_safe'))
    .sort(
      (a, b) =>
        computeMatchSafetyProfile(b).safetyScore - computeMatchSafetyProfile(a).safetyScore,
    )
    .slice(0, 8);

  const usedToday = saasQuota?.usedToday ?? 0;
  const dailyLimit = saasQuota?.dailyLimit ?? FREE_DAILY_AI_LIMIT;
  const usagePct = isPremium ? 100 : Math.min(100, Math.round((usedToday / dailyLimit) * 100));

  const handleCheckPaymentStatus = async () => {
    if (!isAuthenticated) {
      onSignIn();
      return;
    }
    setIsCheckingPayment(true);
    setPaymentMessage(null);
    try {
      const verified = await onVerifySubscription();
      if (!verified) {
        setPaymentMessage(
          'Aucun paiement effectif validé sur ce compte. L’accès Pro Élite (19,90 €/mois) reste verrouillé tant que le règlement n’est pas confirmé.',
        );
      }
    } finally {
      setIsCheckingPayment(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* SaaS Subscription Header & Plan Status */}
      <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#131a26]">
        <div className="grid lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-6 sm:p-8 space-y-5">
            <div className="text-xs text-amber-400 font-semibold flex items-center gap-2">
              <Crown className="w-4 h-4 shrink-0" />
              <span>ApexProno SaaS · Plateforme d’Analyse Quantitative Football</span>
            </div>

            <h2
              className="font-display text-3xl sm:text-4xl font-bold text-white leading-tight"
              style={{ textWrap: 'balance' }}
            >
              Priorité aux matchs à haute fiabilité statistique
            </h2>

            <p className="text-sm text-slate-300 leading-relaxed max-w-2xl">
              Notre moteur classe chaque journée les rencontres offrant les écarts xG, la forme et les cotes les plus stables, avec gestion stricte de bankroll selon le critère de Kelly.
            </p>

            {/* Real-time Quota Meter */}
            <div className="p-4 rounded-2xl bg-[#0b0f17] border border-white/10 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-white flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-emerald-400" />
                  {isPremium ? 'Plan actif : Pro Élite (Illimité)' : 'Plan actif : Starter (Gratuit)'}
                </span>
                <span className="font-mono text-emerald-400 tabular-nums">
                  {isPremium
                    ? 'Analyses illimitées'
                    : `${usedToday} / ${dailyLimit} analyses IA aujourd’hui`}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    !isPremium && usedToday >= dailyLimit ? 'bg-amber-400' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${usagePct}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-400">
                {isPremium
                  ? 'Votre abonnement Pro Élite est vérifié côté serveur : toutes les analyses IA, stratégies de couverture et alertes temps réel sont débloquées.'
                  : `Votre quota Starter se réinitialise chaque jour à minuit (heure de Paris).`}
              </p>
            </div>

            <div className="space-y-3 pt-1">
              {isPremium ? (
                <div className="inline-flex min-h-[44px] px-5 py-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 text-sm font-semibold items-center gap-2">
                  <Check className="w-4 h-4" />
                  <span>Abonnement Pro Élite vérifié et actif</span>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-2xl bg-[#0b0f17] border border-amber-500/30 flex items-start gap-3 text-xs text-slate-200">
                    <CreditCard className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="font-semibold text-amber-300">
                        Pro Élite · 19,90 €/mois (Paiement effectif requis)
                      </div>
                      <p className="text-slate-400 leading-relaxed">
                        Aucun essai gratuit ni déblocage anticipé : l’accès Pro Élite est activé uniquement après confirmation réelle de votre règlement sur le serveur.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={isCheckingPayment || (!isOnline && isAuthenticated)}
                      onClick={handleCheckPaymentStatus}
                      className="min-h-[48px] px-5 py-3 rounded-xl bg-amber-400 text-slate-950 font-bold text-sm inline-flex items-center gap-2 hover:bg-amber-300 disabled:opacity-50 transition-colors"
                    >
                      {isCheckingPayment ? (
                        <RefreshCw className="w-4 h-4 animate-spin" />
                      ) : (
                        <Lock className="w-4 h-4" />
                      )}
                      <span>
                        {!isAuthenticated
                          ? 'Se connecter pour vérifier mon paiement'
                          : isCheckingPayment
                            ? 'Vérification du paiement...'
                            : 'Vérifier mon statut de paiement'}
                      </span>
                    </button>
                  </div>

                  {paymentMessage && (
                    <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200 flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                      <span>{paymentMessage}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 relative min-h-[220px] bg-slate-900">
            {!imgErrors.arena ? (
              <img
                src="/src/assets/images/hero_stadium_night_1796682501846.jpg"
                alt="Stade européen illuminé avant coup d'envoi football"
                referrerPolicy="no-referrer"
                onError={() => setImgErrors((p) => ({ ...p, arena: true }))}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-slate-800 to-slate-950 flex items-center justify-center p-6 text-slate-400 text-xs">
                Données Grands Championnats Football
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#131a26] via-[#131a26]/40 to-transparent lg:bg-gradient-to-r" />
            <div className="absolute bottom-4 left-4 right-4 text-xs text-slate-200">
              <span className="font-semibold text-white">Couverture Football Élite</span>
              <span className="mx-1.5 text-slate-400">·</span>
              <span>Ligue des Champions, Premier League, Ligue 1, LaLiga, Serie A</span>
            </div>
          </div>
        </div>
      </section>

      {/* 2-Tier SaaS Plan Comparison */}
      <section className="grid md:grid-cols-2 gap-4">
        <div
          className={`rounded-2xl p-5 border space-y-4 ${
            !isPremium ? 'bg-[#131a26] border-emerald-500/40' : 'bg-[#131a26] border-white/10'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Offre Starter
              </div>
              <div className="font-display text-2xl font-bold text-white mt-0.5">0 € / mois</div>
            </div>
            {!isPremium && (
              <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-[11px] font-semibold text-emerald-300">
                Actif
              </span>
            )}
          </div>
          <ul className="space-y-2 text-xs text-slate-300">
            <li className="flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Classement en direct par indice de sûreté & Grands Championnats</span>
            </li>
            <li className="flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Scores temps réel, buteurs, cartons et compositions</span>
            </li>
            <li className="flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{FREE_DAILY_AI_LIMIT} analyses IA approfondies par jour + suivi bankroll</span>
            </li>
          </ul>
        </div>

        <div
          className={`rounded-2xl p-5 border space-y-4 ${
            isPremium ? 'bg-[#131a26] border-amber-400/60' : 'bg-[#131a26] border-amber-500/30'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-amber-400 flex items-center gap-1.5">
                <Crown className="w-3.5 h-3.5" />
                <span>Offre Pro Élite</span>
              </div>
              <div className="font-display text-2xl font-bold text-white mt-0.5">19,90 € / mois</div>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-amber-400/15 border border-amber-400/30 text-[11px] font-semibold text-amber-300">
              {isPremium ? 'Actif' : 'Paiement requis'}
            </span>
          </div>
          <ul className="space-y-2 text-xs text-slate-200">
            <li className="flex items-center gap-2">
              <Check className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Analyses IA illimitées sur tous les matchs sans quota quotidien</span>
            </li>
            <li className="flex items-center gap-2">
              <Check className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Stratégies de couverture exclusives & verdicts complets d’experts</span>
            </li>
            <li className="flex items-center gap-2">
              <Check className="w-4 h-4 text-amber-400 shrink-0" />
              <span>Alertes temps réel prioritaires et synchronisation multi-appareils</span>
            </li>
          </ul>
        </div>
      </section>

      {/* Priority High-Certainty Picks */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-2xl font-bold text-white">
            Sélections Priorité Sûre & Conseils d’Experts
          </h3>
          <span className="text-xs text-emerald-400 font-medium">
            Triées par indice de fiabilité statistique
          </span>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          {expertMatches.map((match, idx) => {
            const safety = computeMatchSafetyProfile(match);
            const note = match.expertNote || {
              analystName: 'Modèle ApexQuant',
              analystRole: 'Sélection Haute Fiabilité',
              verdict: `${safety.reasonSummary} — Marché sécurisé : ${safety.safeMarketLabel}.`,
              recommendedStakeUnits: safety.priorityTier === 'priority_safe' ? 3 : 2,
              expectedValuePct: Number(Math.max(4.5, (safety.safetyScore - 58) * 0.36).toFixed(1)),
            };
            const isMarc = note.analystName.includes('Marc');
            const imgKey = isMarc ? 'marc' : 'claire';
            const imgSrc = isMarc
              ? '/src/assets/images/expert_analyst_marc_1796682502209.jpg'
              : '/src/assets/images/expert_analyst_claire_1796682502316.jpg';

            const isLockedCard = !isPremium && isQuotaExhausted;
            const handleLockedAction = () => {
              if (typeof window !== 'undefined') {
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }
              setPaymentMessage(
                `Accès gratuits épuisés (${saasQuota?.usedToday ?? FREE_DAILY_AI_LIMIT}/${saasQuota?.dailyLimit ?? FREE_DAILY_AI_LIMIT}). Réglez l’abonnement Pro Élite (19,90 €/mois) pour ouvrir ces pronostics.`,
              );
            };

            return (
              <article
                key={match.id}
                onClick={() => (isLockedCard ? handleLockedAction() : onSelectMatch(match))}
                className={`bg-[#131a26] border rounded-2xl p-5 flex flex-col justify-between gap-4 cursor-pointer transition-colors ${
                  isLockedCard
                    ? 'border-amber-500/25 hover:border-amber-500/45'
                    : 'border-white/10 hover:border-emerald-500/40'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-11 h-11 rounded-full overflow-hidden bg-slate-800 border border-white/10 shrink-0">
                        {!imgErrors[imgKey + idx] ? (
                          <img
                            src={imgSrc}
                            alt={`Portrait de ${note.analystName}`}
                            referrerPolicy="no-referrer"
                            onError={() => setImgErrors((e) => ({ ...e, [imgKey + idx]: true }))}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-xs font-bold text-slate-300">
                            {note.analystName.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate">
                          {note.analystName}
                        </div>
                        <div className="text-xs text-slate-400 truncate">{note.analystRole}</div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-xs text-slate-400">Indice Sûreté</div>
                      <div className="font-mono text-sm font-bold text-emerald-400 tabular-nums">
                        {safety.safetyScore}% · +{note.expectedValuePct}% EV
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-white/10">
                    <div className="text-xs text-slate-400 flex flex-wrap items-center gap-1.5">
                      <span>{match.league}</span>
                      <span>·</span>
                      <span>{match.minuteOrTime}</span>
                      <span>·</span>
                      {isPremium ? (
                        <span className="text-emerald-300 font-medium">{safety.safeMarketLabel}</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-300 font-medium">
                          <Lock className="w-3 h-3" />
                          <span>Sélection Pro Élite verrouillée</span>
                        </span>
                      )}
                    </div>
                    <div className="font-display text-xl font-bold text-white mt-0.5">
                      {match.homeTeam} vs {match.awayTeam}
                    </div>
                  </div>

                  {isPremium ? (
                    <p className="text-xs text-slate-200 leading-relaxed">{note.verdict}</p>
                  ) : (
                    <div className="p-3.5 rounded-xl bg-[#0b0f17] border border-amber-500/20 flex items-center gap-2.5 text-xs text-slate-300">
                      <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                      <span>
                        {isQuotaExhausted
                          ? `Accès gratuits épuisés (${saasQuota?.usedToday ?? FREE_DAILY_AI_LIMIT}/${saasQuota?.dailyLimit ?? FREE_DAILY_AI_LIMIT}) — Sélection et verdict Pro Élite verrouillés.`
                          : 'Verdict & stratégie Pro Élite verrouillés — accessible uniquement après paiement effectif.'}
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/10 text-xs">
                  <span className="font-mono text-slate-300 tabular-nums">
                    {isPremium
                      ? `Mise conseillée : ${note.recommendedStakeUnits} unités`
                      : isQuotaExhausted
                        ? 'Statut : Quota gratuit passé · Paiement requis'
                        : 'Statut : Paiement requis'}
                  </span>
                  {isLockedCard ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleLockedAction();
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-300 font-semibold inline-flex items-center gap-1.5 hover:bg-amber-500/25 transition-colors shrink-0"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Verrouillé · Pro Élite</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectMatch(match);
                      }}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-white font-medium hover:bg-white/10 transition-colors shrink-0"
                    >
                      Ouvrir le match
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Interactive Kelly Bankroll & Stake Optimizer */}
      <section className="bg-[#131a26] border border-white/10 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-emerald-400" />
            <h3 className="font-display text-2xl font-bold text-white">
              Calculateur de Mise Optimale (Critère de Kelly Fractionné)
            </h3>
          </div>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            Bankroll : {prefs.bankroll} €
          </span>
        </div>

        <div className="grid sm:grid-cols-3 gap-5 items-center">
          <label className="space-y-2 text-xs">
            <div className="flex justify-between text-slate-300">
              <span>Cote du bookmaker</span>
              <span className="font-mono font-semibold text-white tabular-nums">
                {kellyOdds.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min="1.25"
              max="4.50"
              step="0.05"
              value={kellyOdds}
              onChange={(e) => setKellyOdds(Number(e.target.value))}
              className="w-full accent-emerald-500 min-h-[44px]"
            />
          </label>

          <label className="space-y-2 text-xs">
            <div className="flex justify-between text-slate-300">
              <span>Probabilité estimée IA</span>
              <span className="font-mono font-semibold text-white tabular-nums">{kellyProb}%</span>
            </div>
            <input
              type="range"
              min="25"
              max="88"
              step="1"
              value={kellyProb}
              onChange={(e) => setKellyProb(Number(e.target.value))}
              className="w-full accent-emerald-500 min-h-[44px]"
            />
          </label>

          <div className="bg-[#0b0f17] border border-white/10 rounded-xl p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-400">Mise recommandée</div>
              <div className="font-mono text-2xl font-bold text-emerald-400 tabular-nums mt-0.5">
                {recommendedEur} €
              </div>
              <div className="text-[11px] font-mono text-slate-400 tabular-nums">
                {recommendedPct.toFixed(1)}% de votre capital
              </div>
            </div>
            <ShieldCheck className="w-7 h-7 text-emerald-500/80 shrink-0" />
          </div>
        </div>
      </section>
    </div>
  );
};
