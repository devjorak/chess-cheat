import { Chess } from 'chess.js';
import { EngineAnalysisResult } from '../types/chess';
import { analyzePosition } from './chessEngine';

export type HistoryNavAction = 'undo' | 'redo' | 'start' | 'end';

export interface KeyResolutionOptions {
  isEditableTarget?: boolean;
  hasModifier?: boolean;
}

/**
 * Maps Chess.com-style arrow keys to move-history navigation actions:
 * - ArrowLeft  -> undo (step back 1 ply)
 * - ArrowRight -> redo (step forward 1 ply)
 * - ArrowUp    -> jump to start (ply 0)
 * - ArrowDown  -> jump to latest move (ply = totalMoves)
 */
export function resolveHistoryKeyAction(
  key: string,
  opts: KeyResolutionOptions = {}
): HistoryNavAction | null {
  if (opts.isEditableTarget || opts.hasModifier) {
    return null;
  }

  switch (key) {
    case 'ArrowLeft':
      return 'undo';
    case 'ArrowRight':
      return 'redo';
    case 'ArrowUp':
      return 'start';
    case 'ArrowDown':
      return 'end';
    default:
      return null;
  }
}

export function applyHistoryNavigation(
  currentPly: number,
  totalMoves: number,
  action: HistoryNavAction
): number {
  const safeTotal = Math.max(0, totalMoves);
  const clampedPly = Math.max(0, Math.min(safeTotal, currentPly));

  switch (action) {
    case 'undo':
      return Math.max(0, clampedPly - 1);
    case 'redo':
      return Math.min(safeTotal, clampedPly + 1);
    case 'start':
      return 0;
    case 'end':
      return safeTotal;
  }
}

export interface DualTurnAnalysis {
  current: EngineAnalysisResult;
  afterBestMoveFen: string | null;
  opponentReply: EngineAnalysisResult | null;
}

/**
 * Computes Stockfish recommendations for the current side to move AND
 * the opponent's best expected reply if the top recommended move is played.
 */
export function analyzeWithOpponentReply(
  fen: string,
  options?: { depth?: number; multiPv?: number }
): DualTurnAnalysis {
  const current = analyzePosition(fen, {
    depth: options?.depth ?? 3,
    multiPv: options?.multiPv ?? 3,
  });

  const topLine = current.lines[0];
  if (!topLine || current.status !== 'ready') {
    return {
      current,
      afterBestMoveFen: null,
      opponentReply: null,
    };
  }

  try {
    const nextChess = new Chess(fen);
    const firstUci = topLine.pvUci[0] ?? `${topLine.bestFrom}${topLine.bestTo}`;
    const promo = firstUci.length === 5 ? firstUci[4] : undefined;
    const played = nextChess.move({
      from: topLine.bestFrom,
      to: topLine.bestTo,
      promotion: promo as 'q' | 'r' | 'b' | 'n' | undefined,
    });

    if (!played) {
      return { current, afterBestMoveFen: null, opponentReply: null };
    }

    const afterBestMoveFen = nextChess.fen();
    const opponentReply = analyzePosition(afterBestMoveFen, {
      depth: Math.max(2, (options?.depth ?? 3) - 1),
      multiPv: 2,
    });

    return {
      current,
      afterBestMoveFen,
      opponentReply,
    };
  } catch {
    return {
      current,
      afterBestMoveFen: null,
      opponentReply: null,
    };
  }
}
