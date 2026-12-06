import { Chess, Square } from 'chess.js';
import { EngineLine, PieceColor, TacticalPattern } from '../types/chess';
import { detectTacticalPatterns } from './tactics';
import { detectGamePhase, GamePhase } from './openingDetector';
import { MoveMistakeReport } from './magnusEngine';

export interface MagnusCoachingBrief {
  mood: string;
  spokenFeedback: string;
  problems: string[];
  practicalTip: string;
  moveWhy: string;
}

const PIECE_VALUES: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const PIECE_LABELS: Record<string, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const CENTER_SQUARES = new Set(['d4', 'e4', 'd5', 'e5']);
const EXTENDED_CENTER = new Set(['c3', 'd3', 'e3', 'f3', 'c4', 'f4', 'c5', 'f5', 'c6', 'd6', 'e6', 'f6']);

interface BoardAudit {
  phase: GamePhase;
  materialDiffForPlayer: number; // positive = player ahead in pawns
  playerKingSq: string | null;
  enemyKingSq: string | null;
  playerUncastledLate: boolean;
  undevelopedPlayerMinors: string[];
  playerHangingPieces: Array<{ piece: string; square: string }>;
  enemyHangingPieces: Array<{ piece: string; square: string }>;
  playerPassedPawns: string[];
  tactics: TacticalPattern[];
  inCheck: boolean;
  turn: PieceColor;
  fullMove: number;
}

function sqFromRC(r: number, c: number): string {
  return `${FILES[c]}${8 - r}`;
}

export function auditBoardForCoaching(
  fen: string,
  playerSide: PieceColor,
  topLines: EngineLine[] = []
): BoardAudit {
  const phase = detectGamePhase(fen);
  const tactics = detectTacticalPatterns(fen, topLines);
  const empty: BoardAudit = {
    phase,
    materialDiffForPlayer: 0,
    playerKingSq: null,
    enemyKingSq: null,
    playerUncastledLate: false,
    undevelopedPlayerMinors: [],
    playerHangingPieces: [],
    enemyHangingPieces: [],
    playerPassedPawns: [],
    tactics,
    inCheck: false,
    turn: 'w',
    fullMove: 1,
  };

  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return empty;
  }

  const enemySide: PieceColor = playerSide === 'w' ? 'b' : 'w';
  const board = chess.board();
  const fullMove = Number(fen.split(' ')[5] ?? '1') || 1;

  let playerMat = 0;
  let enemyMat = 0;
  let playerKingSq: string | null = null;
  let enemyKingSq: string | null = null;
  const undevelopedPlayerMinors: string[] = [];
  const playerHangingPieces: Array<{ piece: string; square: string }> = [];
  const enemyHangingPieces: Array<{ piece: string; square: string }> = [];
  const pawnColsByColor: Record<PieceColor, Array<{ r: number; c: number; sq: string }>> = {
    w: [],
    b: [],
  };

  const backRank = playerSide === 'w' ? 7 : 0;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p) continue;
      const sq = sqFromRC(r, c);
      const val = PIECE_VALUES[p.type] ?? 0;
      if (p.color === playerSide) playerMat += val;
      else enemyMat += val;

      if (p.type === 'k') {
        if (p.color === playerSide) playerKingSq = sq;
        else enemyKingSq = sq;
      }

      if (p.type === 'p') {
        pawnColsByColor[p.color].push({ r, c, sq });
      }

      if (p.color === playerSide && (p.type === 'n' || p.type === 'b') && r === backRank) {
        undevelopedPlayerMinors.push(`${PIECE_LABELS[p.type]} on ${sq}`);
      }

      if (p.type !== 'k' && p.type !== 'p') {
        const opp: PieceColor = p.color === 'w' ? 'b' : 'w';
        const attacked = chess.isAttacked(sq as Square, opp);
        const defended = chess.isAttacked(sq as Square, p.color);
        if (attacked && !defended) {
          if (p.color === playerSide) {
            playerHangingPieces.push({ piece: PIECE_LABELS[p.type], square: sq });
          } else {
            enemyHangingPieces.push({ piece: PIECE_LABELS[p.type], square: sq });
          }
        }
      }
    }
  }

  // Detect passed pawns for the player (especially useful in middlegame/endgame coaching)
  const playerPassedPawns: string[] = [];
  for (const pawn of pawnColsByColor[playerSide]) {
    const blockedByEnemyPawn = pawnColsByColor[enemySide].some((ep) => {
      const colNear = Math.abs(ep.c - pawn.c) <= 1;
      const ahead = playerSide === 'w' ? ep.r < pawn.r : ep.r > pawn.r;
      return colNear && ahead;
    });
    if (!blockedByEnemyPawn) {
      playerPassedPawns.push(pawn.sq);
    }
  }

  const playerUncastledLate =
    phase !== 'Endgame' &&
    fullMove >= 7 &&
    ((playerSide === 'w' && playerKingSq === 'e1') ||
      (playerSide === 'b' && playerKingSq === 'e8'));

  return {
    phase,
    materialDiffForPlayer: playerMat - enemyMat,
    playerKingSq,
    enemyKingSq,
    playerUncastledLate,
    undevelopedPlayerMinors,
    playerHangingPieces,
    enemyHangingPieces,
    playerPassedPawns,
    tactics,
    inCheck: chess.inCheck(),
    turn: chess.turn(),
    fullMove,
  };
}

