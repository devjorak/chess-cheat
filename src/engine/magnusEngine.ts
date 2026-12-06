import { Chess } from 'chess.js';
import { EngineAnalysisResult, EngineLine, HistoryMove, PieceColor } from '../types/chess';
import { analyzePosition } from './chessEngine';
import { DualTurnAnalysis } from './historyNavigation';
import { detectGamePhase, GamePhase } from './openingDetector';

export type EnginePersona = 'stockfish' | 'magnus';

export type MoveVerdict = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

export interface MagnusEmotionState {
  label: string;
  tone: 'confident' | 'hungry' | 'frustrated' | 'focused' | 'grinding' | 'defensive';
  thought: string;
}

export interface MoveMistakeReport {
  lastMoveSan: string;
  moverColor: PieceColor;
  verdict: MoveVerdict;
  cpLoss: number;
  missedBestSan: string | null;
  problems: string[];
}

export interface MagnusHumanLine extends EngineLine {
  humanReason: string;
}

export interface MagnusDualAnalysis extends DualTurnAnalysis {
  humanReasons: Record<number, string>;
  emotion: MagnusEmotionState;
  mistakeReport: MoveMistakeReport | null;
}

const CENTER_SQUARES = new Set(['d4', 'e4', 'd5', 'e5']);
const EXTENDED_CENTER = new Set(['c4', 'f4', 'c5', 'f5', 'c3', 'd3', 'e3', 'f3', 'c6', 'd6', 'e6', 'f6']);
const FLANK_PAWN_FILES = new Set(['a', 'h']);

function computeHumanAdjustment(
  fen: string,
  line: EngineLine,
  phase: GamePhase
): { bonus: number; reason: string } {
  const chess = new Chess(fen);
  const firstUci = line.pvUci[0] ?? `${line.bestFrom}${line.bestTo}`;
  const promo = firstUci.length === 5 ? firstUci[4] : undefined;
  const move = chess.move({
    from: line.bestFrom,
    to: line.bestTo,
    promotion: promo as 'q' | 'r' | 'b' | 'n' | undefined,
  });

  if (!move) return { bonus: 0, reason: 'Solid practical choice' };

  let bonus = 0;
  let reason = 'Improves piece harmony';

  if (move.san.includes('#')) {
    return { bonus: 500, reason: 'Forces immediate checkmate' };
  }

  // Magnus loves castling & king safety early
  if (move.san === 'O-O' || move.san === 'O-O-O') {
    bonus += 42;
    reason = 'Secures king safety & connects rooks';
  }

  // Central control and knight outposts
  if (CENTER_SQUARES.has(move.to)) {
    bonus += 26;
    reason = move.piece === 'p' ? 'Claims key central space' : 'Centralizes piece for pressure';
  } else if (EXTENDED_CENTER.has(move.to) && (move.piece === 'n' || move.piece === 'b')) {
    bonus += 18;
    reason = 'Develops harmoniously toward the center';
  }

  // Rook activation onto central/open files or 7th rank
  if (move.piece === 'r') {
    const targetRank = Number(move.to[1]);
    if ((move.color === 'w' && targetRank === 7) || (move.color === 'b' && targetRank === 2)) {
      bonus += 32;
      reason = 'Invades the 7th rank to squeeze';
    } else if (['c', 'd', 'e', 'f'].includes(move.to[0])) {
      bonus += 16;
      reason = 'Activates rook on a key file';
    }
  }

  // Endgame intuition: activate the king and push passed pawns
  if (phase === 'Endgame') {
    if (move.piece === 'k' && (CENTER_SQUARES.has(move.to) || EXTENDED_CENTER.has(move.to))) {
      bonus += 36;
      reason = 'Activates the king for endgame grind';
    } else if (move.piece === 'p') {
      bonus += 18;
      reason = 'Advances pawn to create endgame pressure';
    }
  } else {
    // In opening/middlegame, avoid sterile queen trades when roughly equal
    if (move.piece === 'q' && move.captured === 'q' && Math.abs(line.scoreCp) < 120) {
      bonus -= 18;
      reason = 'Simplifies into a technical structure';
    }
    // Slight penalty for unprovoked edge pawn pushes in opening
    if (phase === 'Opening' && move.piece === 'p' && FLANK_PAWN_FILES.has(move.from[0]) && !move.captured) {
      bonus -= 16;
    }
  }

  // Tactical checks & captures
  if (move.san.includes('+')) {
    bonus += 12;
    reason = 'Keeps the initiative with check';
  } else if (move.captured && bonus < 20) {
    reason = 'Wins material cleanly without giving counterplay';
  }

  return { bonus, reason };
}

