import React from 'react';
import { ArrowLeftRight, Pause, Play, RotateCcw, SkipForward, Swords } from 'lucide-react';
import { PieceColor } from '../types/chess';
import { BattleOutcome } from '../engine/battleEngine';

export type BattlePace = 'fast' | 'normal' | 'broadcast';

interface EngineBattlePanelProps {
  isBattleRunning: boolean;
  magnusColor: PieceColor;
  activeTurn: PieceColor;
  pace: BattlePace;
  outcome: BattleOutcome;
  battleMoveCount: number;
  lastBattleNote: string | null;
  onToggleBattle: () => void;
  onStepMove: () => void;
  onSwapSides: () => void;
  onPaceChange: (pace: BattlePace) => void;
  onNewDuel: () => void;
}

export const EngineBattlePanel: React.FC<EngineBattlePanelProps> = ({
  isBattleRunning,
  magnusColor,
  activeTurn,
  pace,
  outcome,
  battleMoveCount,
  lastBattleNote,
  onToggleBattle,
  onStepMove,
  onSwapSides,
  onPaceChange,
  onNewDuel,
}) => {
  const whiteName = magnusColor === 'w' ? 'Magnus Carlsen' : 'Stockfish';
  const blackName = magnusColor === 'b' ? 'Magnus Carlsen' : 'Stockfish';
  const activeFighter = activeTurn === magnusColor ? 'Magnus Carlsen' : 'Stockfish';

  return (
    <section
      className="py-4 space-y-3"
      aria-label="Magnus Carlsen versus Stockfish arena"
      data-testid="battle-panel"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Swords className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
            Magnus vs Stockfish
          </h3>
        </div>

        <button
          type="button"
          onClick={onSwapSides}
          disabled={isBattleRunning}
          aria-label="Swap Magnus Carlsen and Stockfish colors"
          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowLeftRight className="w-3 h-3" aria-hidden="true" />
          Swap Sides
        </button>
      </div>

      {/* Matchup Scoreboard Strip */}
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div
          className={`px-2.5 py-2 rounded-md border transition-colors ${
            activeTurn === 'w' && !outcome.finished
              ? 'border-emerald-500/60 bg-emerald-500/10'
              : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50'
          }`}
        >
          <span className="block text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
            White
          </span>
          <span className="font-semibold text-slate-900 dark:text-slate-100 truncate block">
            {whiteName}
          </span>
        </div>

        <div
          className={`px-2.5 py-2 rounded-md border transition-colors ${
            activeTurn === 'b' && !outcome.finished
              ? 'border-emerald-500/60 bg-emerald-500/10'
              : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50'
          }`}
        >
          <span className="block text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Black
          </span>
          <span className="font-semibold text-slate-900 dark:text-slate-100 truncate block">
            {blackName}
          </span>
        </div>
      </div>

      {/* Fight Controls */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onToggleBattle}
          disabled={outcome.finished}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap disabled:opacity-45 ${
            isBattleRunning
              ? 'bg-amber-600 text-white hover:bg-amber-500'
              : 'bg-emerald-600 text-white hover:bg-emerald-500'
          }`}
        >
          {isBattleRunning ? (
            <>
              <Pause className="w-3.5 h-3.5" aria-hidden="true" />
              Pause Fight
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              {battleMoveCount > 0 ? 'Resume Fight' : 'Start Fight'}
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onStepMove}
          disabled={isBattleRunning || outcome.finished}
          aria-label="Play 1 fight move"
          title="Play 1 move"
          className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
        >
          <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
          Step
        </button>

        <button
          type="button"
          onClick={onNewDuel}
          aria-label="Start fresh Magnus versus Stockfish duel"
          title="New duel from starting position"
          className="p-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Pace Selector + Live Status */}
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <div
          className="inline-flex p-0.5 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
          role="group"
          aria-label="Fight speed"
        >
          {(['fast', 'normal', 'broadcast'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => onPaceChange(p)}
              aria-pressed={pace === p}
              className={`px-2 py-0.5 text-[11px] font-medium rounded capitalize transition-colors ${
                pace === p
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {p}
            </button>
          ))}
        </div>

        <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
          {outcome.finished
            ? outcome.reason
            : isBattleRunning
              ? `${activeFighter} thinking...`
              : battleMoveCount > 0
                ? `${battleMoveCount} fight moves`
                : 'Any position works'}
        </span>
      </div>

      {outcome.finished ? (
        <div
          className="px-3 py-2 rounded-md border border-emerald-500/50 bg-emerald-500/10 text-xs font-medium text-emerald-800 dark:text-emerald-300"
          data-testid="battle-outcome"
        >
          {outcome.headline}
        </div>
      ) : lastBattleNote ? (
        <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug" data-testid="battle-note">
          {lastBattleNote}
        </p>
      ) : null}
    </section>
  );
};
