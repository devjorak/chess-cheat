import { Chess } from 'chess.js';
import { BoardEditorPiece, PieceColor } from '../types/chess';

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB

export interface NormalizedFenResult {
  valid: boolean;
  fen?: string;
  pieceCount?: number;
  error?: string;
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
      return {
        valid: false,
        error: err instanceof Error ? err.message : 'Position is not a valid chess FEN.',
      };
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
  const rawMime = typeof record.mimeType === 'string' ? record.mimeType.trim().toLowerCase() : '';
  const rawBase64 = typeof record.imageBase64 === 'string' ? record.imageBase64.trim() : '';

  if (!ALLOWED_IMAGE_MIMES.has(rawMime)) {
    return {
      valid: false,
      error: 'Unsupported image format. Upload a PNG, JPEG, or WebP screenshot.',
    };
  }

  // Strip optional data URL prefix if client sent one
  const stripped = rawBase64.replace(/^data:image\/[a-z+]+;base64,/i, '');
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
