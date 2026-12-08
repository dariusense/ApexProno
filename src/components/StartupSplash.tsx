import React, { useEffect, useState } from 'react';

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
        <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-3xl bg-[#131a26] border border-white/10 flex items-center justify-center shadow-2xl shadow-emerald-950/40">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 512 512"
            fill="none"
            className="w-16 h-16 sm:w-20 sm:h-20"
            aria-hidden="true"
          >
            <rect width="512" height="512" rx="112" fill="#0B0F17" />
            <rect x="24" y="24" width="464" height="464" rx="92" stroke="#1E293B" strokeWidth="8" />
            <path
              d="M124 352L204 248L276 292L388 152"
              stroke="#10B981"
              strokeWidth="32"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M320 152H388V220"
              stroke="#10B981"
              strokeWidth="32"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="204" cy="248" r="18" fill="#F8FAFC" />
            <circle cx="276" cy="292" r="18" fill="#F8FAFC" />
          </svg>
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
