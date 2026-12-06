import { Chess } from 'chess.js';
import { EngineLine, PieceColor, TacticalPattern } from '../types/chess';

const PIECE_RANK_VALUE: Record<string, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 100,
};

const PIECE_NAMES: Record<string, string> = {
  p: 'Pawn',
  n: 'Knight',
  b: 'Bishop',
  r: 'Rook',
  q: 'Queen',
  k: 'King',
};

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

function toSquare(row: number, col: number): string {
  return `${FILES[col]}${8 - row}`;
}

function fromSquare(sq: string): { row: number; col: number } {
  return {
    col: FILES.indexOf(sq[0]),
    row: 8 - Number(sq[1]),
  };
}

interface BoardPiece {
  square: string;
  row: number;
  col: number;
  type: 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
  color: PieceColor;
}

function getAllPieces(chess: Chess): BoardPiece[] {
  const board = chess.board();
  const list: BoardPiece[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p) {
        list.push({
          square: toSquare(r, c),
          row: r,
          col: c,
          type: p.type,
          color: p.color,
        });
      }
    }
  }
  return list;
}

function getAttackedSquaresByPiece(
  piece: BoardPiece,
  grid: Array<Array<BoardPiece | null>>
): string[] {
  const attacked: string[] = [];
  const inBounds = (r: number, c: number) => r >= 0 && r < 8 && c >= 0 && c < 8;

  if (piece.type === 'p') {
    const dir = piece.color === 'w' ? -1 : 1;
    for (const dc of [-1, 1]) {
      const nr = piece.row + dir;
      const nc = piece.col + dc;
      if (inBounds(nr, nc)) attacked.push(toSquare(nr, nc));
    }
    return attacked;
  }

  if (piece.type === 'n') {
    const offsets = [
      [-2, -1], [-2, 1], [-1, -2], [-1, 2],
      [1, -2], [1, 2], [2, -1], [2, 1],
    ];
    for (const [dr, dc] of offsets) {
      const nr = piece.row + dr;
      const nc = piece.col + dc;
      if (inBounds(nr, nc)) attacked.push(toSquare(nr, nc));
    }
    return attacked;
  }

  if (piece.type === 'k') {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = piece.row + dr;
        const nc = piece.col + dc;
        if (inBounds(nr, nc)) attacked.push(toSquare(nr, nc));
      }
    }
    return attacked;
  }

  const dirs: Array<[number, number]> = [];
  if (piece.type === 'b' || piece.type === 'q') {
    dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
  }
  if (piece.type === 'r' || piece.type === 'q') {
    dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
  }

  for (const [dr, dc] of dirs) {
    let nr = piece.row + dr;
    let nc = piece.col + dc;
    while (inBounds(nr, nc)) {
      attacked.push(toSquare(nr, nc));
      if (grid[nr][nc]) break;
      nr += dr;
      nc += dc;
    }
  }

  return attacked;
}

function buildGrid(pieces: BoardPiece[]): Array<Array<BoardPiece | null>> {
  const grid: Array<Array<BoardPiece | null>> = Array.from({ length: 8 }, () =>
    Array(8).fill(null)
  );
  for (const p of pieces) {
    grid[p.row][p.col] = p;
  }
  return grid;
}

