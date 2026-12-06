import { Chess } from 'chess.js';
import { PieceColor } from '../types/chess';

export type ArTriggerMode = 'opponent_only' | 'both_turns';

export interface BoardAppearanceInfo {
  style: string;
  boardType: 'physical' | 'digital';
  squarePalette: string;
  pieceStyle: string;
  angle: string;
  lighting: string;
}

export interface ArMoveTransition {
  changed: boolean;
  detectedSan: string | null;
  from: string | null;
  to: string | null;
  moverColor: PieceColor | null;
  inferredNextTurn: PieceColor | null;
}

export interface ArSuggestionGateResult {
  shouldShowArrows: boolean;
  state: 'ready_your_turn' | 'ready_both_turns' | 'waiting_for_opponent';
  headline: string;
  sublabel: string;
}

function fenPlacement(fen: string): string {
  return fen.trim().split(/\s+/)[0] ?? '';
}

function fenTurn(fen: string): PieceColor {
  return fen.trim().split(/\s+/)[1] === 'b' ? 'b' : 'w';
}

/**
 * Compares two scanned board positions and determines whether a legal chess move
 * occurred between them (trying both active turn and opposite turn in case the vision
 * model defaulted turn='w' on a physical board without move highlights).
 */
export function detectBoardTransition(
  prevFen: string | null,
  nextFen: string
): ArMoveTransition {
  const nextPlacement = fenPlacement(nextFen);
  if (!prevFen) {
    return {
      changed: false,
      detectedSan: null,
      from: null,
      to: null,
      moverColor: null,
      inferredNextTurn: fenTurn(nextFen),
    };
  }

  const prevPlacement = fenPlacement(prevFen);
  if (prevPlacement === nextPlacement) {
    return {
      changed: false,
      detectedSan: null,
      from: null,
      to: null,
      moverColor: null,
      inferredNextTurn: fenTurn(prevFen),
    };
  }

  const primaryTurn = fenTurn(prevFen);
  const altTurn: PieceColor = primaryTurn === 'w' ? 'b' : 'w';

  for (const candidateTurn of [primaryTurn, altTurn]) {
    try {
      const parts = prevFen.trim().split(/\s+/);
      const testFen = `${parts[0]} ${candidateTurn} ${parts[2] ?? '-'} - 0 1`;
      const chess = new Chess(testFen);
      const legalMoves = chess.moves({ verbose: true });

      for (const mv of legalMoves) {
        const clone = new Chess(testFen);
        clone.move({ from: mv.from, to: mv.to, promotion: mv.promotion });
        if (fenPlacement(clone.fen()) === nextPlacement) {
          return {
            changed: true,
            detectedSan: mv.san,
            from: mv.from,
            to: mv.to,
            moverColor: candidateTurn,
            inferredNextTurn: candidateTurn === 'w' ? 'b' : 'w',
          };
        }
      }
    } catch {
      // Ignore illegal test FEN
    }
  }

  // Board changed by more than 1 ply (or setup edit); infer which side moved by comparing piece deltas
  return {
    changed: true,
    detectedSan: null,
    from: null,
    to: null,
    moverColor: null,
    inferredNextTurn: fenTurn(nextFen),
  };
}

/**
 * Decides whether AR move arrows and recommendations should be shown right now.
 * - In 'opponent_only' mode: ONLY reveals your best move once it is your turn
 *   (after the opponent has moved). While it's the opponent's turn, hides arrows
 *   and waits cleanly.
 * - In 'both_turns' mode: always displays live AR arrows for whichever side is to move.
 */
export function evaluateArSuggestionGate(params: {
  activeTurn: PieceColor;
  playerSide: PieceColor;
  triggerMode: ArTriggerMode;
  lastOpponentMoveSan?: string | null;
}): ArSuggestionGateResult {
  const { activeTurn, playerSide, triggerMode, lastOpponentMoveSan } = params;
  const isYourTurn = activeTurn === playerSide;
  const activeColorName = activeTurn === 'w' ? 'White' : 'Black';

  if (triggerMode === 'both_turns') {
    return {
      shouldShowArrows: true,
      state: 'ready_both_turns',
      headline: isYourTurn
        ? `Your move (${activeColorName})`
        : `Opponent's move (${activeColorName})`,
      sublabel: isYourTurn
        ? 'Showing live AR best move for you'
        : 'Both-turns toggle ON — showing opponent threats & best replies',
    };
  }

  if (!isYourTurn) {
    return {
      shouldShowArrows: false,
      state: 'waiting_for_opponent',
      headline: 'Waiting for opponent to move...',
      sublabel: `Opponent (${activeColorName}) is to move · AR arrow will appear automatically after they play`,
    };
  }

  return {
    shouldShowArrows: true,
    state: 'ready_your_turn',
    headline: lastOpponentMoveSan
      ? `Opponent played ${lastOpponentMoveSan} — Your move!`
      : `Your turn (${activeColorName})`,
    sublabel: 'AR best-move arrow locked onto the board',
  };
}

export interface ArBoardThemePreset {
  id: string;
  label: string;
  appearance: BoardAppearanceInfo;
  lightSquare: string;
  darkSquare: string;
  frameColor: string;
  woodGrain?: boolean;
  marbleTexture?: boolean;
  perspective: boolean;
}

export const AR_BOARD_STYLE_PRESETS: readonly ArBoardThemePreset[] = [
  {
    id: 'staunton-wood',
    label: 'Physical Staunton Wood (Angled)',
    appearance: {
      style: 'Physical Staunton Wood',
      boardType: 'physical',
      squarePalette: 'Walnut & Maple',
      pieceStyle: 'Weighted Staunton 3D',
      angle: 'Angled Perspective',
      lighting: 'Natural Room Light',
    },
    lightSquare: '#E8CFA6',
    darkSquare: '#8B5A2B',
    frameColor: '#4A2C14',
    woodGrain: true,
    perspective: true,
  },
  {
    id: 'chesscom-green',
    label: 'Chess.com Tournament Green (2D)',
    appearance: {
      style: 'Chess.com Tournament Green',
      boardType: 'digital',
      squarePalette: 'Emerald & Cream',
      pieceStyle: 'Neo 2D Flat',
      angle: 'Top-Down Screen',
      lighting: 'Crisp Display',
    },
    lightSquare: '#EEEED2',
    darkSquare: '#769656',
    frameColor: '#262421',
    perspective: false,
  },
  {
    id: 'carrara-marble',
    label: 'Carrara & Onyx Marble (3D)',
    appearance: {
      style: 'Luxury Marble & Onyx Set',
      boardType: 'physical',
      squarePalette: 'Carrara White & Slate Onyx',
      pieceStyle: 'Carved Stone 3D',
      angle: 'Angled Perspective',
      lighting: 'Soft Overhead',
    },
    lightSquare: '#E6E9EE',
    darkSquare: '#475569',
    frameColor: '#1E293B',
    marbleTexture: true,
    perspective: true,
  },
  {
    id: 'club-vinyl',
    label: 'Club Roll-Up Vinyl Mat (Angled)',
    appearance: {
      style: 'Tournament Vinyl Roll-Up',
      boardType: 'physical',
      squarePalette: 'Forest Green & Buff',
      pieceStyle: 'Club Plastic Staunton',
      angle: 'Angled Perspective',
      lighting: 'Club Hall Lighting',
    },
    lightSquare: '#F2E7C9',
    darkSquare: '#2F6F4E',
    frameColor: '#1D4731',
    perspective: true,
  },
];
