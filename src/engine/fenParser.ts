import { Chess } from 'chess.js';
import { BoardEditorPiece, PieceColor } from '../types/chess';

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB

/**
 * Extracts a JSON object from model text output, safely stripping optional markdown code fences.
 */
export function extractJsonObject(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const withoutFences = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const tryParse = (candidate: string): Record<string, unknown> | null => {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  };

  const direct = tryParse(withoutFences);
  if (direct) return direct;

  const firstBrace = withoutFences.indexOf('{');
  const lastBrace = withoutFences.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return tryParse(withoutFences.slice(firstBrace, lastBrace + 1));
  }

  return null;
}

export interface NormalizedFenResult {
  valid: boolean;
  fen?: string;
  pieceCount?: number;
  error?: string;
}

const VALID_PIECE_CHARS = new Set(['p', 'n', 'b', 'r', 'q', 'k', 'P', 'N', 'B', 'R', 'Q', 'K']);

/**
 * Parses a single row string (e.g. "r . b q k b n r", "r.bqkbnr", or "r1bqkbnr")
 * into an exact 8-cell array of piece characters or null.
 */
function parseGridRow(rowInput: unknown): Array<string | null> | null {
  let rawCells: string[] = [];

  if (Array.isArray(rowInput)) {
    rawCells = rowInput.map((cell) => String(cell ?? '.').trim());
  } else if (typeof rowInput === 'string') {
    const trimmed = rowInput.trim();
    if (!trimmed) return null;
    if (trimmed.includes(' ') || trimmed.includes('|') || trimmed.includes(',')) {
      rawCells = trimmed
        .split(/[\s|,]+/)
        .map((t) => t.trim())
        .filter(Boolean);
    } else {
      rawCells = trimmed.split('');
    }
  } else {
    return null;
  }

  const expanded: Array<string | null> = [];
  for (const token of rawCells) {
    if (token === '.' || token === '_' || token === '-' || token === 'empty' || token === '0') {
      expanded.push(null);
    } else if (/^[1-8]$/.test(token)) {
      const count = Number(token);
      for (let i = 0; i < count; i++) expanded.push(null);
    } else if (token.length === 1 && VALID_PIECE_CHARS.has(token)) {
      expanded.push(token);
    } else if (token.length === 2 && (token[0] === 'w' || token[0] === 'b' || token[0] === 'W' || token[0] === 'B')) {
      const color = token[0].toLowerCase();
      const piece = token[1].toLowerCase();
      if ('pnbrqk'.includes(piece)) {
        expanded.push(color === 'w' ? piece.toUpperCase() : piece);
      } else {
        return null;
      }
    } else {
      return null;
    }
  }

  if (expanded.length !== 8) return null;
  return expanded;
}

/**
 * Converts a visual 8x8 grid read strictly top-to-bottom, left-to-right from a screenshot
 * into a validated standard FEN (always Rank 8 -> Rank 1, File a -> File h).
 * Automatically rotates 180 degrees when Black is at the bottom of the screenshot,
 * and infers legal castling rights when Kings & Rooks sit on starting squares.
 */
export function visualGridToFen(
  visualRows: unknown,
  orientation: PieceColor,
  turn: PieceColor
): NormalizedFenResult {
  if (!Array.isArray(visualRows) || visualRows.length !== 8) {
    return { valid: false, error: 'Visual board grid must contain exactly 8 rows.' };
  }

  const parsedRows: Array<Array<string | null>> = [];
  for (let r = 0; r < 8; r++) {
    const row = parseGridRow(visualRows[r]);
    if (!row) {
      return { valid: false, error: `Row ${r + 1} in the scanned 8x8 grid did not have 8 valid squares.` };
    }
    parsedRows.push(row);
  }

  // If Black is at the bottom of the screenshot, top-left is h1 and bottom-right is a8 -> rotate 180°
  const standardGrid: Array<Array<string | null>> =
    orientation === 'b'
      ? parsedRows
          .slice()
          .reverse()
          .map((row) => row.slice().reverse())
      : parsedRows;

  // Strip impossible pawns on rank 8 (row 0) or rank 1 (row 7) if vision misread a promoted piece
  for (const edgeRow of [0, 7]) {
    for (let c = 0; c < 8; c++) {
      if (standardGrid[edgeRow][c] === 'P') standardGrid[edgeRow][c] = 'Q';
      if (standardGrid[edgeRow][c] === 'p') standardGrid[edgeRow][c] = 'q';
    }
  }

  // Infer sensible castling rights from King/Rook placement
  let castling = '';
  if (standardGrid[7][4] === 'K') {
    if (standardGrid[7][7] === 'R') castling += 'K';
    if (standardGrid[7][0] === 'R') castling += 'Q';
  }
  if (standardGrid[0][4] === 'k') {
    if (standardGrid[0][7] === 'r') castling += 'k';
    if (standardGrid[0][0] === 'r') castling += 'q';
  }
  if (!castling) castling = '-';

  const placement = standardGrid
    .map((row) => {
      let out = '';
      let empties = 0;
      for (const cell of row) {
        if (!cell) {
          empties++;
        } else {
          if (empties > 0) {
            out += String(empties);
            empties = 0;
          }
          out += cell;
        }
      }
      if (empties > 0) out += String(empties);
      return out;
    })
    .join('/');

  return normalizeAndValidateFen(`${placement} ${turn} ${castling} - 0 1`, turn);
}

