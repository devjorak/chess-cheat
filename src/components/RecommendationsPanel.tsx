import React from 'react';
import { ArrowRight, Play } from 'lucide-react';
import { HistoryMove, PieceColor } from '../types/chess';
import { DualTurnAnalysis } from '../engine/historyNavigation';
import { formatEvalScore } from '../engine/chessEngine';
import { EnginePersona, MagnusDualAnalysis } from '../engine/magnusEngine';
import { OpeningInfo } from '../engine/openingDetector';

interface RecommendationsPanelProps {
  enginePersona: EnginePersona;
  onEnginePersonaChange: (persona: EnginePersona) => void;
  dualAnalysis: DualTurnAnalysis;
  magnusAnalysis: MagnusDualAnalysis;
  opening: OpeningInfo;
  isAnalyzing: boolean;
  playerSide: PieceColor;
  onPlayerSideChange: (side: PieceColor) => void;
  onTurnChange: (turn: PieceColor) => void;
  hoveredLine: number | null;
  onHoverLine: (multipv: number | null) => void;
  onPlayMove: (uci: string) => void;
  history: HistoryMove[];
  currentPly: number;
  onJumpToPly: (ply: number) => void;
  coachSlot?: React.ReactNode;
  battleSlot?: React.ReactNode;
}