/**
 * Simulates the recommended move on the real chess board and explains WHY it is strong
 * in concrete grandmaster terms (saves hanging piece, wins material, attacks target,
 * castles to safety, seizes open file, develops minor piece, pushes passed pawn, etc.).
 */
export function explainMoveConcretely(
  fen: string,
  topLine: EngineLine | null | undefined,
  opponentReplySan?: string | null
): string {
  if (!topLine) {
    return 'Keep your pieces coordinated and improve your least active piece.';
  }

  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return `Play ${topLine.bestSan} to keep the initiative.`;
  }

  const moverColor = chess.turn();
  const enemyColor: PieceColor = moverColor === 'w' ? 'b' : 'w';
  const moverFrom = topLine.bestFrom as Square;
  const wasFromHanging =
    chess.isAttacked(moverFrom, enemyColor) && !chess.isAttacked(moverFrom, moverColor);

  const firstUci = topLine.pvUci[0] ?? `${topLine.bestFrom}${topLine.bestTo}`;
  const promo = firstUci.length === 5 ? firstUci[4] : undefined;

  let played;
  try {
    played = chess.move({
      from: topLine.bestFrom,
      to: topLine.bestTo,
      promotion: promo as 'q' | 'r' | 'b' | 'n' | undefined,
    });
  } catch {
    return `Play ${topLine.bestSan} to maintain control.`;
  }

  if (!played) {
    return `Play ${topLine.bestSan} to stay active.`;
  }

  const reasons: string[] = [];
  const pieceName = PIECE_LABELS[played.piece] ?? 'piece';

  if (played.san.includes('#')) {
    return `${played.san} delivers forced checkmate right now — finish the game cleanly.`;
  }

  if (topLine.mate !== null && Math.abs(topLine.mate) <= 5) {
    return `${played.san} starts a forced checkmate sequence in ${Math.abs(topLine.mate)} moves.`;
  }

  if (played.san === 'O-O' || played.san === 'O-O-O') {
    reasons.push(
      `tucks your king safely on ${played.to} and brings your rook into play`
    );
  } else {
    if (played.captured) {
      const capName = PIECE_LABELS[played.captured] ?? 'piece';
      reasons.push(`wins their ${capName} on ${played.to}`);
    }
    if (played.san.includes('+')) {
      reasons.push('keeps the initiative with check');
    }
    if (wasFromHanging && !played.captured) {
      reasons.push(`rescues your attacked ${pieceName} from ${played.from}`);
    }

    // Inspect what high-value enemy pieces are now directly attacked from the destination square
    const board = chess.board();
    const attackedTargets: string[] = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const target = board[r][c];
        if (!target || target.color !== enemyColor || target.type === 'k') continue;
        const sq = sqFromRC(r, c);
        if (
          chess.isAttacked(sq as Square, moverColor) &&
          !chess.isAttacked(sq as Square, enemyColor) &&
          PIECE_VALUES[target.type] >= 1
        ) {
          attackedTargets.push(`${PIECE_LABELS[target.type]} on ${sq}`);
        }
      }
    }

    if (attackedTargets.length > 0 && !played.captured) {
      reasons.push(`pressures their undefended ${attackedTargets[0]}`);
    }

    if (reasons.length === 0) {
      if (CENTER_SQUARES.has(played.to)) {
        reasons.push(
          played.piece === 'p'
            ? `claims central space on ${played.to} and restricts their pieces`
            : `centralizes your ${pieceName} on ${played.to} where it controls key squares`
        );
      } else if (EXTENDED_CENTER.has(played.to) && (played.piece === 'n' || played.piece === 'b')) {
        const backRank = moverColor === 'w' ? '1' : '8';
        if (played.from[1] === backRank) {
          reasons.push(`develops your ${pieceName} off the back rank toward the center`);
        } else {
          reasons.push(`repositions your ${pieceName} to an active square on ${played.to}`);
        }
      } else if (played.piece === 'r') {
        const rank = Number(played.to[1]);
        if ((moverColor === 'w' && rank === 7) || (moverColor === 'b' && rank === 2)) {
          reasons.push(`invades the 7th rank on ${played.to} to tie down their pawns`);
        } else {
          reasons.push(`activates your rook along the ${played.to[0]}-file`);
        }
      } else if (played.piece === 'k') {
        reasons.push(`steps your king to a safer, more active square on ${played.to}`);
      } else {
        reasons.push(`improves your ${pieceName} onto ${played.to} without weakening your structure`);
      }
    }
  }

  const joinedReason = reasons.slice(0, 2).join(' and ');
  const replyNote = opponentReplySan
    ? ` Expect ${opponentReplySan} in reply.`
    : '';
  return `${played.san} ${joinedReason}.${replyNote}`;
}

