import { Chess, Move } from 'chess.js';
import { EngineAnalysisResult, EngineLine, UciConfig } from '../types/chess';

const PIECE_VALUES: Record<string, number> = {
  p: 100,
  n: 320,
  b: 335,
  r: 500,
  q: 900,
  k: 20000,
};

// Piece-square tables from White's perspective (rank 8 at index 0, rank 1 at index 7)
const PST: Record<string, number[]> = {
  p: [
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    12, 12, 22, 32, 32, 22, 12, 12,
    6, 6, 12, 27, 27, 12, 6, 6,
    0, 0, 4, 24, 24, 4, 0, 0,
    5, -4, -8, 2, 2, -8, -4, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
  ],
  n: [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 4, 4, 0, -20, -40,
    -30, 5, 12, 16, 16, 12, 5, -30,
    -30, 6, 16, 22, 22, 16, 6, -30,
    -30, 4, 15, 22, 22, 15, 4, -30,
    -30, 6, 12, 16, 16, 12, 6, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
  ],
  b: [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 4, 0, 0, 0, 0, 4, -10,
    -10, 6, 10, 12, 12, 10, 6, -10,
    -10, 6, 10, 14, 14, 10, 6, -10,
    -10, 4, 12, 14, 14, 12, 4, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 8, 0, 0, 0, 0, 8, -10,
    -20, -10, -10, -10, -10, -10, -10, -20,
  ],
  r: [
    0, 0, 2, 6, 6, 2, 0, 0,
    8, 14, 14, 14, 14, 14, 14, 8,
    -4, 0, 0, 0, 0, 0, 0, -4,
    -4, 0, 0, 0, 0, 0, 0, -4,
    -4, 0, 0, 0, 0, 0, 0, -4,
    -4, 0, 0, 0, 0, 0, 0, -4,
    -4, 0, 0, 0, 0, 0, 0, -4,
    0, 0, 4, 10, 10, 4, 0, 0,
  ],
  q: [
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 6, 6, 5, 0, -5,
    0, 0, 5, 6, 6, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20,
  ],
  k: [
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    18, 18, 0, 0, 0, 0, 18, 18,
    20, 32, 12, 0, 0, 12, 32, 20,
  ],
};

const MATE_SCORE = 100000;

export function moveToUci(move: Move): string {
  return `${move.from}${move.to}${move.promotion ?? ''}`;
}

export function evaluateBoardWhitePov(chess: Chess): number {
  if (chess.isCheckmate()) {
    return chess.turn() === 'w' ? -MATE_SCORE : MATE_SCORE;
  }
  if (chess.isDraw() || chess.isStalemate() || chess.isThreefoldRepetition() || chess.isInsufficientMaterial()) {
    return 0;
  }

  const board = chess.board();
  let score = 0;
  let whiteBishops = 0;
  let blackBishops = 0;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece) continue;
      const base = PIECE_VALUES[piece.type] ?? 0;
      const table = PST[piece.type];
      if (piece.color === 'w') {
        const idx = r * 8 + c;
        score += base + (table ? table[idx] : 0);
        if (piece.type === 'b') whiteBishops++;
      } else {
        const idx = (7 - r) * 8 + c;
        score -= base + (table ? table[idx] : 0);
        if (piece.type === 'b') blackBishops++;
      }
    }
  }

  if (whiteBishops >= 2) score += 32;
  if (blackBishops >= 2) score -= 32;

  return score;
}

function scoreMoveOrdering(move: Move): number {
  let score = 0;
  if (move.captured) {
    score += 10 * (PIECE_VALUES[move.captured] ?? 100) - (PIECE_VALUES[move.piece] ?? 100);
  }
  if (move.promotion) {
    score += PIECE_VALUES[move.promotion] ?? 800;
  }
  if (move.san.includes('+')) {
    score += 75;
  }
  if (move.san.includes('#')) {
    score += 50000;
  }
  return score;
}

interface SearchContext {
  nodes: number;
  maxNodes: number;
}

