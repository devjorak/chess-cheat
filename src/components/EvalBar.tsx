import React from 'react';
import { evalToWhitePercentage, formatEvalScore } from '../engine/chessEngine';
import { PieceColor } from '../types/chess';

interface EvalBarProps {
  scoreCp: number;
  mate: number | null;
  orientation: PieceColor;
  isAnalyzing?: boolean;
}

export const EvalBar: React.FC<EvalBarProps> = ({
  scoreCp,
  mate,
  orientation,
  isAnalyzing = false,
}) => {
  const whitePct = evalToWhitePercentage(scoreCp, mate);
  const label = formatEvalScore(scoreCp, mate);
  const whiteAdvantage = mate !== null ? mate > 0 : scoreCp >= 0;

  // White occupies the bottom when orientation === 'w', top when orientation === 'b'
  const topIsBlack = orientation === 'w';
  const topHeight = topIsBlack ? 100 - whitePct : whitePct;
  const bottomHeight = topIsBlack ? whitePct : 100 - whitePct;

  return (
    <div
      className="relative flex flex-col w-7 sm:w-8 shrink-0 rounded-md overflow-hidden border border-slate-300 dark:border-slate-700 select-none bg-slate-900"
      aria-label={`Engine evaluation ${label}`}
      data-testid="eval-bar"
    >
      {/* Top half */}
      <div
        className={`w-full transition-[height] duration-300 ease-out flex items-start justify-center pt-1.5 ${
          topIsBlack ? 'bg-slate-900 text-slate-100' : 'bg-slate-100 text-slate-900'
        }`}
        style={{ height: `${topHeight}%` }}
      >
        {((topIsBlack && !whiteAdvantage) || (!topIsBlack && whiteAdvantage)) && (
          <span className="font-mono text-[10px] font-semibold tabular-nums tracking-tighter leading-none">
            {label}
          </span>
        )}
      </div>

      {/* Center equilibrium mark */}
      <div
        className="pointer-events-none absolute left-0 right-0 top-1/2 h-px bg-emerald-500/50 z-10"
        aria-hidden="true"
      />

      {/* Bottom half */}
      <div
        className={`w-full transition-[height] duration-300 ease-out flex items-end justify-center pb-1.5 ${
          topIsBlack ? 'bg-slate-100 text-slate-900' : 'bg-slate-900 text-slate-100'
        }`}
        style={{ height: `${bottomHeight}%` }}
      >
        {((topIsBlack && whiteAdvantage) || (!topIsBlack && !whiteAdvantage)) && (
          <span className="font-mono text-[10px] font-semibold tabular-nums tracking-tighter leading-none">
            {label}
          </span>
        )}
      </div>

      {isAnalyzing && (
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-emerald-500 animate-pulse"
          aria-hidden="true"
        />
      )}
    </div>
  );
};