/**
 * Generates a concrete, meaningful Magnus Carlsen coaching line for the live board
 * (replaces generic filler so every move teaches the player what actually matters right now).
 */
export function buildLiveMagnusCoachingLine(params: {
  fen: string;
  playerSide: PieceColor;
  evalWhiteCp: number;
  mate: number | null;
  topLine: EngineLine | null | undefined;
  opponentReplySan?: string | null;
  mistakeReport: MoveMistakeReport | null;
  openingName?: string;
}): string {
  const {
    fen,
    playerSide,
    evalWhiteCp,
    mate,
    topLine,
    opponentReplySan,
    mistakeReport,
    openingName,
  } = params;

  const audit = auditBoardForCoaching(fen, playerSide, topLine ? [topLine] : []);
  const playerSign = playerSide === 'w' ? 1 : -1;
  const playerCp = playerSign * evalWhiteCp;
  const moveWhy = explainMoveConcretely(fen, topLine, opponentReplySan);

  // 1. Forced mate alert
  if (mate !== null && mate !== 0) {
    const playerMates = (playerSide === 'w' && mate > 0) || (playerSide === 'b' && mate < 0);
    if (playerMates) {
      return `Forced checkmate in ${Math.abs(mate)}! ${moveWhy}`;
    }
    return `Red alert — your king faces checkmate in ${Math.abs(mate)}. ${moveWhy}`;
  }

  // 2. Direct coaching on the move that was JUST played
  if (mistakeReport) {
    const userMoved = mistakeReport.moverColor === playerSide;
    if (userMoved && (mistakeReport.verdict === 'blunder' || mistakeReport.verdict === 'mistake')) {
      const lossPawns = (mistakeReport.cpLoss / 100).toFixed(1);
      const fix = mistakeReport.missedBestSan
        ? `${mistakeReport.missedBestSan} would have kept things much safer.`
        : 'Double-check loose pieces before committing.';
      const danger =
        audit.playerHangingPieces.length > 0
          ? ` Your ${audit.playerHangingPieces[0].piece} on ${audit.playerHangingPieces[0].square} is now hanging.`
          : '';
      return `Careful — ${mistakeReport.lastMoveSan} dropped about ${lossPawns} pawns. ${fix}${danger} Now ${moveWhy}`;
    }

    if (!userMoved && (mistakeReport.verdict === 'blunder' || mistakeReport.verdict === 'mistake')) {
      const punishTarget =
        audit.enemyHangingPieces.length > 0
          ? ` They left their ${audit.enemyHangingPieces[0].piece} on ${audit.enemyHangingPieces[0].square} undefended.`
          : '';
      return `Your opponent slipped with ${mistakeReport.lastMoveSan}!${punishTarget} Punish it right away: ${moveWhy}`;
    }
  }

  // 3. Immediate check or hanging piece urgency
  if (audit.inCheck && audit.turn === playerSide) {
    return `Your king is in check — get out cleanly without loosening your pieces. ${moveWhy}`;
  }

  if (audit.playerHangingPieces.length > 0 && audit.turn === playerSide) {
    const h = audit.playerHangingPieces[0];
    return `Watch out — your ${h.piece} on ${h.square} is undefended and under attack. ${moveWhy}`;
  }

  const playerTactic = audit.tactics.find(
    (t) => t.side === playerSide && (t.type === 'fork' || t.type === 'pin' || t.type === 'skewer')
  );
  if (playerTactic && audit.turn === playerSide) {
    return `Tactic alert — ${playerTactic.title}: ${playerTactic.summary} ${moveWhy}`;
  }

  if (audit.enemyHangingPieces.length > 0 && audit.turn === playerSide) {
    const eh = audit.enemyHangingPieces[0];
    return `Spot the target: their ${eh.piece} on ${eh.square} has no defender. ${moveWhy}`;
  }

  // 4. Phase & positional coaching
  if (audit.playerUncastledLate && audit.turn === playerSide) {
    return `Your king is still in the center on ${audit.playerKingSq} — prioritize king safety before launching flank attacks. ${moveWhy}`;
  }

  if (audit.phase === 'Endgame') {
    const passedNote =
      audit.playerPassedPawns.length > 0
        ? ` Push your passed pawn on ${audit.playerPassedPawns[0]} and keep your king active.`
        : ' Activate your king and squeeze their weakest pawn.';
    return `Endgame technique decides this.${passedNote} ${moveWhy}`;
  }

  if (playerCp >= 180) {
    return `You have a winning edge (${(playerCp / 100).toFixed(1)}) — kill all counterplay and convert cleanly. ${moveWhy}`;
  }

  if (playerCp <= -180) {
    return `Tough defensive spot (${(playerCp / 100).toFixed(1)}) — stay stubborn and create active counterplay. ${moveWhy}`;
  }

  if (audit.phase === 'Opening' && openingName && openingName !== 'Starting Position') {
    const devNote =
      audit.undevelopedPlayerMinors.length >= 2
        ? ` Keep developing smoothly (${audit.undevelopedPlayerMinors.length} minor pieces still on the back rank).`
        : '';
    return `In the ${openingName}, stay practical and fight for the center.${devNote} ${moveWhy}`;
  }

  return `${moveWhy}`;
}

