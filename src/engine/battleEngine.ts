import { Chess } from 'chess.js';
import { HistoryMove, PieceColor } from '../types/chess';
import { analyzePosition, formatEvalScore, moveToUci } from './chessEngine';
import { detectGamePhase } from './openingDetector';

export type BattleFighter = 'magnus' | 'stockfish';

export type BattleOutcome =
  | { finished: false }
  | {
      finished: true;
      winner: BattleFighter | 'draw';
      reason: string;
      headline: string;
    };

export interface BattleMoveChoice {
  fighter: BattleFighter;
  from: string;
  to: string;
  promotion?: 'q' | 'r' | 'b' | 'n';
  san: string;
  uci: string;
  scoreWhiteCp: number;
  mate: number | null;
  commentary: string;
  mood: string;
}

const CENTER_SQUARES = new Set(['d4', 'e4', 'd5', 'e5']);
const EXTENDED_CENTER = new Set([
  'c4', 'f4', 'c5', 'f5', 'c3', 'd3', 'e3', 'f3', 'c6', 'd6', 'e6', 'f6',
]);

// Curated Grandmaster opening book lines so every Magnus vs Stockfish battle plays a real, varied GM duel
const GM_OPENING_BOOK: Record<string, { magnus: string[]; stockfish: string[] }> = {
  '': {
    magnus: ['e4', 'd4', 'c4', 'Nf3'],
    stockfish: ['e4', 'd4', 'Nf3'],
  },
  e4: {
    magnus: ['c5', 'e5', 'e6', 'c6'],
    stockfish: ['e5', 'c5'],
  },
  d4: {
    magnus: ['Nf6', 'd5'],
    stockfish: ['Nf6', 'd5'],
  },
  c4: {
    magnus: ['e5', 'Nf6', 'c5'],
    stockfish: ['e5', 'Nf6'],
  },
  Nf3: {
    magnus: ['d5', 'Nf6', 'c5'],
    stockfish: ['d5', 'Nf6'],
  },
  'e4 e5': {
    magnus: ['Nf3', 'Nc3'],
    stockfish: ['Nf3'],
  },
  'e4 e5 Nf3': {
    magnus: ['Nc6', 'Nf6'],
    stockfish: ['Nc6'],
  },
  'e4 e5 Nf3 Nc6': {
    magnus: ['Bb5', 'Bc4', 'd4'],
    stockfish: ['Bb5', 'Bc4'],
  },
  'e4 e5 Nf3 Nc6 Bb5': {
    magnus: ['a6', 'Nf6'],
    stockfish: ['a6', 'Nf6'],
  },
  'e4 e5 Nf3 Nc6 Bc4': {
    magnus: ['Bc5', 'Nf6'],
    stockfish: ['Nf6', 'Bc5'],
  },
  'e4 c5': {
    magnus: ['Nf3', 'Nc3'],
    stockfish: ['Nf3'],
  },
  'e4 c5 Nf3': {
    magnus: ['d6', 'Nc6', 'e6'],
    stockfish: ['d6', 'Nc6'],
  },
  'e4 c5 Nf3 d6': {
    magnus: ['d4', 'Bb5+'],
    stockfish: ['d4'],
  },
  'e4 c5 Nf3 d6 d4': {
    magnus: ['cxd4'],
    stockfish: ['cxd4'],
  },
  'd4 Nf6': {
    magnus: ['c4', 'Bf4'],
    stockfish: ['c4'],
  },
  'd4 Nf6 c4': {
    magnus: ['e6', 'g6'],
    stockfish: ['e6', 'g6'],
  },
  'd4 Nf6 c4 e6': {
    magnus: ['g3', 'Nf3', 'Nc3'],
    stockfish: ['Nc3', 'Nf3'],
  },
  'd4 d5': {
    magnus: ['c4', 'Bf4'],
    stockfish: ['c4'],
  },
  'd4 d5 c4': {
    magnus: ['e6', 'c6'],
    stockfish: ['e6', 'c6'],
  },
};

function boardKeyFromFen(fen: string): string {
  const parts = fen.trim().split(/\s+/);
  return `${parts[0]} ${parts[1] ?? 'w'}`;
}