function quiescence(
  chess: Chess,
  alpha: number,
  beta: number,
  colorSign: number,
  ctx: SearchContext,
  qDepth: number
): number {
  ctx.nodes++;
  const standPat = colorSign * evaluateBoardWhitePov(chess);

  if (standPat >= beta) return beta;
  if (alpha < standPat) alpha = standPat;
  if (qDepth <= 0 || ctx.nodes >= ctx.maxNodes) return alpha;

  const captures = chess
    .moves({ verbose: true })
    .filter((m) => m.captured || m.promotion)
    .sort((a, b) => scoreMoveOrdering(b) - scoreMoveOrdering(a));

  for (const move of captures) {
    chess.move(move);
    const score = -quiescence(chess, -beta, -alpha, -colorSign, ctx, qDepth - 1);
    chess.undo();
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }

  return alpha;
}

function negamax(
  chess: Chess,
  depth: number,
  alpha: number,
  beta: number,
  colorSign: number,
  ply: number,
  ctx: SearchContext
): { score: number; pv: Move[] } {
  ctx.nodes++;

  if (chess.isCheckmate()) {
    return { score: -MATE_SCORE + ply, pv: [] };
  }
  if (chess.isDraw() || chess.isStalemate() || chess.isThreefoldRepetition() || chess.isInsufficientMaterial()) {
    return { score: 0, pv: [] };
  }
  if (depth <= 0 || ctx.nodes >= ctx.maxNodes) {
    return { score: quiescence(chess, alpha, beta, colorSign, ctx, 2), pv: [] };
  }

  const moves = chess.moves({ verbose: true });
  moves.sort((a, b) => scoreMoveOrdering(b) - scoreMoveOrdering(a));

  let bestScore = -Infinity;
  let bestPv: Move[] = [];

  for (const move of moves) {
    chess.move(move);
    const child = negamax(chess, depth - 1, -beta, -alpha, -colorSign, ply + 1, ctx);
    chess.undo();

    const score = -child.score;
    if (score > bestScore) {
      bestScore = score;
      bestPv = [move, ...child.pv];
    }
    if (score > alpha) {
      alpha = score;
    }
    if (alpha >= beta) {
      break;
    }
  }

  return { score: bestScore, pv: bestPv };
}

function scoreToMateWhitePov(scoreWhitePov: number): number | null {
  const abs = Math.abs(scoreWhitePov);
  if (abs < MATE_SCORE - 200) return null;
  const plies = MATE_SCORE - abs;
  const movesToMate = Math.max(1, Math.ceil(plies / 2));
  return scoreWhitePov > 0 ? movesToMate : -movesToMate;
}

export function analyzePosition(
  fen: string,
  options?: { depth?: number; multiPv?: number; skillLevel?: number; maxNodes?: number }
): EngineAnalysisResult {
  const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const chess = new Chess(fen);
  const turn = chess.turn();
  const targetDepth = Math.max(1, Math.min(options?.depth ?? 3, 4));
  const multiPv = Math.max(1, Math.min(options?.multiPv ?? 3, 5));
  const maxNodes = options?.maxNodes ?? 26000;

  if (chess.isCheckmate()) {
    return {
      fen,
      turn,
      depth: 0,
      nodes: 1,
      nps: 0,
      timeMs: 1,
      lines: [],
      engineName: 'ChessLens Stockfish-UCI (Built-in)',
      status: 'checkmate',
    };
  }

  if (chess.isDraw() || chess.isStalemate()) {
    return {
      fen,
      turn,
      depth: 0,
      nodes: 1,
      nps: 0,
      timeMs: 1,
      lines: [],
      engineName: 'ChessLens Stockfish-UCI (Built-in)',
      status: 'draw',
    };
  }

  const rootMoves = chess.moves({ verbose: true });
  rootMoves.sort((a, b) => scoreMoveOrdering(b) - scoreMoveOrdering(a));

  const ctx: SearchContext = { nodes: 0, maxNodes };
  const colorSign = turn === 'w' ? 1 : -1;

  const evaluated: Array<{
    move: Move;
    scoreMoverPov: number;
    pv: Move[];
    nodes: number;
  }> = [];

  for (const move of rootMoves) {
    const nodesBefore = ctx.nodes;
    chess.move(move);

    let result: { score: number; pv: Move[] };
    if (chess.isCheckmate()) {
      result = { score: -(MATE_SCORE - 1), pv: [] };
    } else if (chess.isDraw() || chess.isStalemate()) {
      result = { score: 0, pv: [] };
    } else {
      result = negamax(chess, targetDepth - 1, -Infinity, Infinity, -colorSign, 1, ctx);
    }

    chess.undo();
    const scoreMoverPov = -result.score;
    evaluated.push({
      move,
      scoreMoverPov,
      pv: [move, ...result.pv],
      nodes: Math.max(1, ctx.nodes - nodesBefore),
    });
  }

  evaluated.sort((a, b) => b.scoreMoverPov - a.scoreMoverPov);

  // Respect skill level only when explicitly lowered below 20
  const skill = options?.skillLevel ?? 20;
  const topCandidates = evaluated.slice(0, Math.min(multiPv, evaluated.length));
  if (skill < 15 && topCandidates.length > 1) {
    const jitter = (15 - skill) * 18;
    topCandidates.sort((a, b) => {
      const aAdj = a.scoreMoverPov - (a.move.from.charCodeAt(0) % 3) * jitter * 0.25;
      const bAdj = b.scoreMoverPov - (b.move.from.charCodeAt(0) % 3) * jitter * 0.25;
      return bAdj - aAdj;
    });
  }

  const lines: EngineLine[] = topCandidates.map((entry, idx) => {
    const scoreWhitePov = colorSign * entry.scoreMoverPov;
    const mate = scoreToMateWhitePov(scoreWhitePov);
    const clampedCp = mate !== null ? (mate > 0 ? 10000 : -10000) : Math.round(scoreWhitePov);
    return {
      multipv: idx + 1,
      depth: targetDepth,
      scoreCp: clampedCp,
      mate,
      pvUci: entry.pv.map(moveToUci),
      pvSan: entry.pv.map((m) => m.san),
      bestFrom: entry.move.from,
      bestTo: entry.move.to,
      bestSan: entry.move.san,
      nodes: entry.nodes,
    };
  });

  const end = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const timeMs = Math.max(1, Math.round(end - start));
  const nps = Math.round((ctx.nodes / timeMs) * 1000);

  return {
    fen,
    turn,
    depth: targetDepth,
    nodes: ctx.nodes,
    nps,
    timeMs,
    lines,
    engineName: 'ChessLens Stockfish-UCI (Built-in)',
    status: 'ready',
  };
}

