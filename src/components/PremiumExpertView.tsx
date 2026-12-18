import React, { useState } from 'react';
import { Award, CheckCircle2, ShieldCheck, TrendingUp } from 'lucide-react';
import {
  computeMatchSafetyProfile,
  type SaasQuotaStatus,
  type SportsMatch,
} from '../shared/sportsData';
import type { LocalUserPreferences } from '../services/offlineCache';

interface PremiumExpertViewProps {
  matches: SportsMatch[];
  prefs: LocalUserPreferences;
  saasQuota?: SaasQuotaStatus;
  quotaExceeded?: boolean;
  isAuthenticated?: boolean;
  isOnline?: boolean;
  onSignIn?: () => void;
  onVerifySubscription?: () => Promise<boolean>;
  onSelectMatch: (match: SportsMatch) => void;
}

export const PremiumExpertView: React.FC<PremiumExpertViewProps> = ({
  matches,
  prefs,
  onSelectMatch,
}) => {
  const [kellyOdds, setKellyOdds] = useState(1.88);
  const [kellyProb, setKellyProb] = useState(61);
  const [imgErrors, setImgErrors] = useState<Record<string, boolean>>({});

  const b = Math.max(0.05, kellyOdds - 1);
  const p = kellyProb / 100;
  const rawKelly = (b * p - (1 - p)) / b;
  const recommendedPct = Math.max(0, Math.min(10, rawKelly * 100 * 0.5));
  const recommendedEur = Math.round((recommendedPct / 100) * prefs.bankroll);

  const expertMatches = [...matches]
    .filter(
      (m) =>
        m.status !== 'finished' &&
        (m.isPremiumFeatured ||
          m.expertNote ||
          computeMatchSafetyProfile(m).priorityTier === 'priority_safe'),
    )
    .sort(
      (a, b) =>
        computeMatchSafetyProfile(b).safetyScore - computeMatchSafetyProfile(a).safetyScore,
    )
    .slice(0, 8);

  return (
    <div className="space-y-8">
      {/* Free Open Access Header */}
      <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#131a26]">
        <div className="grid lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-6 sm:p-8 space-y-5">
            <div className="text-xs text-emerald-400 font-semibold flex items-center gap-2">
              <Award className="w-4 h-4 shrink-0" />
              <span>ApexProno · Accès 100 % Gratuit &amp; Illimité</span>
            </div>

            <h2
              className="font-display text-3xl sm:text-4xl font-bold text-white leading-tight"
              style={{ textWrap: 'balance' }}
            >
              Priorité aux matchs à haute fiabilité statistique
            </h2>

            <p className="text-sm text-slate-300 leading-relaxed max-w-2xl">
              Toutes les analyses IA, sélections d’experts, probabilités de scores exacts et stratégies de couverture sont ouvertes gratuitement et sans limite quotidienne.
            </p>

            <div className="inline-flex min-h-[44px] px-4 py-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 text-emerald-300 text-xs sm:text-sm font-semibold items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Analyses IA, verdicts d’experts et stratégies de couverture débloqués</span>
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
              <span className="font-semibold text-white">Couverture Football Complète</span>
              <span className="mx-1.5 text-slate-400">·</span>
              <span>Ligue des Champions, Premier League, Ligue 1, LaLiga, Serie A</span>
            </div>
          </div>
        </div>
      </section>

      {/* Priority High-Certainty Picks (All Unlocked) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-2xl font-bold text-white">
            Sélections Priorité Sûre &amp; Conseils d’Experts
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

            return (
              <article
                key={match.id}
                onClick={() => onSelectMatch(match)}
                className="bg-[#131a26] border border-white/10 hover:border-emerald-500/40 rounded-2xl p-5 flex flex-col justify-between gap-4 cursor-pointer transition-colors"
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
                      <span className="text-emerald-300 font-medium">{safety.safeMarketLabel}</span>
                    </div>
                    <div className="font-display text-xl font-bold text-white mt-0.5">
                      {match.homeTeam} vs {match.awayTeam}
                    </div>
                  </div>

                  <p className="text-xs text-slate-200 leading-relaxed">{note.verdict}</p>
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/10 text-xs">
                  <span className="font-mono text-slate-300 tabular-nums">
                    Mise conseillée : {note.recommendedStakeUnits} unités
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectMatch(match);
                    }}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-semibold hover:bg-emerald-400 transition-colors shrink-0"
                  >
                    Ouvrir le match
                  </button>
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