function rerankForMagnus(analysis: EngineAnalysisResult, phase: GamePhase): {
  result: EngineAnalysisResult;
  reasons: Record<number, string>;
} {
  if (analysis.status !== 'ready' || analysis.lines.length === 0) {
    return { result: analysis, reasons: {} };
  }

  const turnSign = analysis.turn === 'w' ? 1 : -1;
  const bestMoverCp = turnSign * analysis.lines[0].scoreCp;
  const hasForcedMate = analysis.lines[0].mate !== null;

  const scored = analysis.lines.map((line) => {
    const moverCp = turnSign * line.scoreCp;
    const { bonus, reason } = computeHumanAdjustment(analysis.fen, line, phase);

    // Never override forced mates or allow a tactical drop > 75cp just for style
    const tacticalGap = bestMoverCp - moverCp;
    const appliedBonus = hasForcedMate || tacticalGap > 75 ? 0 : bonus;

    return {
      line,
      reason,
      humanScore: moverCp + appliedBonus,
    };
  });

  scored.sort((a, b) => b.humanScore - a.humanScore);

  const topThree = scored.slice(0, 3);
  const reasons: Record<number, string> = {};
  const lines: EngineLine[] = topThree.map((item, idx) => {
    const multipv = idx + 1;
    reasons[multipv] = item.reason;
    return {
      ...item.line,
      multipv,
    };
  });

  return {
    result: {
      ...analysis,
      lines,
      engineName: 'Magnus Carlsen (Human GM Style)',
    },
    reasons,
  };
}

const PIECE_WORTH: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

const PIECE_NAMES: Record<string, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

/**
 * Inspects objective problems on the current board (hanging pieces, king safety, checks).
 */
export function scanBoardProblems(fen: string, targetSide: PieceColor): string[] {
  const problems: string[] = [];
  try {
    const chess = new Chess(fen);
    const enemy: PieceColor = targetSide === 'w' ? 'b' : 'w';

    if (chess.inCheck() && chess.turn() === targetSide) {
      problems.push('Your king is currently in check and needs immediate shelter.');
    }

    const board = chess.board();
    const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    let kingSq: string | null = null;

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = board[r][c];
        if (!piece || piece.color !== targetSide) continue;
        const sq = `${files[c]}${8 - r}`;
        if (piece.type === 'k') {
          kingSq = sq;
          continue;
        }
        if (piece.type === 'p') continue;

        const attacked = chess.isAttacked(sq as never, enemy);
        const defended = chess.isAttacked(sq as never, targetSide);
        if (attacked && !defended && PIECE_WORTH[piece.type] >= 3) {
          problems.push(`Loose ${PIECE_NAMES[piece.type]} on ${sq} is attacked and undefended.`);
        }
      }
    }

    const fullMove = Number(fen.split(' ')[5] ?? '1') || 1;
    if (
      fullMove >= 8 &&
      ((targetSide === 'w' && kingSq === 'e1') || (targetSide === 'b' && kingSq === 'e8'))
    ) {
      problems.push('King is still stuck in the center — look to castle soon.');
    }
  } catch {
    // Ignore invalid FEN
  }

  return problems.slice(0, 3);
}

/**
 * Compares the position before and after the last move to determine if it was
 * an inaccuracy, mistake, or blunder and what move was better.
 * When cachedPrevBest is provided, runs in O(1) without extra search.
 */