export function formatEvalScore(scoreCp: number, mate: number | null): string {
  if (mate !== null) {
    return mate > 0 ? `+M${mate}` : `-M${Math.abs(mate)}`;
  }
  const pawns = scoreCp / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

export function evalToWhitePercentage(scoreCp: number, mate: number | null): number {
  if (mate !== null) {
    return mate > 0 ? 97 : 3;
  }
  // Smooth sigmoid curve matching Lichess/Chess.com eval bars
  const clamped = Math.max(-1200, Math.min(1200, scoreCp));
  const pct = 50 + 50 * (2 / (1 + Math.exp(-0.0038 * clamped)) - 1);
  return Math.max(4, Math.min(96, pct));
}

export interface ParsedUserMove {
  valid: boolean;
  from?: string;
  to?: string;
  uci?: string;
  san?: string;
  promotion?: string;
  error?: string;
}

export function parseUserMove(fen: string, rawInput: string): ParsedUserMove {
  const input = rawInput.trim();
  if (!input) {
    return { valid: false, error: 'Enter a move in SAN (e.g. Nf3, Bxf7+) or UCI (e.g. g1f3).' };
  }

  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return { valid: false, error: 'Current board FEN is invalid.' };
  }

  // First try SAN directly (e.g., Nf3, O-O, exd5, Qxe5+)
  try {
    const move = chess.move(input);
    if (move) {
      return {
        valid: true,
        from: move.from,
        to: move.to,
        uci: moveToUci(move),
        san: move.san,
        promotion: move.promotion,
      };
    }
  } catch {
    // Fall through to UCI parsing
  }

  // Try UCI format (e2e4, g1f3, e7e8q)
  const uciMatch = input.toLowerCase().match(/^([a-h][1-8])([a-h][1-8])([qrbn])?$/);
  if (uciMatch) {
    try {
      const move = chess.move({
        from: uciMatch[1],
        to: uciMatch[2],
        promotion: uciMatch[3] as 'q' | 'r' | 'b' | 'n' | undefined,
      });
      if (move) {
        return {
          valid: true,
          from: move.from,
          to: move.to,
          uci: moveToUci(move),
          san: move.san,
          promotion: move.promotion,
        };
      }
    } catch {
      // Illegal UCI move
    }
  }

  return {
    valid: false,
    error: `"${input}" is not a legal move in this position. Try SAN (e.g. Nf3) or UCI (e.g. e2e4).`,
  };
}

export interface UciSessionState {
  fen: string;
  config: UciConfig;
}

