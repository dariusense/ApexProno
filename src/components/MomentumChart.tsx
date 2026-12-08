import React from 'react';
import type { MomentumPoint } from '../shared/sportsData';

interface MomentumChartProps {
  data: MomentumPoint[];
  homeShort: string;
  awayShort: string;
}

export const MomentumChart: React.FC<MomentumChartProps> = ({
  data,
  homeShort,
  awayShort,
}) => {
  if (!data || data.length === 0) return null;

  const width = 360;
  const height = 128;
  const padX = 24;
  const padY = 16;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const toPoints = (values: number[]) =>
    values
      .map((v, idx) => {
        const x = padX + (idx / Math.max(1, values.length - 1)) * innerW;
        const y = padY + ((100 - Math.max(0, Math.min(100, v))) / 100) * innerH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  const homePoints = toPoints(data.map((d) => d.home));
  const awayPoints = toPoints(data.map((d) => d.away));

  return (
    <div className="bg-[#0b0f17]/70 border border-white/10 rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-slate-200">Dynamique & Momentum en direct</span>
        <div className="flex items-center gap-4 font-mono tabular-nums">
          <span className="flex items-center gap-1.5 text-emerald-400">
            <span className="w-2.5 h-0.5 bg-emerald-400 inline-block" />
            {homeShort}
          </span>
          <span className="flex items-center gap-1.5 text-slate-400">
            <span className="w-2.5 h-0.5 bg-slate-400 inline-block" />
            {awayShort}
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-32 overflow-visible"
        role="img"
        aria-label={`Graphique de momentum entre ${homeShort} et ${awayShort}`}
      >
        <line
          x1={padX}
          y1={padY + innerH * 0.5}
          x2={width - padX}
          y2={padY + innerH * 0.5}
          stroke="rgba(255,255,255,0.1)"
          strokeDasharray="4 4"
        />
        <polyline
          fill="none"
          stroke="#94a3b8"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={awayPoints}
        />
        <polyline
          fill="none"
          stroke="#10b981"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={homePoints}
        />
        {data.map((d, idx) => {
          const x = padX + (idx / Math.max(1, data.length - 1)) * innerW;
          const yHome = padY + ((100 - d.home) / 100) * innerH;
          return (
            <g key={d.minute}>
              <circle cx={x} cy={yHome} r="3" fill="#10b981" />
              <text
                x={x}
                y={height - 2}
                textAnchor="middle"
                className="fill-slate-500 text-[10px] font-mono"
              >
                {d.minute}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