/**
 * 100% Standalone Magnus Carlsen Coach ("What's Wrong Here?" & Q&A chat)
 * Works instantaneously offline and on GitHub Pages with zero backend server required.
 */
export function generateLocalMagnusCoaching(params: {
  fen: string;
  playerSide: PieceColor;
  openingName: string;
  evalWhiteCp: number;
  mate: number | null;
  topLines: EngineLine[];
  opponentReplySan?: string | null;
  mistakeReport: MoveMistakeReport | null;
  emotionLabel: string;
  userQuestion?: string;
}): MagnusCoachingBrief {
  const {
    fen,
    playerSide,
    openingName,
    evalWhiteCp,
    mate,
    topLines,
    opponentReplySan,
    mistakeReport,
    emotionLabel,
    userQuestion,
  } = params;

  const topLine = topLines[0];
  const audit = auditBoardForCoaching(fen, playerSide, topLines);
  const moveWhy = explainMoveConcretely(fen, topLine, opponentReplySan);
  const problems: string[] = [];

  if (mistakeReport?.problems.length) {
    for (const p of mistakeReport.problems) {
      if (!problems.includes(p)) problems.push(p);
    }
  }

  if (audit.inCheck && audit.turn === playerSide) {
    problems.push(`King on ${audit.playerKingSq ?? 'the board'} is in check and must answer immediately.`);
  }

  for (const h of audit.playerHangingPieces.slice(0, 2)) {
    const msg = `Your ${h.piece} on ${h.square} is attacked and undefended.`;
    if (!problems.includes(msg)) problems.push(msg);
  }

  for (const tac of audit.tactics) {
    if (tac.side !== playerSide && (tac.type === 'fork' || tac.type === 'pin' || tac.type === 'skewer')) {
      const msg = `Opponent threat — ${tac.title}: ${tac.summary}`;
      if (!problems.includes(msg)) problems.push(msg);
    }
  }

  if (audit.playerUncastledLate) {
    problems.push(`King is still uncastled on ${audit.playerKingSq} on move ${audit.fullMove} — castle soon.`);
  }

  if (audit.phase === 'Opening' && audit.undevelopedPlayerMinors.length >= 3 && audit.fullMove >= 5) {
    problems.push(
      `Slow development: ${audit.undevelopedPlayerMinors.slice(0, 2).join(' and ')} are still sitting on the back rank.`
    );
  }

  if (problems.length === 0) {
    if (audit.enemyHangingPieces.length > 0) {
      const eh = audit.enemyHangingPieces[0];
      problems.push(`No urgent weaknesses on your side — target their loose ${eh.piece} on ${eh.square}.`);
    } else if (audit.materialDiffForPlayer < 0) {
      problems.push(
        `You are down ${Math.abs(audit.materialDiffForPlayer)} point${Math.abs(audit.materialDiffForPlayer) === 1 ? '' : 's'} of material — avoid passive trades and seek counterplay.`
      );
    } else {
      problems.push('Structure is solid with no hanging pieces — focus on improving your least active piece.');
    }
  }

  const q = (userQuestion ?? '').trim().toLowerCase();
  let spokenFeedback = '';
  let practicalTip = '';

  if (q) {
    if (/(king|castle|safe|mate|check)/i.test(q)) {
      const kingStatus = audit.inCheck
        ? `Your king on ${audit.playerKingSq} is in check right now — solve that first.`
        : audit.playerUncastledLate
          ? `Your king is still stuck on ${audit.playerKingSq}, which invites central tactics — look to castle as soon as possible.`
          : `Your king on ${audit.playerKingSq ?? 'its square'} looks relatively safe right now, just keep your pawn shield intact.`;
      spokenFeedback = `${kingStatus} ${moveWhy}`;
      practicalTip = 'Always check opponent checks and back-rank threats before pushing flank pawns.';
    } else if (/(wrong|bad|mistake|blunder|miss|lost|drop)/i.test(q)) {
      if (mistakeReport && (mistakeReport.verdict === 'blunder' || mistakeReport.verdict === 'mistake' || mistakeReport.verdict === 'inaccuracy')) {
        spokenFeedback = `${mistakeReport.lastMoveSan} was a ${mistakeReport.verdict} costing about ${(mistakeReport.cpLoss / 100).toFixed(1)} pawns.${mistakeReport.missedBestSan ? ` ${mistakeReport.missedBestSan} was much cleaner.` : ''} Right now, ${moveWhy}`;
      } else if (audit.playerHangingPieces.length > 0) {
        spokenFeedback = `The main problem right now is your undefended ${audit.playerHangingPieces[0].piece} on ${audit.playerHangingPieces[0].square}. ${moveWhy}`;
      } else {
        spokenFeedback = `Nothing catastrophic happened yet, just stay disciplined. ${moveWhy}`;
      }
      practicalTip = 'Before letting go of a piece, scan every check, capture, and undefended square.';
    } else if (/(plan|strategy|next|idea|what should|do now)/i.test(q)) {
      const matNote =
        audit.materialDiffForPlayer >= 2
          ? `You are up +${audit.materialDiffForPlayer} in material, so simplify cleanly and deny counterplay.`
          : audit.materialDiffForPlayer <= -2
            ? `You are down ${Math.abs(audit.materialDiffForPlayer)} points, so keep pieces on the board and create complications.`
            : `Material is balanced, so fight for central control and active piece squares.`;
      spokenFeedback = `${matNote} ${moveWhy}`;
      practicalTip =
        audit.undevelopedPlayerMinors.length > 0
          ? `Prioritize activating your ${audit.undevelopedPlayerMinors[0]}.`
          : `Follow up ${topLine?.bestSan ?? 'your move'} by coordinating your rooks on open files.`;
    } else if (/(tactic|fork|pin|skewer|threat|attack|hang)/i.test(q)) {
      if (audit.tactics.length > 0) {
        const topTac = audit.tactics[0];
        spokenFeedback = `Look right at ${topTac.title}: ${topTac.summary} ${moveWhy}`;
      } else if (audit.enemyHangingPieces.length > 0) {
        const eh = audit.enemyHangingPieces[0];
        spokenFeedback = `Their ${eh.piece} on ${eh.square} is completely undefended — target it right away. ${moveWhy}`;
      } else {
        spokenFeedback = `No immediate knockout tactic is hanging yet, so build pressure first. ${moveWhy}`;
      }
      practicalTip = 'Tactics flow from active pieces — put pressure on undefended targets.';
    } else if (/(opening|defense|system|variation|theory)/i.test(q)) {
      spokenFeedback = `You are playing the ${openingName} (${audit.phase}). Focus on center control and rapid development rather than memorizing sidelines. ${moveWhy}`;
      practicalTip = `In the ${openingName}, connect your rooks and secure your king before launching wing attacks.`;
    } else if (/(trade|exchange|queen|endgame)/i.test(q)) {
      const tradeAdvice =
        audit.materialDiffForPlayer > 0
          ? `Since you are ahead in material (+${audit.materialDiffForPlayer}), trading pieces moves you closer to an easy winning endgame.`
          : audit.materialDiffForPlayer < 0
            ? `Since you are behind in material, avoid trading queens or simplifying into a lost endgame.`
            : `Material is level — only trade if it ruins their pawn structure or activates your remaining pieces.`;
      spokenFeedback = `${tradeAdvice} ${moveWhy}`;
      practicalTip = 'Never trade your active piece for their passive one without a concrete gain.';
    } else {
      spokenFeedback = buildLiveMagnusCoachingLine({
        fen,
        playerSide,
        evalWhiteCp,
        mate,
        topLine,
        opponentReplySan,
        mistakeReport,
        openingName,
      });
      practicalTip = topLine
        ? `Best practical move: ${topLine.bestSan}${opponentReplySan ? ` (be ready for ${opponentReplySan})` : ''}.`
        : 'Improve your least active piece and keep your king sheltered.';
    }
  } else {
    spokenFeedback = buildLiveMagnusCoachingLine({
      fen,
      playerSide,
      evalWhiteCp,
      mate,
      topLine,
      opponentReplySan,
      mistakeReport,
      openingName,
    });
    practicalTip = topLine
      ? `Play ${topLine.bestSan} — ${moveWhy}`
      : 'Keep all pieces defended and look for active central squares.';
  }

  return {
    mood: emotionLabel,
    spokenFeedback,
    problems: problems.slice(0, 3),
    practicalTip,
    moveWhy,
  };
}