/**
 * Validates and normalizes a raw FEN (including partial 1-field or 4-field FENs from vision models).
 * Ensures exactly 8 ranks, 8 squares per rank, exactly 1 White King and 1 Black King,
 * and legal chess.js acceptance.
 */
export function normalizeAndValidateFen(
  rawFen: string,
  fallbackTurn: PieceColor = 'w'
): NormalizedFenResult {
  const cleaned = rawFen.trim().replace(/\s+/g, ' ');
  if (!cleaned) {
    return { valid: false, error: 'FEN string is empty.' };
  }

  const parts = cleaned.split(' ');
  const placement = parts[0];
  const ranks = placement.split('/');
  if (ranks.length !== 8) {
    return { valid: false, error: `FEN must contain 8 ranks (found ${ranks.length}).` };
  }

  let whiteKings = 0;
  let blackKings = 0;
  let pieceCount = 0;

  for (let i = 0; i < 8; i++) {
    let files = 0;
    for (const ch of ranks[i]) {
      if (ch >= '1' && ch <= '8') {
        files += Number(ch);
      } else if ('pnbrqkPNBRQK'.includes(ch)) {
        files += 1;
        pieceCount += 1;
        if (ch === 'K') whiteKings++;
        if (ch === 'k') blackKings++;
      } else {
        return { valid: false, error: `Invalid FEN symbol "${ch}" in rank ${8 - i}.` };
      }
    }
    if (files !== 8) {
      return { valid: false, error: `Rank ${8 - i} has ${files} squares instead of 8.` };
    }
  }

  if (whiteKings !== 1 || blackKings !== 1) {
    return {
      valid: false,
      error: `Board must contain exactly one White King and one Black King (found ${whiteKings} White, ${blackKings} Black).`,
    };
  }

  const turn: PieceColor = parts[1] === 'b' ? 'b' : parts[1] === 'w' ? 'w' : fallbackTurn;
  const castling = parts[2] && /^(-|[KQkq]{1,4})$/.test(parts[2]) ? parts[2] : '-';
  const enPassant = parts[3] && /^(-|[a-h][36])$/.test(parts[3]) ? parts[3] : '-';
  const halfmove = parts[4] && /^\d+$/.test(parts[4]) ? parts[4] : '0';
  const fullmove = parts[5] && /^[1-9]\d*$/.test(parts[5]) ? parts[5] : '1';

  const candidateFen = `${placement} ${turn} ${castling} ${enPassant} ${halfmove} ${fullmove}`;

  try {
    const chess = new Chess(candidateFen);
    return {
      valid: true,
      fen: chess.fen(),
      pieceCount,
    };
  } catch {
    // Retry without castling/en-passant rights if vision model guessed invalid castling flags
    const safeFen = `${placement} ${turn} - - 0 1`;
    try {
      const chess = new Chess(safeFen);
      return {
        valid: true,
        fen: chess.fen(),
        pieceCount,
      };
    } catch (err) {
      // If the non-moving side's king is in check, check whether switching side to move makes it legal
      const altTurn: PieceColor = turn === 'w' ? 'b' : 'w';
      try {
        const altChess = new Chess(`${placement} ${altTurn} - - 0 1`);
        return {
          valid: true,
          fen: altChess.fen(),
          pieceCount,
        };
      } catch {
        return {
          valid: false,
          error: err instanceof Error ? err.message : 'Position is not a valid chess FEN.',
        };
      }
    }
  }
}

export interface ScanPayloadValidation {
  valid: boolean;
  mimeType?: string;
  base64Data?: string;
  turnHint?: 'w' | 'b' | 'auto';
  orientationHint?: 'w' | 'b' | 'auto';
  error?: string;
}

/**
 * Validates untrusted image scan request payloads on the server before invoking Gemini.
 */
