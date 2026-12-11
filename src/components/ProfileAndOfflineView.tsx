import React from 'react';
import type { User } from 'firebase/auth';
import { Cloud, Crown, LogIn, LogOut } from 'lucide-react';
import { FREE_DAILY_AI_LIMIT, type SaasQuotaStatus } from '../shared/sportsData';
import type { LocalUserPreferences } from '../services/offlineCache';
import { SupportContactCard } from './SupportContactCard';

interface ProfileAndOfflineViewProps {
  user: User | null;
  authReady: boolean;
  prefs: LocalUserPreferences;
  saasQuota?: SaasQuotaStatus;
  isOnline: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenPremium?: () => void;
}

export const ProfileAndOfflineView: React.FC<ProfileAndOfflineViewProps> = ({
  user,
  authReady,
  prefs,
  saasQuota,
  isOnline,
  onSignIn,
  onSignOut,
  onOpenPremium,
}) => {
  const isPremium = prefs.subscriptionTier === 'premium';

  return (
    <div className="grid lg:grid-cols-12 gap-6 items-start">
      {/* Account & Plan */}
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
                <Crown
                  className={`w-3.5 h-3.5 ${isPremium ? 'text-amber-400' : 'text-emerald-400'}`}
                />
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
        </div>
      </section>

      {/* Support & Assistance */}
      <div className="lg:col-span-7">
        <SupportContactCard user={user} isOnline={isOnline} onSignIn={onSignIn} />
      </div>
    </div>
  );
};
