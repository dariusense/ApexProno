import React, { useState } from 'react';
import { Check, Crown, Lock, ShieldCheck, TrendingUp } from 'lucide-react';
import type { SportsMatch } from '../shared/sportsData';
import type { LocalUserPreferences } from '../services/offlineCache';

interface PremiumExpertViewProps {
  matches: SportsMatch[];
  prefs: LocalUserPreferences;
  onToggleSubscription: (tier: 'free' | 'premium') => void;
  onSelectMatch: (match: SportsMatch) => void;
}

export const PremiumExpertView: React.FC<PremiumExpertViewProps> = ({
  matches,
  prefs,
  onToggleSubscription,
  onSelectMatch,
}) => {
  const isPremium = prefs.subscriptionTier === 'premium';
  const [kellyOdds, setKellyOdds] = useState(1.88);
  const [kellyProb, setKellyProb] = useState(61);
  const [imgErrors, setImgErrors] = useState<Record<string, boolean>>({});

  const b = Math.max(0.05, kellyOdds - 1);
  const p = kellyProb / 100;
  const rawKelly = (b * p - (1 - p)) / b;
  const recommendedPct = Math.max(0, Math.min(10, rawKelly * 100 * 0.5));
  const recommendedEur = Math.round((recommendedPct / 100) * prefs.bankroll);

  const expertMatches = matches.filter((m) => m.isPremiumFeatured && m.expertNote);

  return (
    <div className="space-y-8">
      {/* Subscription Tier Header Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#131a26]">
        <div className="grid lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-6 sm:p-8 space-y-5">
            <div className="text-xs text-amber-400 font-semibold flex items-center gap-2">
              <Crown className="w-4 h-4 shrink-0" />
              <span>Abonnement Pro Élite · Analyses & Conseils d’Experts</span>
            </div>

            <h2
              className="font-display text-3xl sm:text-4xl font-bold text-white leading-tight"
              style={{ textWrap: 'balance' }}
            >
              Maximisez la valeur attendue avec nos analystes quantitatifs
            </h2>

            <p className="text-sm text-slate-300 leading-relaxed max-w-2xl">
              Accédez aux pronostics à espérance positive (EV+), au dimensionnement automatique de mise selon le critère de Kelly et aux alertes d’inversion de cotes en temps réel.
            </p>

            <div className="grid grid-cols-3 gap-4 pt-2 border-t border-white/10">
              <div>
                <div className="font-mono text-xl font-bold text-emerald-400 tabular-nums">+14,2%</div>
                <div className="text-xs text-slate-400 mt-0.5">ROI vérifié sur 6 mois</div>
              </div>
              <div>
                <div className="font-mono text-xl font-bold text-white tabular-nums">63,8%</div>
                <div className="text-xs text-slate-400 mt-0.5">Taux de réussite cotes ≥ 1.75</div>
              </div>
              <div>
                <div className="font-mono text-xl font-bold text-amber-400 tabular-nums">24/7</div>
                <div className="text-xs text-slate-400 mt-0.5">Couverture live & hors-ligne</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              {isPremium ? (
                <button
                  type="button"
                  onClick={() => onToggleSubscription('free')}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 text-sm font-semibold flex items-center gap-2 hover:bg-emerald-500/20 transition-colors"
                >
                  <Check className="w-4 h-4" />
                  <span>Abonnement Pro Élite actif (Revenir au plan Gratuit)</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onToggleSubscription('premium')}
                  className="min-h-[48px] px-6 py-3 rounded-xl bg-amber-400 text-slate-950 font-bold text-sm flex items-center gap-2 hover:bg-amber-300 transition-colors"
                >
                  <Crown className="w-4 h-4" />
                  <span>Activer Pro Élite · 19,90 €/mois (Essai immédiat)</span>
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 relative min-h-[220px] bg-slate-900">
            {!imgErrors.arena ? (
              <img
                src="/src/assets/images/court_basketball_arena_1796682501409.jpg"
                alt="Arène professionnelle de basketball avant coup d'envoi"
                referrerPolicy="no-referrer"
                onError={() => setImgErrors((p) => ({ ...p, arena: true }))}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-slate-800 to-slate-950 flex items-center justify-center p-6 text-slate-400 text-xs">
                Données Arène NBA & Euroleague
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#131a26] via-[#131a26]/40 to-transparent lg:bg-gradient-to-r" />
            <div className="absolute bottom-4 left-4 right-4 text-xs text-slate-200">
              <span className="font-semibold text-white">Couverture Multi-Ligues</span>
              <span className="mx-1.5 text-slate-400">·</span>
              <span>Ligue 1, Champions League, NBA, ATP, Top 14</span>
            </div>
          </div>
        </div>
      </section>

      {/* Expert Analysts Team */}
      <section className="space-y-4">
        <h3 className="font-display text-2xl font-bold text-white">
          Conseils & Sélections Exclusives d’Experts
        </h3>

        <div className="grid md:grid-cols-2 gap-4">
          {expertMatches.map((match, idx) => {
            const note = match.expertNote!;
            const isMarc = note.analystName.includes('Marc');
            const imgKey = isMarc ? 'marc' : 'claire';
            const imgSrc = isMarc
              ? '/src/assets/images/expert_analyst_marc_1796682502209.jpg'
              : '/src/assets/images/expert_analyst_claire_1796682502316.jpg';

            return (
              <article
                key={match.id}
                className="bg-[#131a26] border border-white/10 rounded-2xl p-5 flex flex-col justify-between gap-4"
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
                      <div className="text-xs text-slate-400">Valeur Attendue</div>
                      <div className="font-mono text-sm font-bold text-emerald-400 tabular-nums">
                        +{note.expectedValuePct}% EV
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-white/10">
                    <div className="text-xs text-slate-400">
                      {match.league} · {match.minuteOrTime}
                    </div>
                    <div className="font-display text-xl font-bold text-white mt-0.5">
                      {match.homeTeam} vs {match.awayTeam}
                    </div>
                  </div>

                  {isPremium ? (
                    <p className="text-xs text-slate-200 leading-relaxed">{note.verdict}</p>
                  ) : (
                    <div className="p-3.5 rounded-xl bg-[#0b0f17] border border-amber-500/20 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-xs text-slate-300">
                        <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                        <span>Analyse complète réservée aux membres Pro Élite</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleSubscription('premium')}
                        className="min-h-[40px] px-3 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 hover:bg-amber-300 transition-colors"
                      >
                        Débloquer
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/10 text-xs">
                  <span className="font-mono text-slate-300 tabular-nums">
                    Mise conseillée : {note.recommendedStakeUnits} unités
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectMatch(match)}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-white font-medium hover:bg-white/10 transition-colors"
                  >
                    Ouvrir les stats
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
