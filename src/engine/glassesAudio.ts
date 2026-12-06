import { EnginePersona } from './magnusEngine';
import { formatEvalScore } from './chessEngine';

export type GlassesAudioVerbosity = 'short' | 'tactical' | 'magnus';

export interface GlassesCalloutInput {
  san: string;
  from: string;
  to: string;
  scoreCp: number;
  mate: number | null;
  enginePersona: EnginePersona;
  verbosity: GlassesAudioVerbosity;
  magnusLine?: string | null;
  openingName?: string | null;
}

const PIECE_WORDS: Record<string, string> = {
  K: 'King',
  Q: 'Queen',
  R: 'Rook',
  B: 'Bishop',
  N: 'Knight',
};

const FILE_PHONETIC: Record<string, string> = {
  a: 'A',
  b: 'B',
  c: 'C',
  d: 'D',
  e: 'E',
  f: 'F',
  g: 'G',
  h: 'H',
};

function speakSquare(square: string): string {
  const clean = square.trim().toLowerCase();
  if (clean.length !== 2) return clean;
  const file = FILE_PHONETIC[clean[0]] ?? clean[0].toUpperCase();
  const rank = clean[1];
  return `${file} ${rank}`;
}

/**
 * Converts standard algebraic notation (SAN) like "Nf3", "O-O", "exd5+", or "e8=Q#"
 * into crisp, unambiguous spoken English suited for Ray-Ban Meta open-ear speakers.
 */
export function sanToSpokenMove(san: string, from?: string, to?: string): string {
  const trimmed = san.trim();
  if (!trimmed) {
    if (from && to) return `${speakSquare(from)} to ${speakSquare(to)}`;
    return 'Hold position';
  }

  let suffix = '';
  let core = trimmed;
  if (core.endsWith('#')) {
    suffix = ', checkmate';
    core = core.slice(0, -1);
  } else if (core.endsWith('+')) {
    suffix = ', check';
    core = core.slice(0, -1);
  }

  if (core === 'O-O' || core === '0-0') {
    return `Castle kingside${suffix}`;
  }
  if (core === 'O-O-O' || core === '0-0-0') {
    return `Castle queenside${suffix}`;
  }

  let promotionPhrase = '';
  const promoMatch = core.match(/=([QRBN])$/);
  if (promoMatch) {
    promotionPhrase = `, promote to ${PIECE_WORDS[promoMatch[1]] ?? promoMatch[1]}`;
    core = core.slice(0, -2);
  }

  const isCapture = core.includes('x');
  const cleanCore = core.replace('x', '');
  const destSquare = cleanCore.slice(-2);
  const prefix = cleanCore.slice(0, -2);

  let pieceName = 'Pawn';
  let disambig = '';
  if (prefix.length > 0 && PIECE_WORDS[prefix[0]]) {
    pieceName = PIECE_WORDS[prefix[0]];
    disambig = prefix.slice(1);
  } else if (prefix.length > 0) {
    disambig = prefix;
  }

  const disambigText = disambig ? ` from ${disambig.toUpperCase()}` : '';
  const action = isCapture ? 'takes' : 'to';
  const targetSpoken = /^[a-h][1-8]$/i.test(destSquare)
    ? speakSquare(destSquare)
    : destSquare;

  return `${pieceName}${disambigText} ${action} ${targetSpoken}${promotionPhrase}${suffix}`;
}

/**
 * Formats a concise, ears-only spoken callout for Ray-Ban Meta open-ear speakers.
 */
export function formatGlassesCallout(input: GlassesCalloutInput): string {
  const spokenMove = sanToSpokenMove(input.san, input.from, input.to);
  const coordHint =
    input.from && input.to ? `${speakSquare(input.from)} to ${speakSquare(input.to)}` : '';

  if (input.verbosity === 'short') {
    return `${spokenMove}.`;
  }

  const evalText =
    input.mate !== null
      ? input.mate > 0
        ? `Mate in ${Math.abs(input.mate)}`
        : `Watch out, mate in ${Math.abs(input.mate)}`
      : (() => {
          const formatted = formatEvalScore(input.scoreCp, null);
          if (formatted === '0.0') return 'equal position';
          return formatted.startsWith('+')
            ? `plus ${formatted.slice(1)}`
            : `minus ${formatted.slice(1)}`;
        })();

  if (input.verbosity === 'tactical') {
    const engineTag = input.enginePersona === 'magnus' ? 'Magnus suggests' : 'Play';
    return `${engineTag} ${spokenMove} (${coordHint}), ${evalText}.`;
  }

  // Full Magnus / Coach verbosity
  const coachNote = input.magnusLine?.trim();
  if (coachNote) {
    return `${spokenMove}. ${coachNote}`;
  }
  const openingTag = input.openingName ? ` In the ${input.openingName}.` : '';
  return `${spokenMove}, ${evalText}.${openingTag}`;
}

/**
 * Standardized payload returned by the Meta Wearables DAT SDK companion bridge.
 */
export interface MetaGlassesDatResponse {
  roomCode: string;
  fen: string;
  orientation: 'w' | 'b';
  shouldShowMove: boolean;
  bestMoveSan: string | null;
  bestMoveUci: string | null;
  evalLabel: string;
  spokenCallout: string;
  boardStyle: string;
  timestamp: number;
}

export function buildMetaDatBridgeSample(baseUrl: string, roomCode: string): {
  ingestEndpoint: string;
  pollEndpoint: string;
  wsEndpoint: string;
  sampleRequestJson: string;
} {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const wsBase = cleanBase.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
  const safeCode = /^[A-Z0-9]{4,8}$/.test(roomCode) ? roomCode : 'META26';

  const samplePayload = {
    roomCode: safeCode,
    imageDataUrl: 'data:image/jpeg;base64,<POV_FRAME_FROM_META_DAT_SDK>',
    enginePersona: 'stockfish',
    playerSide: 'w',
    triggerMode: 'opponent_only',
    audioVerbosity: 'short',
  };

  return {
    ingestEndpoint: `${cleanBase}/api/glasses/frame`,
    pollEndpoint: `${cleanBase}/api/glasses/latest/${safeCode}`,
    wsEndpoint: `${wsBase}/ws/ar`,
    sampleRequestJson: JSON.stringify(samplePayload, null, 2),
  };
}