export function getBattleOutcome(
  fen: string,
  magnusColor: PieceColor,
  recentFens: string[] = []
): BattleOutcome {
  try {
    const chess = new Chess(fen);
    if (chess.isCheckmate()) {
      const loserColor = chess.turn();
      const winnerColor: PieceColor = loserColor === 'w' ? 'b' : 'w';
      const winner: BattleFighter = winnerColor === magnusColor ? 'magnus' : 'stockfish';
      return {
        finished: true,
        winner,
        reason: 'Checkmate',
        headline:
          winner === 'magnus'
            ? 'Magnus Carlsen defeats Stockfish by checkmate!'
            : 'Stockfish defeats Magnus Carlsen by checkmate!',
      };
    }

    if (chess.isStalemate()) {
      return {
        finished: true,
        winner: 'draw',
        reason: 'Stalemate',
        headline: 'Draw by stalemate — neither side broke through.',
      };
    }

    if (chess.isInsufficientMaterial()) {
      return {
        finished: true,
        winner: 'draw',
        reason: 'Insufficient material',
        headline: 'Draw by insufficient material.',
      };
    }

    if (chess.isThreefoldRepetition() || chess.isDraw()) {
      return {
        finished: true,
        winner: 'draw',
        reason: 'Repetition / 50-move draw',
        headline: 'Hard-fought draw between Magnus Carlsen and Stockfish.',
      };
    }

    // Check explicit repetition across recentFens
    const currentKey = boardKeyFromFen(fen);
    let occurrences = 0;
    for (const f of recentFens) {
      if (boardKeyFromFen(f) === currentKey) occurrences++;
    }
    if (occurrences >= 3) {
      return {
        finished: true,
        winner: 'draw',
        reason: 'Threefold repetition',
        headline: 'Draw by threefold repetition.',
      };
    }

    return { finished: false };
  } catch {
    return { finished: false };
  }
}

export function buildBattleCommentary(params: {
  fighter: BattleFighter;
  san: string;
  captured?: string;
  isCheck: boolean;
  isCheckmate: boolean;
  isCastle: boolean;
  scoreWhiteCp: number;
  mate: number | null;
  magnusColor: PieceColor;
  phase: 'Opening' | 'Middlegame' | 'Endgame';
  plyNumber: number;
}): { commentary: string; mood: string } {
  const {
    fighter,
    san,
    captured,
    isCheck,
    isCheckmate,
    isCastle,
    scoreWhiteCp,
    mate,
    magnusColor,
    phase,
    plyNumber,
  } = params;

  const magnusSign = magnusColor === 'w' ? 1 : -1;
  const magnusCp = magnusSign * scoreWhiteCp;
  const evalText = formatEvalScore(scoreWhiteCp, mate);

  if (isCheckmate) {
    if (fighter === 'magnus') {
      return {
        mood: 'Triumphant',
        commentary: `${san} — checkmate! Take that, silicon. Pure human intuition beats raw calculation today.`,
      };
    }
    return {
      mood: 'Frustrated & Respectful',
      commentary: `Ugh, ${san} is mate. Give Stockfish one tactical crack and it never lets go.`,
    };
  }

  if (fighter === 'magnus') {
    if (isCheck) {
      return {
        mood: 'Sharp & Pressing',
        commentary: `${san} with check! I want to keep Stockfish reacting instead of setting up its fortress.`,
      };
    }
    if (isCastle) {
      return {
        mood: 'Calm & Practical',
        commentary: `Castling with ${san}. King is safe, rooks connect — now let's steer this into a real human fight.`,
      };
    }
    if (captured) {
      return {
        mood: magnusCp >= 80 ? 'Sensing Blood' : 'Focused & Clinical',
        commentary: `I'll take with ${san}. Simplifying on my terms keeps the structure cleaner at ${evalText}.`,
      };
    }
    if (phase === 'Endgame') {
      return {
        mood: 'In the Zone (Grinding)',
        commentary: `${san}. Welcome to my endgame territory, Stockfish — let's squeeze every tiny edge here.`,
      };
    }
    if (plyNumber <= 6) {
      return {
        mood: 'Relaxed & Confident',
        commentary: `${san} keeps the game rich and slightly off-beat so Stockfish can't just cruise on memorized lines.`,
      };
    }
    if (magnusCp >= 140) {
      return {
        mood: 'Dryly Confident',
        commentary: `${san} tightens the screws. Even a 3600 engine hates defending a cramped position like this.`,
      };
    }
    if (magnusCp <= -140) {
      return {
        mood: 'Gritty & Resilient',
        commentary: `I'm under pressure here, so ${san} muddies the water and forces Stockfish to stay accurate.`,
      };
    }
    return {
      mood: 'Patient & Calculating',
      commentary: `Playing ${san} to improve piece harmony and ask Stockfish a subtle positional question.`,
    };
  }

  // Stockfish just moved — Magnus reacts to Stockfish!
  if (isCheck) {
    return {
      mood: 'Alert & Defiant',
      commentary: `Classic Stockfish — ${san} with check, always looking for the most forcing computer shot.`,
    };
  }
  if (captured) {
    return {
      mood: magnusCp <= -120 ? 'Annoyed at Silicon' : 'Unfazed',
      commentary: `Stockfish grabs with ${san}. Cold, materialistic machine move — let's see if my activity compensates.`,
    };
  }
  if (phase === 'Endgame') {
    return {
      mood: 'Locked In',
      commentary: `Stockfish plays ${san}. Fine, let's test its endgame technique against pure human grinding.`,
    };
  }
  if (magnusCp >= 120) {
    return {
      mood: 'Dryly Amused',
      commentary: `Interesting — Stockfish went for ${san}, and I actually like my practical chances a lot here.`,
    };
  }
  if (magnusCp <= -150) {
    return {
      mood: 'Feeling the Heat',
      commentary: `Oof, ${san} is annoying. Typical engine precision at ${evalText} — time to dig in and create counterplay.`,
    };
  }
  return {
    mood: 'Intrigued',
    commentary: `Stockfish chooses ${san}. Very concrete computer chess — now watch how a human handles this tension.`,
  };
}