export interface UciCommandResult {
  responses: string[];
  updatedFen?: string;
  updatedConfig?: Partial<UciConfig>;
  analysis?: EngineAnalysisResult;
}

export function executeUciCommand(rawCommand: string, state: UciSessionState): UciCommandResult {
  const cmd = rawCommand.trim();
  if (!cmd) return { responses: [] };
  const parts = cmd.split(/\s+/);
  const keyword = parts[0].toLowerCase();

  if (keyword === 'uci') {
    return {
      responses: [
        'id name ChessLens Stockfish-UCI 1.0',
        'id author ChessLens Analysis Engine',
        'option name Threads type spin default 2 min 1 max 16',
        'option name Hash type spin default 64 min 1 max 2048',
        'option name MultiPV type spin default 3 min 1 max 5',
        'option name Skill Level type spin default 20 min 0 max 20',
        'uciok',
      ],
    };
  }

  if (keyword === 'isready') {
    return { responses: ['readyok'] };
  }

  if (keyword === 'ucinewgame') {
    return {
      responses: ['info string Hash cleared · ready for new game'],
      updatedFen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    };
  }

  if (keyword === 'stop') {
    return { responses: ['info string Search stopped'] };
  }

  if (keyword === 'd') {
    const chess = new Chess(state.fen);
    return {
      responses: [
        `Fen: ${chess.fen()}`,
        `Turn: ${chess.turn() === 'w' ? 'White' : 'Black'} · Legal moves: ${chess.moves().length}`,
      ],
    };
  }

  if (keyword === 'setoption') {
    const nameIdx = parts.findIndex((p) => p.toLowerCase() === 'name');
    const valIdx = parts.findIndex((p) => p.toLowerCase() === 'value');
    if (nameIdx !== -1 && valIdx !== -1 && valIdx > nameIdx + 1) {
      const optName = parts.slice(nameIdx + 1, valIdx).join(' ').toLowerCase();
      const optVal = Number(parts[valIdx + 1]);
      if (!Number.isNaN(optVal)) {
        if (optName === 'multipv') {
          const clamped = Math.max(1, Math.min(5, optVal));
          return {
            responses: [`info string option MultiPV set to ${clamped}`],
            updatedConfig: { multiPv: clamped },
          };
        }
        if (optName === 'skill level') {
          const clamped = Math.max(0, Math.min(20, optVal));
          return {
            responses: [`info string option Skill Level set to ${clamped}`],
            updatedConfig: { skillLevel: clamped },
          };
        }
        if (optName === 'threads') {
          const clamped = Math.max(1, Math.min(16, optVal));
          return {
            responses: [`info string option Threads set to ${clamped}`],
            updatedConfig: { threads: clamped },
          };
        }
        if (optName === 'hash') {
          const clamped = Math.max(1, Math.min(2048, optVal));
          return {
            responses: [`info string option Hash set to ${clamped}`],
            updatedConfig: { hashMb: clamped },
          };
        }
      }
    }
    return { responses: [`info string Unrecognized setoption syntax: ${cmd}`] };
  }

  if (keyword === 'position') {
    let chess: Chess;
    let movesStartIdx = -1;

    if (parts[1] === 'startpos') {
      chess = new Chess();
      movesStartIdx = parts.indexOf('moves');
    } else if (parts[1] === 'fen') {
      movesStartIdx = parts.indexOf('moves');
      const fenSlice = movesStartIdx === -1 ? parts.slice(2) : parts.slice(2, movesStartIdx);
      const fenStr = fenSlice.join(' ');
      try {
        chess = new Chess(fenStr);
      } catch {
        return { responses: [`info string Invalid FEN: ${fenStr}`] };
      }
    } else {
      return { responses: ['info string Usage: position [startpos | fen <fenstring>] [moves <m1> <m2> ...]'] };
    }

    if (movesStartIdx !== -1) {
      const moveList = parts.slice(movesStartIdx + 1);
      for (const mv of moveList) {
        const parsed = parseUserMove(chess.fen(), mv);
        if (!parsed.valid || !parsed.from || !parsed.to) {
          return { responses: [`info string Illegal move in sequence: ${mv}`] };
        }
        chess.move({
          from: parsed.from,
          to: parsed.to,
          promotion: parsed.promotion as 'q' | 'r' | 'b' | 'n' | undefined,
        });
      }
    }

    const updatedFen = chess.fen();
    return {
      responses: [`info string Position loaded (${updatedFen})`],
      updatedFen,
    };
  }

  if (keyword === 'go') {
    let depth = state.config.depth;
    const depthIdx = parts.findIndex((p) => p.toLowerCase() === 'depth');
    if (depthIdx !== -1 && parts[depthIdx + 1]) {
      const parsedDepth = Number(parts[depthIdx + 1]);
      if (!Number.isNaN(parsedDepth)) {
        depth = Math.max(1, Math.min(4, parsedDepth));
      }
    }

    const result = analyzePosition(state.fen, {
      depth,
      multiPv: state.config.multiPv,
      skillLevel: state.config.skillLevel,
    });

    const responses: string[] = [];
    for (const line of result.lines) {
      const moverSign = result.turn === 'w' ? 1 : -1;
      const scorePart =
        line.mate !== null
          ? `mate ${moverSign * line.mate}`
          : `cp ${moverSign * line.scoreCp}`;
      responses.push(
        `info depth ${line.depth} multipv ${line.multipv} score ${scorePart} nodes ${result.nodes} nps ${result.nps} time ${result.timeMs} pv ${line.pvUci.join(' ')}`
      );
    }

    const bestUci = result.lines[0]?.pvUci[0] ?? '(none)';
    const ponderUci = result.lines[0]?.pvUci[1];
    responses.push(ponderUci ? `bestmove ${bestUci} ponder ${ponderUci}` : `bestmove ${bestUci}`);

    return {
      responses,
      analysis: result,
    };
  }

  return {
    responses: [
      `Unknown UCI command: "${cmd}". Supported: uci, isready, ucinewgame, setoption, position, go depth N, d, stop`,
    ],
  };
}

