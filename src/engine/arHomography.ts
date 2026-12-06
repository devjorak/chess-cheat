import { PieceColor } from '../types/chess';

export interface Point2D {
  x: number; // Normalized 0..1 from left edge
  y: number; // Normalized 0..1 from top edge
}

export interface BoardCorners {
  topLeft: Point2D;
  topRight: Point2D;
  bottomRight: Point2D;
  bottomLeft: Point2D;
}

export type HomographyMatrix = [
  number, number, number,
  number, number, number,
  number, number, number,
];

export const DEFAULT_BOARD_CORNERS: BoardCorners = {
  topLeft: { x: 0.14, y: 0.1 },
  topRight: { x: 0.86, y: 0.1 },
  bottomRight: { x: 0.86, y: 0.9 },
  bottomLeft: { x: 0.14, y: 0.9 },
};

export const PERSPECTIVE_BOARD_CORNERS: BoardCorners = {
  topLeft: { x: 0.21, y: 0.14 },
  topRight: { x: 0.79, y: 0.14 },
  bottomRight: { x: 0.9, y: 0.88 },
  bottomLeft: { x: 0.1, y: 0.88 },
};

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0.5;
  return Math.max(0.01, Math.min(0.99, val));
}

export function sanitizeBoardCorners(raw: unknown): BoardCorners | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;

  const parsePt = (p: unknown): Point2D | null => {
    if (Array.isArray(p) && p.length >= 2) {
      const x = Number(p[0]);
      const y = Number(p[1]);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        return { x: clamp01(x), y: clamp01(y) };
      }
    }
    if (p && typeof p === 'object') {
      const pr = p as Record<string, unknown>;
      const x = Number(pr.x);
      const y = Number(pr.y);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        return { x: clamp01(x), y: clamp01(y) };
      }
    }
    return null;
  };

  const topLeft = parsePt(rec.topLeft);
  const topRight = parsePt(rec.topRight);
  const bottomRight = parsePt(rec.bottomRight);
  const bottomLeft = parsePt(rec.bottomLeft);

  if (!topLeft || !topRight || !bottomRight || !bottomLeft) return null;

  // Guard against degenerate collapsed quadrilaterals
  const topWidth = Math.hypot(topRight.x - topLeft.x, topRight.y - topLeft.y);
  const bottomWidth = Math.hypot(bottomRight.x - bottomLeft.x, bottomRight.y - bottomLeft.y);
  const leftHeight = Math.hypot(bottomLeft.x - topLeft.x, bottomLeft.y - topLeft.y);
  const rightHeight = Math.hypot(bottomRight.x - topRight.x, bottomRight.y - topRight.y);

  if (Math.min(topWidth, bottomWidth, leftHeight, rightHeight) < 0.08) {
    return null;
  }

  return { topLeft, topRight, bottomRight, bottomLeft };
}

/**
 * Solves an 8x8 linear system A * h = b via Gaussian elimination with partial pivoting
 * to compute the exact projective homography mapping unit square (0..1, 0..1) -> quad corners.
 */
function solve8x8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxVal) {
        maxVal = v;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-10) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let j = col; j <= n; j++) {
      M[col][j] /= pivot;
    }

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (Math.abs(factor) < 1e-12) continue;
      for (let j = col; j <= n; j++) {
        M[r][j] -= factor * M[col][j];
      }
    }
  }

  return M.map((row) => row[n]);
}

/**
 * Computes a 3x3 projective homography from normalized board coordinates
 * u in [0, 1] (left -> right) and v in [0, 1] (top -> bottom)
 * to normalized image coordinates (x, y) inside the 4 detected chessboard corners.
 */
export function computeBoardHomography(corners: BoardCorners): HomographyMatrix {
  const src: Point2D[] = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  const dst: Point2D[] = [
    corners.topLeft,
    corners.topRight,
    corners.bottomRight,
    corners.bottomLeft,
  ];

  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const u = src[i].x;
    const v = src[i].y;
    const x = dst[i].x;
    const y = dst[i].y;

    A.push([u, v, 1, 0, 0, 0, -x * u, -x * v]);
    b.push(x);

    A.push([0, 0, 0, u, v, 1, -y * u, -y * v]);
    b.push(y);
  }

  const h = solve8x8(A, b);
  if (!h) {
    // Fallback to simple axis-aligned bounding box
    const minX = Math.min(dst[0].x, dst[3].x);
    const maxX = Math.max(dst[1].x, dst[2].x);
    const minY = Math.min(dst[0].y, dst[1].y);
    const maxY = Math.max(dst[2].y, dst[3].y);
    return [
      maxX - minX, 0, minX,
      0, maxY - minY, minY,
      0, 0, 1,
    ];
  }

  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

export function projectPoint(H: HomographyMatrix, u: number, v: number): Point2D {
  const w = H[6] * u + H[7] * v + H[8];
  const safeW = Math.abs(w) < 1e-8 ? 1e-8 : w;
  return {
    x: (H[0] * u + H[1] * v + H[2]) / safeW,
    y: (H[3] * u + H[4] * v + H[5]) / safeW,
  };
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

export function squareToGridCoords(
  square: string,
  orientation: PieceColor
): { col: number; row: number } | null {
  if (square.length < 2) return null;
  const fileIdx = FILES.indexOf(square[0].toLowerCase());
  const rankNum = Number(square[1]);
  if (fileIdx === -1 || Number.isNaN(rankNum) || rankNum < 1 || rankNum > 8) return null;

  if (orientation === 'w') {
    return { col: fileIdx, row: 8 - rankNum };
  }
  return { col: 7 - fileIdx, row: rankNum - 1 };
}

export function projectSquareCenter(
  H: HomographyMatrix,
  square: string,
  orientation: PieceColor
): Point2D | null {
  const coords = squareToGridCoords(square, orientation);
  if (!coords) return null;
  return projectPoint(H, (coords.col + 0.5) / 8, (coords.row + 0.5) / 8);
}

export function projectSquarePolygon(
  H: HomographyMatrix,
  square: string,
  orientation: PieceColor
): [Point2D, Point2D, Point2D, Point2D] | null {
  const coords = squareToGridCoords(square, orientation);
  if (!coords) return null;
  const u0 = coords.col / 8;
  const u1 = (coords.col + 1) / 8;
  const v0 = coords.row / 8;
  const v1 = (coords.row + 1) / 8;
  return [
    projectPoint(H, u0, v0),
    projectPoint(H, u1, v0),
    projectPoint(H, u1, v1),
    projectPoint(H, u0, v1),
  ];
}

export function projectBoardGridLines(H: HomographyMatrix): Array<{ from: Point2D; to: Point2D }> {
  const lines: Array<{ from: Point2D; to: Point2D }> = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    lines.push({ from: projectPoint(H, 0, t), to: projectPoint(H, 1, t) });
    lines.push({ from: projectPoint(H, t, 0), to: projectPoint(H, t, 1) });
  }
  return lines;
}