export function evaluateLastMoveMistake(
  prevFen: string | null,
  currentFen: string,
  lastMove: HistoryMove | null,
  playerSide: PieceColor,
  cached?: {
    prevBestSan?: string | null;
    prevScoreWhiteCp?: number | null;
    currentScoreWhiteCp?: number | null;
  }
): MoveMistakeReport | null {
  if (!prevFen || !lastMove) return null;

  try {
    const moverSign = lastMove.color === 'w' ? 1 : -1;

    let bestBeforeSan = cached?.prevBestSan ?? null;
    let scoreBeforeWhiteCp = cached?.prevScoreWhiteCp ?? null;
    let scoreAfterWhiteCp = cached?.currentScoreWhiteCp ?? null;

    if (scoreBeforeWhiteCp === null) {
      const before = analyzePosition(prevFen, { depth: 2, multiPv: 1, maxNodes: 4500 });
      bestBeforeSan = before.lines[0]?.bestSan ?? null;
      scoreBeforeWhiteCp = before.lines[0]?.scoreCp ?? 0;
    }
    if (scoreAfterWhiteCp === null) {
      const after = analyzePosition(currentFen, { depth: 2, multiPv: 1, maxNodes: 4500 });
      scoreAfterWhiteCp = after.lines[0]?.scoreCp ?? 0;
    }

    const scoreBeforeMover = moverSign * scoreBeforeWhiteCp;
    const scoreAfterMover = moverSign * scoreAfterWhiteCp;

    const playedBest = bestBeforeSan === lastMove.san;
    const cpLoss = playedBest ? 0 : Math.max(0, Math.round(scoreBeforeMover - scoreAfterMover));

    let verdict: MoveVerdict = 'good';
    if (playedBest || cpLoss < 30) {
      verdict = 'best';
    } else if (cpLoss < 85) {
      verdict = 'good';
    } else if (cpLoss < 165) {
      verdict = 'inaccuracy';
    } else if (cpLoss < 300) {
      verdict = 'mistake';
    } else {
      verdict = 'blunder';
    }

    const problems = scanBoardProblems(currentFen, playerSide);
    if ((verdict === 'mistake' || verdict === 'blunder') && bestBeforeSan && !playedBest) {
      problems.unshift(
        `${lastMove.san} dropped ~${(cpLoss / 100).toFixed(1)} pawns — ${bestBeforeSan} kept things much cleaner.`
      );
    } else if (verdict === 'inaccuracy' && bestBeforeSan && !playedBest) {
      problems.unshift(
        `${lastMove.san} was slightly loose; ${bestBeforeSan} posed tougher practical problems.`
      );
    }

    return {
      lastMoveSan: lastMove.san,
      moverColor: lastMove.color,
      verdict,
      cpLoss,
      missedBestSan: !playedBest && bestBeforeSan ? bestBeforeSan : null,
      problems: problems.slice(0, 3),
    };
  } catch {
    return null;
  }
}

export function computeMagnusEmotion(params: {
  fen: string;
  evalWhiteCp: number;
  mate: number | null;
  playerSide: PieceColor;
  phase: GamePhase;
  mistakeReport: MoveMistakeReport | null;
  topMoveSan?: string;
}): MagnusEmotionState {
  const { fen, evalWhiteCp, mate, playerSide, phase, mistakeReport, topMoveSan } = params;
  const playerSign = playerSide === 'w' ? 1 : -1;
  const playerCp = playerSign * evalWhiteCp;
  const chess = new Chess(fen);
  const inCheck = chess.inCheck();

  if (mate !== null) {
    const playerMates = (playerSide === 'w' && mate > 0) || (playerSide === 'b' && mate < 0);
    if (playerMates) {
      return {
        label: 'Clinical & Locked In',
        tone: 'hungry',
        thought: `It's over — ${topMoveSan ?? 'this forcing move'} wraps up the mating net cleanly.`,
      };
    }
    return {
      label: 'Alarmed & Fighting',
      tone: 'defensive',
      thought: 'Danger everywhere. Stay calm, block the mating threats, and make them find every move.',
    };
  }

  // React strongly with human emotion to the last move!
  if (mistakeReport) {
    const userMoved = mistakeReport.moverColor === playerSide;
    if (userMoved && (mistakeReport.verdict === 'blunder' || mistakeReport.verdict === 'mistake')) {
      return {
        label: mistakeReport.verdict === 'blunder' ? 'Visibly Frustrated' : 'Annoyed at that Slip',
        tone: 'frustrated',
        thought: mistakeReport.missedBestSan
          ? `Ugh — ${mistakeReport.lastMoveSan} made life way harder than needed. ${mistakeReport.missedBestSan} was much cleaner.`
          : `That ${mistakeReport.lastMoveSan} gave away unnecessary control. Tighten up and stabilize right away.`,
      };
    }

    if (!userMoved && (mistakeReport.verdict === 'blunder' || mistakeReport.verdict === 'mistake')) {
      return {
        label: 'Sensing Blood',
        tone: 'hungry',
        thought: `Oh, ${mistakeReport.lastMoveSan} is a real slip by your opponent. Punish it right now${topMoveSan ? ` with ${topMoveSan}` : ''}.`,
      };
    }
  }

  if (inCheck) {
    return {
      label: 'Sharp & Alert',
      tone: 'focused',
      thought: 'King is under fire — solve the check cleanly without creating new weaknesses.',
    };
  }

  if (phase === 'Endgame' && playerCp >= -60 && playerCp <= 220) {
    return {
      label: 'In the Zone (Grinding)',
      tone: 'grinding',
      thought: 'Pure endgame territory. No rush — improve your pieces and squeeze until they crack.',
    };
  }

  if (playerCp >= 180) {
    return {
      label: 'Calm & Confident',
      tone: 'confident',
      thought: 'You have a clear advantage. Stay practical, deny counterplay, and convert smoothly.',
    };
  }

  if (playerCp <= -180) {
    return {
      label: 'Gritty & Resilient',
      tone: 'defensive',
      thought: "You're under pressure, so don't panic — create practical complications and make them work for it.",
    };
  }

  return {
    label: 'Patient & Calculating',
    tone: 'focused',
    thought: topMoveSan
      ? `No fireworks needed yet. ${topMoveSan} keeps the position rich and asks your opponent tough questions.`
      : 'Keep the tension high and improve your least active piece.',
  };
}