export const RecommendationsPanel: React.FC<RecommendationsPanelProps> = ({
  enginePersona,
  onEnginePersonaChange,
  dualAnalysis,
  magnusAnalysis,
  opening,
  isAnalyzing,
  playerSide,
  onPlayerSideChange,
  onTurnChange,
  hoveredLine,
  onHoverLine,
  onPlayMove,
  history,
  currentPly,
  onJumpToPly,
  coachSlot,
  battleSlot,
}) => {
  const isMagnus = enginePersona === 'magnus';
  const activeDual = isMagnus ? magnusAnalysis : dualAnalysis;
  const { current, opponentReply } = activeDual;
  const activeTurn = current.turn;
  const isYourTurn = activeTurn === playerSide;
  const activeColorLabel = activeTurn === 'w' ? 'White' : 'Black';
  const nextColorLabel = activeTurn === 'w' ? 'Black' : 'White';
  const topLine = current.lines[0] ?? null;
  const topReply = opponentReply?.lines[0] ?? null;

  // Group history into Chess.com full-move pairs
  const moveRows: Array<{
    moveNumber: number;
    white?: { move: HistoryMove; ply: number };
    black?: { move: HistoryMove; ply: number };
  }> = [];

  history.forEach((mv, index) => {
    const ply = index + 1;
    if (mv.color === 'w') {
      moveRows.push({
        moveNumber: mv.moveNumber,
        white: { move: mv, ply },
      });
    } else {
      const last = moveRows[moveRows.length - 1];
      if (last && !last.black) {
        last.black = { move: mv, ply };
      } else {
        moveRows.push({
          moveNumber: mv.moveNumber,
          black: { move: mv, ply },
        });
      }
    }
  });

  const engineLabel = isMagnus ? 'Magnus Carlsen' : 'Stockfish';

  return (
    <div className="flex flex-col divide-y divide-slate-200 dark:divide-slate-800">
      {/* Engine Switcher + Opening Display + Turn Controls */}
      <section className="py-4 space-y-3" aria-label="Engine and opening settings">
        <div>
          <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
            Engine
          </span>
          <div
            className="grid grid-cols-2 p-0.5 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            role="group"
            aria-label="Choose chess engine"
          >
            <button
              type="button"
              onClick={() => onEnginePersonaChange('stockfish')}
              aria-pressed={enginePersona === 'stockfish'}
              className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                enginePersona === 'stockfish'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Stockfish
            </button>
            <button
              type="button"
              onClick={() => onEnginePersonaChange('magnus')}
              aria-pressed={enginePersona === 'magnus'}
              className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                enginePersona === 'magnus'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Magnus Carlsen
            </button>
          </div>
        </div>

        {/* Detected Opening / Structure & Phase */}
        <div
          className="pt-0.5"
          data-testid="opening-display"
        >
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
              {opening.name}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0 whitespace-nowrap">
              {opening.eco ? `${opening.eco} · ` : ''}
              {opening.phase}
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
            {opening.description}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 pt-1">
          <div>
            <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              You play
            </span>
            <div
              className="grid grid-cols-2 p-0.5 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              role="group"
              aria-label="Choose your color"
            >
              <button
                type="button"
                onClick={() => onPlayerSideChange('w')}
                aria-pressed={playerSide === 'w'}
                className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  playerSide === 'w'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                White
              </button>
              <button
                type="button"
                onClick={() => onPlayerSideChange('b')}
                aria-pressed={playerSide === 'b'}
                className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  playerSide === 'b'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Black
              </button>
            </div>
          </div>

          <div>
            <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Side to move
            </span>
            <div
              className="grid grid-cols-2 p-0.5 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              role="group"
              aria-label="Choose active side to move"
            >
              <button
                type="button"
                onClick={() => onTurnChange('w')}
                aria-pressed={activeTurn === 'w'}
                className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  activeTurn === 'w'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                White
              </button>
              <button
                type="button"
                onClick={() => onTurnChange('b')}
                aria-pressed={activeTurn === 'b'}
                className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  activeTurn === 'b'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Black
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Engine Top Recommendations for Current Turn + Expected Reply */}
      <section className="py-4" aria-label="Engine recommendations">
        <div className="flex items-baseline justify-between gap-2 mb-1">
          <h2
            className="text-sm font-semibold text-slate-900 dark:text-slate-100"
            data-testid="active-turn-heading"
          >
            {isYourTurn ? 'Your Turn' : "Opponent's Turn"} · {activeColorLabel} to move
          </h2>
          <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
            {isAnalyzing ? 'Thinking...' : `${engineLabel} · D${current.depth}`}
          </span>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
          {isMagnus
            ? `Magnus mood: ${magnusAnalysis.emotion.label} — human practical moves`
            : `${isYourTurn ? 'Stockfish recommends for you' : 'Stockfish recommends for opponent'}`}
        </p>

        {current.status === 'checkmate' ? (
          <div className="p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300">
            Checkmate — {activeTurn === 'w' ? 'Black' : 'White'} wins. Press ← to undo.
          </div>
        ) : current.status === 'draw' ? (
          <div className="p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-300">
            Draw / Stalemate. Press ← to undo.
          </div>
        ) : (
          <div className="space-y-2" data-testid="stockfish-recommendations">
            {current.lines.map((line, index) => {
              const scoreLabel = formatEvalScore(line.scoreCp, line.mate);
              const isBest = index === 0;
              const isHovered = hoveredLine === line.multipv;
              const bestUci = line.pvUci[0] ?? `${line.bestFrom}${line.bestTo}`;
              const humanReason = isMagnus ? magnusAnalysis.humanReasons[line.multipv] : null;

              return (
                <div
                  key={`${enginePersona}-${line.multipv}-${bestUci}`}
                  onMouseEnter={() => onHoverLine(line.multipv)}
                  onMouseLeave={() => onHoverLine(null)}
                  className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg border transition-colors ${
                    isBest
                      ? 'border-emerald-500/50 bg-emerald-500/8 dark:bg-emerald-500/12'
                      : isHovered
                        ? 'border-amber-500/50 bg-amber-500/8 dark:bg-amber-500/10'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50'
                  }`}
                >
                  <div className="min-w-0 flex items-center gap-3">
                    <span
                      className={`font-mono text-xs font-semibold tabular-nums w-11 shrink-0 ${
                        isBest
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {scoreLabel}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {line.bestSan}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {line.bestFrom} → {line.bestTo}
                        </span>
                      </div>
                      {humanReason ? (
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                          {humanReason}
                        </p>
                      ) : line.pvSan.length > 1 ? (
                        <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          Line: {line.pvSan.slice(0, 4).join(' ')}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onPlayMove(bestUci)}
                    aria-label={`Play recommended move ${line.bestSan}`}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      isBest
                        ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                        : 'border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Play className="w-3 h-3" aria-hidden="true" />
                    Play
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Expected Reply on the Other Turn */}
        {topLine && opponentReply && (
          <div
            className="mt-3 pt-3 border-t border-slate-200/80 dark:border-slate-800/80"
            data-testid="opponent-reply-box"
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                {isYourTurn
                  ? `Opponent's Best Reply (${nextColorLabel})`
                  : `Your Best Reply (${nextColorLabel})`}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                after {topLine.bestSan}
              </span>
            </div>

            {opponentReply.status === 'checkmate' ? (
              <p className="mt-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                {topLine.bestSan} delivers immediate checkmate.
              </p>
            ) : topReply ? (
              <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-mono">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {topReply.bestSan}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    ({topReply.bestFrom} → {topReply.bestTo})
                  </span>
                  <span className="text-slate-400 dark:text-slate-500" aria-hidden="true">
                    ·
                  </span>
                  <span className="tabular-nums text-slate-600 dark:text-slate-300">
                    {formatEvalScore(topReply.scoreCp, topReply.mate)}
                  </span>
                </div>
                {opponentReply.lines[1] && (
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Alt: {opponentReply.lines[1].bestSan}
                  </span>
                )}
              </div>
            ) : (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Position ends in a draw after {topLine.bestSan}.
              </p>
            )}
          </div>
        )}
      </section>

      {/* Talking AI Magnus Carlsen Coach Slot */}
      {coachSlot}

      {/* Magnus Carlsen vs Stockfish Battle Arena Slot */}
      {battleSlot}

      {/* Chess.com-style Move List */}
      <section className="py-4" aria-label="Move list">
        <div className="flex items-baseline justify-between gap-2 mb-2.5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Moves
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {currentPly} / {history.length}
          </span>
        </div>

        <div
          className="max-h-[180px] overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40"
          data-testid="move-history"
        >
          {moveRows.length === 0 ? (
            <p className="px-3 py-3 text-xs text-slate-500 dark:text-slate-400">
              Play moves on the board or click Play on a recommendation. Use ← and → arrow keys to
              undo and redo.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono text-xs">
              {moveRows.map((row) => (
                <div
                  key={`${row.moveNumber}-${row.white?.ply ?? 'b'}-${row.black?.ply ?? ''}`}
                  className="grid grid-cols-[44px_1fr_1fr] items-center px-2 py-1"
                >
                  <span className="text-slate-400 dark:text-slate-500 tabular-nums pl-1">
                    {row.moveNumber}.{' '}
                  </span>
                  <div>
                    {row.white ? (
                      <button
                        type="button"
                        onClick={() => onJumpToPly(row.white!.ply)}
                        className={`w-full text-left px-2 py-1 rounded transition-colors ${
                          currentPly === row.white.ply
                            ? 'bg-emerald-600 text-white font-semibold'
                            : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {row.white.move.san}
                      </button>
                    ) : (
                      <span className="px-2 py-1 text-slate-400">...</span>
                    )}
                  </div>
                  <div>
                    {row.black ? (
                      <button
                        type="button"
                        onClick={() => onJumpToPly(row.black!.ply)}
                        className={`w-full text-left px-2 py-1 rounded transition-colors ${
                          currentPly === row.black.ply
                            ? 'bg-emerald-600 text-white font-semibold'
                            : 'text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        {row.black.move.san}
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <p className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          <ArrowRight className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>Press ← Undo · → Redo · ↑ Start · ↓ Latest</span>
        </p>
      </section>
    </div>
  );
};
