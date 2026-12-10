import React, { useState } from 'react';
import { Globe, LockOpen, ShieldCheck, Sparkles, UserPlus } from 'lucide-react';
import type { RiskProfile, SportId } from '../shared/sportsData';
import { APEX_LOGO_DATA_URL } from '../assets/apexLogoInline';

export interface OnboardingRegistrationInput {
  pseudo: string;
  riskProfile: RiskProfile;
  favoriteSports: SportId[];
  favoriteLeagues: string[];
  bankroll: number;
}

interface AuthOnboardingViewProps {
  initialInput: OnboardingRegistrationInput;
  isSubmitting: boolean;
  error: string | null;
  onRegisterWithGoogle: (input: OnboardingRegistrationInput) => Promise<void>;
  onContinueOfflineGuest: (input: OnboardingRegistrationInput) => void;
}

const SPORTS: { id: SportId; label: string }[] = [
  { id: 'football', label: 'Football' },
  { id: 'basketball', label: 'Basketball' },
  { id: 'tennis', label: 'Tennis' },
  { id: 'rugby', label: 'Rugby' },
];

const RISKS: { id: RiskProfile; label: string; hint: string }[] = [
  { id: 'prudent', label: 'Prudent', hint: 'Cotes maîtrisées & risque faible' },
  { id: 'equilibre', label: 'Équilibré', hint: 'Ratio rendement / fiabilité optimal' },
  { id: 'audacieux', label: 'Audacieux', hint: 'Value bets et cotes élevées' },
];

export const AuthOnboardingView: React.FC<AuthOnboardingViewProps> = ({
  initialInput,
  isSubmitting,
  error,
  onRegisterWithGoogle,
  onContinueOfflineGuest,
}) => {
  const [pseudo, setPseudo] = useState(initialInput.pseudo);
  const [riskProfile, setRiskProfile] = useState<RiskProfile>(initialInput.riskProfile);
  const [favoriteSports, setFavoriteSports] = useState<SportId[]>(initialInput.favoriteSports);
  const [bankroll, setBankroll] = useState(initialInput.bankroll);
  const [localError, setLocalError] = useState<string | null>(null);

  const toggleSport = (id: SportId) => {
    const exists = favoriteSports.includes(id);
    if (exists && favoriteSports.length === 1) return;
    setFavoriteSports((prev) =>
      exists ? prev.filter((s) => s !== id) : [...prev, id],
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pseudo.trim();
    if (cleaned.length < 2 || cleaned.length > 40) {
      setLocalError('Votre pseudo doit contenir entre 2 et 40 caractères.');
      return;
    }
    setLocalError(null);
    await onRegisterWithGoogle({
      pseudo: cleaned,
      riskProfile,
      favoriteSports,
      favoriteLeagues: initialInput.favoriteLeagues,
      bankroll,
    });
  };

  const activeError = localError || error;

  return (
    <div className="min-h-screen bg-[#0b0f17] text-slate-100 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-4xl grid lg:grid-cols-12 bg-[#131a26] border border-white/10 rounded-3xl overflow-hidden">
        {/* Left Editorial Pitch */}
        <div className="lg:col-span-5 relative p-6 sm:p-8 flex flex-col justify-between bg-[#0f1622] border-b lg:border-b-0 lg:border-r border-white/10">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-3">
              <img
                src={APEX_LOGO_DATA_URL}
                alt="Logo ApexProno"
                decoding="sync"
                className="w-10 h-10 rounded-xl object-cover border border-white/10 shrink-0"
              />
              <span className="font-display text-3xl font-bold tracking-tight text-white">
                Apex<span className="text-emerald-400">Prono</span>
              </span>
            </div>
            <h1
              className="font-display text-3xl sm:text-4xl font-bold text-white leading-tight"
              style={{ textWrap: 'balance' }}
            >
              Pronostics temps réel, IA calibrée et salon communautaire
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Créez votre profil en quelques secondes pour débloquer le partage de pronostics en direct, les alertes push personnalisées et la synchronisation multi-appareils.
            </p>
          </div>

          <div className="pt-6 mt-6 border-t border-white/10 space-y-3 text-xs text-slate-300">
            <div className="flex items-center gap-2.5">
              <Globe className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Accès mondial libre, sans barrière VPN ni blocage géographique.</span>
            </div>
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Algorithme de décision calibré selon votre bankroll et vos sports.</span>
            </div>
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Mode hors-ligne intégré pour consulter vos analyses partout.</span>
            </div>
          </div>
        </div>

        {/* Right Registration Form */}
        <form onSubmit={handleSubmit} className="lg:col-span-7 p-6 sm:p-8 space-y-5">
          <div>
            <div className="text-xs font-medium text-emerald-400">Inscription rapide</div>
            <h2 className="font-display text-2xl font-bold text-white mt-0.5">
              Configurer votre compte joueur
            </h2>
          </div>

          {activeError && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200">
              {activeError}
            </div>
          )}

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-300">
              Pseudo public (affiché dans le chat)
            </span>
            <input
              type="text"
              value={pseudo}
              onChange={(e) => setPseudo(e.target.value)}
              maxLength={40}
              placeholder="Ex. LucasAnalytics"
              className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-[#0b0f17] border border-white/15 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </label>

          <div className="space-y-2">
            <span className="text-xs font-medium text-slate-300 block">Sports suivis</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {SPORTS.map((s) => {
                const active = favoriteSports.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => toggleSport(s.id)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-medium transition-colors ${
                      active
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-[#0b0f17] border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium text-slate-300 block">Profil de risque</span>
            <div className="grid sm:grid-cols-3 gap-2">
              {RISKS.map((r) => {
                const active = riskProfile === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setRiskProfile(r.id)}
                    className={`min-h-[48px] p-3 rounded-xl border text-left transition-colors ${
                      active
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-white'
                        : 'bg-[#0b0f17] border-white/10 text-slate-300 hover:bg-white/5'
                    }`}
                  >
                    <div className="text-xs font-semibold">{r.label}</div>
                    <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">{r.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <label className="block space-y-1.5">
            <div className="flex justify-between text-xs">
              <span className="text-slate-300 font-medium">Bankroll de référence</span>
              <span className="font-mono font-semibold text-emerald-400 tabular-nums">
                {bankroll} €
              </span>
            </div>
            <input
              type="range"
              min="100"
              max="5000"
              step="50"
              value={bankroll}
              onChange={(e) => setBankroll(Number(e.target.value))}
              className="w-full accent-emerald-500 min-h-[44px]"
            />
          </label>

          <div className="space-y-2.5 pt-2">
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-emerald-500 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 hover:bg-emerald-400 disabled:opacity-50 transition-colors"
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>
                {isSubmitting
                  ? 'Inscription en cours...'
                  : 'Créer mon compte avec Google'}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                onContinueOfflineGuest({
                  pseudo: pseudo.trim() || 'Visiteur',
                  riskProfile,
                  favoriteSports,
                  favoriteLeagues: initialInput.favoriteLeagues,
                  bankroll,
                })
              }
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-white/10 bg-white/5 text-slate-300 text-xs font-medium flex items-center justify-center gap-2 hover:bg-white/10 transition-colors"
            >
              <LockOpen className="w-3.5 h-3.5 shrink-0" />
              <span>Explorer les pronostics en mode local (sans chat)</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