export function detectTacticalPatterns(
  fen: string,
  topLines: EngineLine[] = []
): TacticalPattern[] {
  const patterns: TacticalPattern[] = [];
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return patterns;
  }

  const pieces = getAllPieces(chess);
  const grid = buildGrid(pieces);
  const turn = chess.turn();

  // Map square -> attackers by color
  const attackersBySquare: Record<string, { w: BoardPiece[]; b: BoardPiece[] }> = {};
  for (const piece of pieces) {
    const sqs = getAttackedSquaresByPiece(piece, grid);
    for (const sq of sqs) {
      if (!attackersBySquare[sq]) attackersBySquare[sq] = { w: [], b: [] };
      attackersBySquare[sq][piece.color].push(piece);
    }
  }

  // 1. Forced Mate from engine PV
  const bestLine = topLines[0];
  if (bestLine && bestLine.mate !== null && Math.abs(bestLine.mate) <= 5) {
    const matingSide: PieceColor = bestLine.mate > 0 ? 'w' : 'b';
    const mateIn = Math.abs(bestLine.mate);
    patterns.push({
      id: `mate-${bestLine.bestFrom}-${bestLine.bestTo}`,
      type: 'mate',
      side: matingSide,
      title: `Forced Mate in ${mateIn}`,
      summary: `${matingSide === 'w' ? 'White' : 'Black'} forces checkmate starting with ${bestLine.bestSan}.`,
      squares: [bestLine.bestFrom, bestLine.bestTo],
      arrows: [{ from: bestLine.bestFrom, to: bestLine.bestTo, kind: 'mate' }],
      severity: 'critical',
    });
  }

  // 2. Active Check
  if (chess.inCheck()) {
    const checkedKing = pieces.find((p) => p.type === 'k' && p.color === turn);
    const attackerColor: PieceColor = turn === 'w' ? 'b' : 'w';
    if (checkedKing) {
      const checkers = attackersBySquare[checkedKing.square]?.[attackerColor] ?? [];
      patterns.push({
        id: `check-${checkedKing.square}`,
        type: 'check',
        side: attackerColor,
        title: `${turn === 'w' ? 'White' : 'Black'} King in Check`,
        summary:
          checkers.length > 0
            ? `${PIECE_NAMES[checkers[0].type]} on ${checkers[0].square} delivers check to ${checkedKing.square}.`
            : `King on ${checkedKing.square} is under direct attack.`,
        squares: [checkedKing.square, ...checkers.map((c) => c.square)],
        arrows: checkers.map((c) => ({ from: c.square, to: checkedKing.square, kind: 'check' })),
        severity: 'critical',
      });
    }
  }

  // 3. Active Forks on board
  for (const attacker of pieces) {
    const enemyColor: PieceColor = attacker.color === 'w' ? 'b' : 'w';
    const attackedSqs = getAttackedSquaresByPiece(attacker, grid);
    const valuableTargets: BoardPiece[] = [];

    for (const sq of attackedSqs) {
      const { row, col } = fromSquare(sq);
      const target = grid[row][col];
      if (!target || target.color !== enemyColor) continue;
      const targetVal = PIECE_RANK_VALUE[target.type];
      const attackerVal = PIECE_RANK_VALUE[attacker.type];
      const defenders = attackersBySquare[sq]?.[enemyColor]?.length ?? 0;

      if (target.type === 'k' || targetVal > attackerVal || (targetVal >= 3 && defenders === 0)) {
        valuableTargets.push(target);
      }
    }

    if (valuableTargets.length >= 2) {
      const targetDesc = valuableTargets
        .slice(0, 2)
        .map((t) => `${PIECE_NAMES[t.type]} (${t.square})`)
        .join(' and ');
      patterns.push({
        id: `fork-${attacker.square}`,
        type: 'fork',
        side: attacker.color,
        title: `${PIECE_NAMES[attacker.type]} Fork on ${attacker.square}`,
        summary: `Simultaneously attacks ${targetDesc}.`,
        squares: [attacker.square, ...valuableTargets.slice(0, 2).map((t) => t.square)],
        arrows: valuableTargets.slice(0, 2).map((t) => ({
          from: attacker.square,
          to: t.square,
          kind: 'fork',
        })),
        severity: 'tactical',
      });
    }
  }

  // 3b. Immediate 1-move tactical Fork Opportunity for side to move (e.g. Nc7+ forking King & Queen)
  const existingForkSides = new Set(patterns.filter((p) => p.type === 'fork').map((p) => p.side));
  if (!existingForkSides.has(turn) && !chess.isGameOver()) {
    const legalMoves = chess.moves({ verbose: true });
    for (const mv of legalMoves) {
      if (mv.piece !== 'n' && mv.piece !== 'b' && mv.piece !== 'q' && mv.piece !== 'p') continue;
      chess.move(mv);
      const nextPieces = getAllPieces(chess);
      const nextGrid = buildGrid(nextPieces);
      const movedPos = fromSquare(mv.to);
      const movedPiece = nextGrid[movedPos.row][movedPos.col];
      if (movedPiece) {
        const enemyColor: PieceColor = turn === 'w' ? 'b' : 'w';
        const attackedSqs = getAttackedSquaresByPiece(movedPiece, nextGrid);
        const targets: BoardPiece[] = [];
        for (const sq of attackedSqs) {
          const { row, col } = fromSquare(sq);
          const t = nextGrid[row][col];
          if (!t || t.color !== enemyColor) continue;
          if (t.type === 'k' || PIECE_RANK_VALUE[t.type] >= 5 || PIECE_RANK_VALUE[t.type] > PIECE_RANK_VALUE[movedPiece.type]) {
            targets.push(t);
          }
        }
        // Ensure moving square isn't immediately captured by a pawn unless it's a check with a winning fork
        const nextEnemyAttacks = new Set<string>();
        for (const p of nextPieces) {
          if (p.color === enemyColor) {
            for (const s of getAttackedSquaresByPiece(p, nextGrid)) nextEnemyAttacks.add(s);
          }
        }
        const safeOrHighReward = !nextEnemyAttacks.has(mv.to) || targets.some((t) => t.type === 'k');

        if (targets.length >= 2 && safeOrHighReward) {
          const desc = targets
            .slice(0, 2)
            .map((t) => `${PIECE_NAMES[t.type]} (${t.square})`)
            .join(' and ');
          patterns.push({
            id: `fork-tactic-${mv.from}-${mv.to}`,
            type: 'fork',
            side: turn,
            title: `Fork Opportunity: ${mv.san}`,
            summary: `${mv.san} leaps to ${mv.to}, forking ${desc}.`,
            squares: [mv.from, mv.to, ...targets.slice(0, 2).map((t) => t.square)],
            arrows: [
              { from: mv.from, to: mv.to, kind: 'fork' },
              ...targets.slice(0, 2).map((t) => ({ from: mv.to, to: t.square, kind: 'fork' as const })),
            ],
            severity: 'tactical',
          });
          chess.undo();
          break;
        }
      }
      chess.undo();
    }
  }

  // 4. Absolute Pins & Skewers along sliding rays
  const rayDirs: Record<'b' | 'r' | 'q', Array<[number, number]>> = {
    b: [[-1, -1], [-1, 1], [1, -1], [1, 1]],
    r: [[-1, 0], [1, 0], [0, -1], [0, 1]],
    q: [[-1, -1], [-1, 1], [1, -1], [1, 1], [-1, 0], [1, 0], [0, -1], [0, 1]],
  };

  for (const slider of pieces) {
    if (slider.type !== 'b' && slider.type !== 'r' && slider.type !== 'q') continue;
    const enemyColor: PieceColor = slider.color === 'w' ? 'b' : 'w';

    for (const [dr, dc] of rayDirs[slider.type]) {
      let r = slider.row + dr;
      let c = slider.col + dc;
      let first: BoardPiece | null = null;
      let second: BoardPiece | null = null;

      while (r >= 0 && r < 8 && c >= 0 && c < 8) {
        const occ = grid[r][c];
        if (occ) {
          if (!first) {
            first = occ;
          } else {
            second = occ;
            break;
          }
        }
        r += dr;
        c += dc;
      }

      if (!first || !second) continue;
      if (first.color !== enemyColor || second.color !== enemyColor) continue;

      const firstVal = PIECE_RANK_VALUE[first.type];
      const secondVal = PIECE_RANK_VALUE[second.type];

      if (second.type === 'k' || (second.type === 'q' && firstVal < 9)) {
        patterns.push({
          id: `pin-${slider.square}-${first.square}-${second.square}`,
          type: 'pin',
          side: slider.color,
          title: `${second.type === 'k' ? 'Absolute Pin' : 'Relative Pin'} on ${first.square}`,
          summary: `${PIECE_NAMES[slider.type]} (${slider.square}) pins ${PIECE_NAMES[first.type]} (${first.square}) against ${PIECE_NAMES[second.type]} (${second.square}).`,
          squares: [slider.square, first.square, second.square],
          arrows: [{ from: slider.square, to: second.square, kind: 'pin' }],
          severity: 'tactical',
        });
      } else if (
        (first.type === 'k' || firstVal >= 5) &&
        secondVal >= 3 &&
        firstVal > secondVal
      ) {
        patterns.push({
          id: `skewer-${slider.square}-${first.square}-${second.square}`,
          type: 'skewer',
          side: slider.color,
          title: `Skewer Through ${first.square}`,
          summary: `${PIECE_NAMES[slider.type]} (${slider.square}) attacks ${PIECE_NAMES[first.type]} (${first.square}) with ${PIECE_NAMES[second.type]} (${second.square}) behind.`,
          squares: [slider.square, first.square, second.square],
          arrows: [{ from: slider.square, to: second.square, kind: 'skewer' }],
          severity: 'tactical',
        });
      }
    }
  }

  // 5. Hanging / Undefended Pieces
  for (const piece of pieces) {
    if (piece.type === 'k' || piece.type === 'p') continue;
    const enemyColor: PieceColor = piece.color === 'w' ? 'b' : 'w';
    const enemyAttackers = attackersBySquare[piece.square]?.[enemyColor] ?? [];
    if (enemyAttackers.length === 0) continue;

    const friendlyDefenders = attackersBySquare[piece.square]?.[piece.color] ?? [];
    const lowestAttackerVal = Math.min(...enemyAttackers.map((a) => PIECE_RANK_VALUE[a.type]));
    const pieceVal = PIECE_RANK_VALUE[piece.type];

    if (friendlyDefenders.length === 0 || lowestAttackerVal < pieceVal) {
      const attacker = enemyAttackers[0];
      patterns.push({
        id: `hanging-${piece.square}`,
        type: 'hanging',
        side: enemyColor,
        title: `${friendlyDefenders.length === 0 ? 'Undefended' : 'En Prise'} ${PIECE_NAMES[piece.type]} on ${piece.square}`,
        summary: `Attacked by ${PIECE_NAMES[attacker.type]} (${attacker.square}) with ${friendlyDefenders.length === 0 ? 'no defenders' : 'material loss on capture'}.`,
        squares: [piece.square, attacker.square],
        arrows: [{ from: attacker.square, to: piece.square, kind: 'hanging' }],
        severity: friendlyDefenders.length === 0 ? 'tactical' : 'info',
      });
    }
  }

  // Deduplicate and cap at top 5 highest-impact motifs
  const severityRank: Record<TacticalPattern['severity'], number> = {
    critical: 3,
    tactical: 2,
    info: 1,
  };
  return patterns
    .sort((a, b) => severityRank[b.severity] - severityRank[a.severity])
    .slice(0, 5);
}