function computeReplyForTopMove(
  fen: string,
  topLine: EngineLine | undefined,
  status: EngineAnalysisResult['status'],
  depth: number,
  maxNodes: number
): { afterBestMoveFen: string | null; rawReply: EngineAnalysisResult | null } {
  if (!topLine || status !== 'ready') {
    return { afterBestMoveFen: null, rawReply: null };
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
    if (!played) return { afterBestMoveFen: null, rawReply: null };
    const afterBestMoveFen = nextChess.fen();
    const rawReply = analyzePosition(afterBestMoveFen, {
      depth: Math.max(1, depth - 1),
      multiPv: 2,
      maxNodes,
    });
    return { afterBestMoveFen, rawReply };
  } catch {
    return { afterBestMoveFen: null, rawReply: null };
  }
}

/**
 * Computes BOTH Stockfish and Magnus Carlsen recommendations in a single fast pass
 * (<100ms) by sharing the candidate move search and reusing cached evaluations.
 */
export function analyzeBothEnginesFast(params: {
  fen: string;
  prevFen: string | null;
  lastMove: HistoryMove | null;
  playerSide: PieceColor;
  prevBestSan?: string | null;
  prevScoreWhiteCp?: number | null;
}): { stockfish: DualTurnAnalysis; magnus: MagnusDualAnalysis } {
  const { fen, prevFen, lastMove, playerSide, prevBestSan, prevScoreWhiteCp } = params;
  const phase = detectGamePhase(fen);

  // Single bounded search shared across both Stockfish and Magnus Carlsen
  const sharedRaw = analyzePosition(fen, { depth: 2, multiPv: 5, maxNodes: 8500 });

  const sfCurrent: EngineAnalysisResult = {
    ...sharedRaw,
    lines: sharedRaw.lines.slice(0, 3).map((l, idx) => ({ ...l, multipv: idx + 1 })),
  };
  const { result: mgCurrent, reasons: humanReasons } = rerankForMagnus(sharedRaw, phase);

  const sfTop = sfCurrent.lines[0];
  const mgTop = mgCurrent.lines[0];

  const sfReplyData = computeReplyForTopMove(fen, sfTop, sfCurrent.status, 2, 4200);
  const sameTopMove = sfTop && mgTop && sfTop.bestSan === mgTop.bestSan;

  const mgReplyData = sameTopMove
    ? sfReplyData
    : computeReplyForTopMove(fen, mgTop, mgCurrent.status, 2, 4200);

  const mgOpponentReply = mgReplyData.rawReply
    ? rerankForMagnus(mgReplyData.rawReply, detectGamePhase(mgReplyData.afterBestMoveFen ?? fen))
        .result
    : null;

  const mistakeReport = evaluateLastMoveMistake(prevFen, fen, lastMove, playerSide, {
    prevBestSan: prevBestSan ?? null,
    prevScoreWhiteCp: prevScoreWhiteCp ?? null,
    currentScoreWhiteCp: sfTop?.scoreCp ?? 0,
  });

  const emotion = computeMagnusEmotion({
    fen,
    evalWhiteCp: mgTop?.scoreCp ?? 0,
    mate: mgTop?.mate ?? null,
    playerSide,
    phase,
    mistakeReport,
    topMoveSan: mgTop?.bestSan,
  });

  return {
    stockfish: {
      current: sfCurrent,
      afterBestMoveFen: sfReplyData.afterBestMoveFen,
      opponentReply: sfReplyData.rawReply,
    },
    magnus: {
      current: mgCurrent,
      afterBestMoveFen: mgReplyData.afterBestMoveFen,
      opponentReply: mgOpponentReply,
      humanReasons,
      emotion,
      mistakeReport,
    },
  };
}

/**
 * Full Magnus Carlsen human-style dual-turn analysis helper (used by unit tests and direct callers).
 */
export function analyzeMagnusDualTurn(params: {
  fen: string;
  prevFen: string | null;
  lastMove: HistoryMove | null;
  playerSide: PieceColor;
  depth?: number;
}): MagnusDualAnalysis {
  return analyzeBothEnginesFast({
    fen: params.fen,
    prevFen: params.prevFen,
    lastMove: params.lastMove,
    playerSide: params.playerSide,
  }).magnus;
}