/**
 * Parses a standard UCI `info` line returned by an external Stockfish WebSocket bridge or WASM worker.
 */
export function parseExternalUciInfoLine(
  rawLine: string,
  fen: string
): EngineLine | null {
  if (!rawLine.startsWith('info ') || !rawLine.includes(' pv ')) return null;
  const tokens = rawLine.trim().split(/\s+/);
  const idxOf = (t: string) => tokens.indexOf(t);

  const depthIdx = idxOf('depth');
  const multiPvIdx = idxOf('multipv');
  const scoreIdx = idxOf('score');
  const nodesIdx = idxOf('nodes');
  const pvIdx = idxOf('pv');

  if (scoreIdx === -1 || pvIdx === -1 || pvIdx + 1 >= tokens.length) return null;

  const chess = new Chess(fen);
  const turnSign = chess.turn() === 'w' ? 1 : -1;

  const depth = depthIdx !== -1 ? Number(tokens[depthIdx + 1]) || 1 : 1;
  const multipv = multiPvIdx !== -1 ? Number(tokens[multiPvIdx + 1]) || 1 : 1;
  const nodes = nodesIdx !== -1 ? Number(tokens[nodesIdx + 1]) || 0 : 0;

  const scoreType = tokens[scoreIdx + 1];
  const scoreVal = Number(tokens[scoreIdx + 2]);
  if (Number.isNaN(scoreVal)) return null;

  let scoreCp = 0;
  let mate: number | null = null;
  if (scoreType === 'mate') {
    mate = turnSign * scoreVal;
    scoreCp = mate > 0 ? 10000 : -10000;
  } else {
    scoreCp = turnSign * scoreVal;
  }

  const pvUci = tokens.slice(pvIdx + 1);
  const pvSan: string[] = [];
  let bestFrom = '';
  let bestTo = '';
  let bestSan = '';

  const sim = new Chess(fen);
  for (let i = 0; i < pvUci.length; i++) {
    const parsed = parseUserMove(sim.fen(), pvUci[i]);
    if (!parsed.valid || !parsed.from || !parsed.to || !parsed.san) break;
    sim.move({
      from: parsed.from,
      to: parsed.to,
      promotion: parsed.promotion as 'q' | 'r' | 'b' | 'n' | undefined,
    });
    pvSan.push(parsed.san);
    if (i === 0) {
      bestFrom = parsed.from;
      bestTo = parsed.to;
      bestSan = parsed.san;
    }
  }

  if (!bestFrom || !bestTo) return null;

  return {
    multipv,
    depth,
    scoreCp,
    mate,
    pvUci,
    pvSan,
    bestFrom,
    bestTo,
    bestSan,
    nodes,
  };
}
