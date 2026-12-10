import React, { useEffect, useState } from 'react';
import { APEX_LOGO_DATA_URL } from '../assets/apexLogoInline';

interface StartupSplashProps {
  subtitle: string;
  developedBy: string;
  onFinish: () => void;
}

export const StartupSplash: React.FC<StartupSplashProps> = ({
  subtitle,
  developedBy,
  onFinish,
}) => {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const holdMs = prefersReducedMotion ? 550 : 1500;
    const exitMs = prefersReducedMotion ? 120 : 320;

    const holdTimer = window.setTimeout(() => {
      setExiting(true);
    }, holdMs);

    const doneTimer = window.setTimeout(() => {
      onFinish();
    }, holdMs + exitMs);

    return () => {
      window.clearTimeout(holdTimer);
      window.clearTimeout(doneTimer);
    };
  }, [onFinish]);

  return (
    <div
      role="status"
      aria-label="Chargement ApexProno — TOGETTECH"
      className={`fixed inset-0 z-50 bg-[#0b0f17] flex flex-col items-center justify-center px-6 pt-safe pb-safe transition-opacity duration-300 ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div className="flex flex-col items-center text-center gap-5 max-w-xs w-full">
        <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-3xl overflow-hidden bg-[#0b0f17] border border-emerald-500/25 flex items-center justify-center shadow-2xl shadow-emerald-950/40">
          <img
            src={APEX_LOGO_DATA_URL}
            alt="Logo ApexProno"
            decoding="sync"
            fetchPriority="high"
            className="w-full h-full object-cover"
          />
        </div>

        <div className="space-y-1.5">
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-white">
            ApexProno
          </h1>
          <p className="text-xs sm:text-sm font-medium text-emerald-400">
            {developedBy}
          </p>
          <p className="text-xs text-slate-400 pt-0.5">{subtitle}</p>
        </div>

        <div className="w-36 h-1 rounded-full bg-white/10 overflow-hidden mt-1">
          <div className="h-full w-full bg-emerald-500 origin-left animate-[splashProgress_1.45s_ease-out_forwards]" />
        </div>
      </div>
    </div>
  );
};