/**
 * Picks the next move for either Magnus Carlsen (human GM style + opening variety + endgame grind)
 * or Stockfish (cold tactical depth-3 calculation) while avoiding accidental repetitions.
 */
export function pickBattleMove(params: {
  fen: string;
  fighter: BattleFighter;
  magnusColor: PieceColor;
  history: HistoryMove[];
  recentFens?: string[];
  randomFn?: () => number;
}): BattleMoveChoice | null {
  const { fen, fighter, magnusColor, history, recentFens = [], randomFn = Math.random } = params;

  const chess = new Chess(fen);
  if (chess.isGameOver()) return null;

  const phase = detectGamePhase(fen, history.length);
  const nextPly = history.length + 1;

  // 1. Check curated GM opening book for fresh, rich openings in the first 6 plies (when no custom edits exist)
  const hasEdits = history.some((m) => m.isEdit);
  if (!hasEdits && history.length <= 6) {
    const key = history.map((m) => m.san).join(' ');
    const bookEntry = GM_OPENING_BOOK[key];
    if (bookEntry) {
      const choices = fighter === 'magnus' ? bookEntry.magnus : bookEntry.stockfish;
      const legalChoices = choices.filter((san) => {
        try {
          const probe = new Chess(fen);
          return Boolean(probe.move(san));
        } catch {
          return false;
        }
      });

      if (legalChoices.length > 0) {
        const idx = Math.min(legalChoices.length - 1, Math.floor(randomFn() * legalChoices.length));
        const chosenSan = legalChoices[idx];
        const move = chess.move(chosenSan);
        if (move) {
          const reaction = buildBattleCommentary({
            fighter,
            san: move.san,
            captured: move.captured,
            isCheck: chess.inCheck(),
            isCheckmate: chess.isCheckmate(),
            isCastle: move.san === 'O-O' || move.san === 'O-O-O',
            scoreWhiteCp: 15,
            mate: null,
            magnusColor,
            phase: 'Opening',
            plyNumber: nextPly,
          });
          return {
            fighter,
            from: move.from,
            to: move.to,
            promotion: move.promotion as 'q' | 'r' | 'b' | 'n' | undefined,
            san: move.san,
            uci: moveToUci(move),
            scoreWhiteCp: 15,
            mate: null,
            commentary: reaction.commentary,
            mood: reaction.mood,
          };
        }
      }
    }
  }

  // 2. Deep tactical search (depth 3, 24k nodes — sharp and fast enough for real-time battles!)
  const analysis = analyzePosition(fen, {
    depth: 3,
    multiPv: fighter === 'magnus' ? 5 : 3,
    maxNodes: 24000,
  });

  if (analysis.status !== 'ready' || analysis.lines.length === 0) {
    return null;
  }

  const turnSign = analysis.turn === 'w' ? 1 : -1;
  const bestMoverCp = turnSign * analysis.lines[0].scoreCp;
  const hasForcedMate = analysis.lines[0].mate !== null;

  const recentCounts = new Map<string, number>();
  for (const rf of recentFens) {
    const k = boardKeyFromFen(rf);
    recentCounts.set(k, (recentCounts.get(k) ?? 0) + 1);
  }

  const scoredCandidates = analysis.lines.map((line) => {
    const moverCp = turnSign * line.scoreCp;
    const probe = new Chess(fen);
    const firstUci = line.pvUci[0] ?? `${line.bestFrom}${line.bestTo}`;
    const promo = firstUci.length === 5 ? (firstUci[4] as 'q' | 'r' | 'b' | 'n') : undefined;
    const move = probe.move({ from: line.bestFrom, to: line.bestTo, promotion: promo });

    let bonus = 0;

    if (move) {
      // Strong anti-repetition penalty when fighting for a win or in equal games
      const afterKey = boardKeyFromFen(probe.fen());
      const repeats = recentCounts.get(afterKey) ?? 0;
      if (repeats >= 1 && moverCp > -120) {
        bonus -= 95 * repeats;
      }

      if (fighter === 'magnus' && !hasForcedMate && bestMoverCp - moverCp <= 65) {
        // Magnus Carlsen signature style: king safety, central outposts, endgame king grind, avoid sterile queen trades
        if (move.san === 'O-O' || move.san === 'O-O-O') bonus += 38;
        if (CENTER_SQUARES.has(move.to)) bonus += 24;
        else if (EXTENDED_CENTER.has(move.to) && (move.piece === 'n' || move.piece === 'b')) bonus += 16;

        if (move.piece === 'r') {
          const rank = Number(move.to[1]);
          if ((move.color === 'w' && rank === 7) || (move.color === 'b' && rank === 2)) bonus += 30;
          else if (['c', 'd', 'e', 'f'].includes(move.to[0])) bonus += 14;
        }

        if (phase === 'Endgame' && move.piece === 'k' && (CENTER_SQUARES.has(move.to) || EXTENDED_CENTER.has(move.to))) {
          bonus += 35;
        }

        // Keep queens on for human fighting chances when roughly equal
        if (phase !== 'Endgame' && move.piece === 'q' && move.captured === 'q' && Math.abs(moverCp) < 110) {
          bonus -= 22;
        }

        // Tiny human unpredictability among equal top moves (0..12cp)
        bonus += Math.round(randomFn() * 12);
      } else if (fighter === 'stockfish') {
        // Stockfish prefers cold forcing lines, checks, and crisp captures
        if (move.san.includes('+')) bonus += 8;
        if (move.captured) bonus += 6;
      }
    }

    return {
      line,
      move,
      afterFen: move ? probe.fen() : fen,
      inCheckAfter: move ? probe.inCheck() : false,
      isMateAfter: move ? probe.isCheckmate() : false,
      rankScore: moverCp + bonus,
    };
  });

  scoredCandidates.sort((a, b) => b.rankScore - a.rankScore);
  const chosen = scoredCandidates[0];
  if (!chosen || !chosen.move) return null;

  const reaction = buildBattleCommentary({
    fighter,
    san: chosen.move.san,
    captured: chosen.move.captured,
    isCheck: chosen.inCheckAfter,
    isCheckmate: chosen.isMateAfter,
    isCastle: chosen.move.san === 'O-O' || chosen.move.san === 'O-O-O',
    scoreWhiteCp: chosen.line.scoreCp,
    mate: chosen.line.mate,
    magnusColor,
    phase,
    plyNumber: nextPly,
  });

  return {
    fighter,
    from: chosen.move.from,
    to: chosen.move.to,
    promotion: chosen.move.promotion as 'q' | 'r' | 'b' | 'n' | undefined,
    san: chosen.move.san,
    uci: moveToUci(chosen.move),
    scoreWhiteCp: chosen.line.scoreCp,
    mate: chosen.line.mate,
    commentary: reaction.commentary,
    mood: reaction.mood,
  };
}