export function validateBoardScanPayload(body: unknown): ScanPayloadValidation {
  if (!body || typeof body !== 'object') {
    return { valid: false, error: 'Request body must be a JSON object.' };
  }

  const record = body as Record<string, unknown>;
  let rawMime = typeof record.mimeType === 'string' ? record.mimeType.trim().toLowerCase() : '';
  let rawBase64 = typeof record.imageBase64 === 'string' ? record.imageBase64.trim() : '';

  // Also support data URL payloads sent as imageDataUrl (e.g. "data:image/png;base64,...")
  if ((!rawMime || !rawBase64) && typeof record.imageDataUrl === 'string') {
    const match = record.imageDataUrl.trim().match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
    if (match) {
      if (!rawMime) rawMime = match[1].toLowerCase();
      if (!rawBase64) rawBase64 = match[2].trim();
    }
  }

  if (rawMime === 'image/jpg') {
    rawMime = 'image/jpeg';
  }

  if (!ALLOWED_IMAGE_MIMES.has(rawMime)) {
    return {
      valid: false,
      error: 'Unsupported image format. Upload a PNG, JPEG, or WebP screenshot.',
    };
  }

  // Strip optional data URL prefix if client sent one inside imageBase64
  const stripped = rawBase64.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '');
  if (!stripped || !/^[A-Za-z0-9+/=\s]+$/.test(stripped)) {
    return { valid: false, error: 'Image payload is missing or not valid base64 data.' };
  }

  const approxBytes = Math.floor((stripped.replace(/\s/g, '').length * 3) / 4);
  if (approxBytes > MAX_IMAGE_BYTES) {
    return { valid: false, error: 'Screenshot exceeds the 8 MB upload limit.' };
  }

  const turnHint =
    record.turnHint === 'w' || record.turnHint === 'b' ? record.turnHint : 'auto';
  const orientationHint =
    record.orientationHint === 'w' || record.orientationHint === 'b'
      ? record.orientationHint
      : 'auto';

  return {
    valid: true,
    mimeType: rawMime,
    base64Data: stripped.replace(/\s/g, ''),
    turnHint,
    orientationHint,
  };
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

/**
 * Updates a single square on an existing FEN for interactive post-scan board editing.
 * Safely prevents removing the last king of either color so the board remains playable.
 */
export function setSquarePieceOnFen(
  fen: string,
  square: string,
  piece: BoardEditorPiece | null
): NormalizedFenResult {
  const fileIdx = FILES.indexOf(square[0]);
  const rankNum = Number(square[1]);
  if (fileIdx === -1 || Number.isNaN(rankNum) || rankNum < 1 || rankNum > 8) {
    return { valid: false, error: `Invalid square "${square}".` };
  }

  const parts = fen.trim().split(/\s+/);
  const ranks = parts[0].split('/');
  if (ranks.length !== 8) {
    return { valid: false, error: 'Invalid base FEN.' };
  }

  // Expand 8x8 matrix
  const grid: Array<Array<string | null>> = ranks.map((rankStr) => {
    const row: Array<string | null> = [];
    for (const ch of rankStr) {
      if (ch >= '1' && ch <= '8') {
        for (let k = 0; k < Number(ch); k++) row.push(null);
      } else {
        row.push(ch);
      }
    }
    return row;
  });

  const targetRow = 8 - rankNum;
  const targetCol = fileIdx;
  const existing = grid[targetRow][targetCol];

  // If placing a King, move the existing King of that color so there's always 1 per side
  if (piece && piece.type === 'k') {
    const kingChar = piece.color === 'w' ? 'K' : 'k';
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (grid[r][c] === kingChar) grid[r][c] = null;
      }
    }
  }

  // Prevent erasing a King
  if (!piece && (existing === 'K' || existing === 'k')) {
    return {
      valid: false,
      error: 'Both Kings must remain on the board. Select a King tool to relocate it instead.',
    };
  }

  // Prevent overwriting a King with a non-king piece
  if (piece && piece.type !== 'k' && (existing === 'K' || existing === 'k')) {
    return {
      valid: false,
      error: 'Move the King to another square first before placing another piece here.',
    };
  }

  grid[targetRow][targetCol] = piece
    ? piece.color === 'w'
      ? piece.type.toUpperCase()
      : piece.type.toLowerCase()
    : null;

  const nextPlacement = grid
    .map((row) => {
      let out = '';
      let empties = 0;
      for (const cell of row) {
        if (!cell) {
          empties++;
        } else {
          if (empties > 0) {
            out += String(empties);
            empties = 0;
          }
          out += cell;
        }
      }
      if (empties > 0) out += String(empties);
      return out;
    })
    .join('/');

  const turn: PieceColor = parts[1] === 'b' ? 'b' : 'w';
  return normalizeAndValidateFen(`${nextPlacement} ${turn} - - 0 1`, turn);
}

export function toggleFenTurn(fen: string, nextTurn: PieceColor): NormalizedFenResult {
  const parts = fen.trim().split(/\s+/);
  if (parts.length < 1) return { valid: false, error: 'Invalid FEN.' };
  const placement = parts[0];
  const castling = parts[2] ?? '-';
  return normalizeAndValidateFen(`${placement} ${nextTurn} ${castling} - 0 1`, nextTurn);
}
