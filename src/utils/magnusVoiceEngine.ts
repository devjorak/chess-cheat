import {
  MAGNUS_VOICE_CLIPS,
  MagnusVoiceCategory,
  MagnusVoiceClip,
} from '../engine/magnusVoiceBank';
import { BUNDLED_CLIP_SET, BUNDLED_TOKEN_SET } from '../engine/magnusVoiceManifest';
import {
  DEFAULT_MAGNUS_VOICE_SETTINGS,
  MagnusVoiceSettings,
  loadMagnusVoiceSettings,
} from './magnusVoiceSynth';

export interface MagnusAudioSegment {
  id: string;
  url: string;
  gapAfterMs: number;
}

export interface MagnusAudioPlan {
  segments: MagnusAudioSegment[];
  moveTokenIds: string[];
  clipId: string | null;
}

const ACTION_OPENERS = ['play', 'go_with', 'best_move', 'try', 'lock_in'] as const;

const PIECE_TOKEN_MAP: Record<string, string> = {
  N: 'knight',
  B: 'bishop',
  R: 'rook',
  Q: 'queen',
  K: 'king',
  P: 'pawn',
};

const CATEGORY_FALLBACK_ORDER: Record<MagnusVoiceCategory, MagnusVoiceCategory[]> = {
  equal_tension: ['equal_tension', 'opening_setup', 'endgame_grind'],
  opening_setup: ['opening_setup', 'equal_tension'],
  player_blunder: ['player_blunder', 'defending_worse', 'player_mistake'],
  player_mistake: ['player_mistake', 'player_blunder', 'defending_worse', 'equal_tension'],
  opponent_blunder: ['opponent_blunder', 'winning_edge', 'opponent_mistake'],
  opponent_mistake: ['opponent_mistake', 'opponent_blunder', 'winning_edge', 'equal_tension'],
  check_alert: ['check_alert', 'defending_worse', 'mate_danger'],
  winning_edge: ['winning_edge', 'opponent_blunder', 'endgame_grind'],
  defending_worse: ['defending_worse', 'check_alert', 'equal_tension'],
  endgame_grind: ['endgame_grind', 'equal_tension', 'winning_edge'],
  mate_attack: ['mate_attack', 'winning_edge', 'opponent_blunder'],
  mate_danger: ['mate_danger', 'check_alert', 'defending_worse', 'player_blunder'],
};

function stableHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function getMagnusAssetBaseUrl(explicitBase?: string): string {
  if (explicitBase) {
    return explicitBase.endsWith('/') ? explicitBase : `${explicitBase}/`;
  }

  // In browser builds (Vite bundles JS into <base>/assets/*.js), resolving "../"
  // from import.meta.url ALWAYS points to the exact app root directory even when
  // GitHub Pages is visited as /chesslens without a trailing slash!
  if (typeof window !== 'undefined') {
    try {
      const metaUrl = import.meta.url;
      if (metaUrl && metaUrl.includes('/assets/')) {
        const appRoot = new URL('../', metaUrl);
        return appRoot.href;
      }
      const docUrl = new URL(document.baseURI || window.location.href);
      const pathname = docUrl.pathname;
      if (pathname.endsWith('/')) {
        return `${docUrl.origin}${pathname}`;
      }
      // If path has no file extension (e.g. /chesslens on GitHub Pages), treat as directory
      const lastSegment = pathname.split('/').pop() ?? '';
      if (lastSegment && !lastSegment.includes('.')) {
        return `${docUrl.origin}${pathname}/`;
      }
      return new URL('./', docUrl).href;
    } catch {
      // Fall through to BASE_URL
    }
  }

  const raw =
    typeof import.meta !== 'undefined' &&
    typeof (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL === 'string'
      ? (import.meta as { env?: { BASE_URL?: string } }).env!.BASE_URL!
      : './';
  return raw.endsWith('/') ? raw : `${raw}/`;
}

export function buildTokenUrl(tokenId: string, baseUrl?: string): string {
  return `${getMagnusAssetBaseUrl(baseUrl)}magnus-voice/tokens/${tokenId}.mp3`;
}

export function buildClipUrl(clipId: string, baseUrl?: string): string {
  return `${getMagnusAssetBaseUrl(baseUrl)}magnus-voice/clips/${clipId}.mp3`;
}

/**
 * Pure parser: turns ANY legal chess SAN move (e.g. "Nf3", "Bxc6+", "O-O", "e8=Q#", "exd5", "e4")
 * into an ordered list of bundled real Magnus Carlsen Fenrir voice token IDs.
 */
export function parseSanToMagnusTokens(
  san: string | null | undefined,
  options?: {
    toSquare?: string | null;
    includeOpener?: boolean;
    seed?: string;
    availableTokens?: ReadonlySet<string>;
  }
): string[] {
  const available = options?.availableTokens ?? BUNDLED_TOKEN_SET;
  if (!san || !san.trim()) return [];

  const cleaned = san.trim().replace(/[!?]+$/g, '');
  if (!cleaned) return [];

  const tokens: string[] = [];
  const includeOpener = options?.includeOpener !== false;

  if (includeOpener) {
    const openersAvailable = ACTION_OPENERS.filter((id) => available.has(id));
    if (openersAvailable.length > 0) {
      const idx = stableHash(`${cleaned}|${options?.seed ?? ''}`) % openersAvailable.length;
      tokens.push(openersAvailable[idx]);
    }
  }

  const isMate = cleaned.endsWith('#');
  const isCheck = !isMate && cleaned.endsWith('+');
  const body = cleaned.replace(/[+#]+$/g, '');

  // Castling
  if (body === 'O-O-O' || body === '0-0-0') {
    if (available.has('castles_q')) tokens.push('castles_q');
    if (isMate && available.has('checkmate')) tokens.push('checkmate');
    else if (isCheck && available.has('check')) tokens.push('check');
    return tokens;
  }
  if (body === 'O-O' || body === '0-0') {
    if (available.has('castles_k')) tokens.push('castles_k');
    if (isMate && available.has('checkmate')) tokens.push('checkmate');
    else if (isCheck && available.has('check')) tokens.push('check');
    return tokens;
  }

  // Promotion suffix e.g. "=Q"
  let promotionPiece: string | null = null;
  let core = body;
  const promoMatch = core.match(/=([QRBN])$/i);
  if (promoMatch) {
    promotionPiece = promoMatch[1].toUpperCase();
    core = core.slice(0, -2);
  }

  // Piece letter
  const firstChar = core[0];
  const isNamedPiece = firstChar && ['K', 'Q', 'R', 'B', 'N'].includes(firstChar);
  const pieceToken = isNamedPiece ? PIECE_TOKEN_MAP[firstChar] : 'pawn';
  if (pieceToken && available.has(pieceToken)) {
    tokens.push(pieceToken);
  }

  const isCapture = core.includes('x');
  if (isCapture && available.has('takes')) {
    tokens.push('takes');
  } else if (!isCapture && available.has('to')) {
    tokens.push('to');
  }

  // Extract destination square (last two chars matching [a-h][1-8], or fallback toSquare)
  const sqMatch = core.match(/([a-h][1-8])$/i);
  const destSquare = (sqMatch ? sqMatch[1] : options?.toSquare ?? '').toLowerCase();
  if (/^[a-h][1-8]$/.test(destSquare)) {
    const combinedSq = `sq_${destSquare}`;
    if (available.has(combinedSq)) {
      tokens.push(combinedSq);
    } else {
      const fileTok = `file_${destSquare[0]}`;
      const rankTok = `rank_${destSquare[1]}`;
      if (available.has(fileTok)) tokens.push(fileTok);
      if (available.has(rankTok)) tokens.push(rankTok);
    }
  }

  if (promotionPiece) {
    if (available.has('promotes')) tokens.push('promotes');
    const promoTok = PIECE_TOKEN_MAP[promotionPiece];
    if (promoTok && available.has(promoTok)) tokens.push(promoTok);
  }

  if (isMate && available.has('checkmate')) {
    tokens.push('checkmate');
  } else if (isCheck && available.has('check')) {
    tokens.push('check');
  }

  return tokens;
}

/**
 * Picks a guaranteed bundled real Magnus Carlsen (Fenrir) clip for any category,
 * avoiding recently played clips so Magnus stays fresh and varied.
 */
export function pickBundledClipForCategory(
  category: MagnusVoiceCategory,
  options?: {
    preferredClipId?: string | null;
    recentClipIds?: string[];
    seed?: string;
    availableClips?: ReadonlySet<string>;
  }
): MagnusVoiceClip | null {
  const available = options?.availableClips ?? BUNDLED_CLIP_SET;
  if (available.size === 0) return null;

  if (options?.preferredClipId && available.has(options.preferredClipId)) {
    const exact = MAGNUS_VOICE_CLIPS.find((c) => c.id === options.preferredClipId);
    if (exact) return exact;
  }

  const recentSet = new Set(options?.recentClipIds ?? []);
  const order = CATEGORY_FALLBACK_ORDER[category] ?? ['equal_tension'];

  for (const cat of order) {
    const bundledInCat = MAGNUS_VOICE_CLIPS.filter(
      (c) => c.category === cat && available.has(c.id)
    );
    if (bundledInCat.length === 0) continue;

    const fresh = bundledInCat.filter((c) => !recentSet.has(c.id));
    const pool = fresh.length > 0 ? fresh : bundledInCat;
    const idx = stableHash(`${category}|${cat}|${options?.seed ?? ''}|${recentSet.size}`) % pool.length;
    return pool[idx];
  }

  const anyBundled = MAGNUS_VOICE_CLIPS.filter((c) => available.has(c.id));
  if (anyBundled.length === 0) return null;
  const idx = stableHash(`${category}|any|${options?.seed ?? ''}`) % anyBundled.length;
  return anyBundled[idx];
}

/**
 * Builds a complete real Magnus Carlsen audio playback plan:
 * [Move tokens: "Play" + "Knight" + "to" + "F" + "3"] + optional [Mood reaction clip]
 */
export function planMagnusSpeechSequence(params: {
  san?: string | null;
  toSquare?: string | null;
  category: MagnusVoiceCategory;
  preferredClipId?: string | null;
  includeMoveCallout?: boolean;
  includeReactionClip?: boolean;
  recentClipIds?: string[];
  seed?: string;
  baseUrl?: string;
  availableTokens?: ReadonlySet<string>;
  availableClips?: ReadonlySet<string>;
}): MagnusAudioPlan {
  const segments: MagnusAudioSegment[] = [];
  const moveTokenIds =
    params.includeMoveCallout !== false && params.san
      ? parseSanToMagnusTokens(params.san, {
          toSquare: params.toSquare,
          includeOpener: true,
          seed: params.seed,
          availableTokens: params.availableTokens,
        })
      : [];

  for (let i = 0; i < moveTokenIds.length; i++) {
    const tok = moveTokenIds[i];
    const nextTok = moveTokenIds[i + 1];
    // Tighter join between file and rank (e.g. "F" + "3") so coordinates sound fluid
    const isFileToRank = tok.startsWith('file_') && Boolean(nextTok?.startsWith('rank_'));
    const isLastMoveToken = i === moveTokenIds.length - 1;
    segments.push({
      id: tok,
      url: buildTokenUrl(tok, params.baseUrl),
      gapAfterMs: isFileToRank ? 10 : isLastMoveToken ? 220 : 35,
    });
  }

  let clipId: string | null = null;
  if (params.includeReactionClip !== false) {
    const clip = pickBundledClipForCategory(params.category, {
      preferredClipId: params.preferredClipId,
      recentClipIds: params.recentClipIds,
      seed: params.seed,
      availableClips: params.availableClips,
    });
    if (clip) {
      clipId = clip.id;
      segments.push({
        id: clip.id,
        url: buildClipUrl(clip.id, params.baseUrl),
        gapAfterMs: 0,
      });
    }
  }

  return { segments, moveTokenIds, clipId };
}

// ---------- Runtime Web Audio API Gapless Magnus Player ----------

let sharedAudioCtx: AudioContext | null = null;
const decodedBufferCache = new Map<string, AudioBuffer>();
let activeSources: AudioBufferSourceNode[] = [];
let activeHtmlAudio: HTMLAudioElement | null = null;
let playbackSeq = 0;
let endTimer: number | null = null;
const recentPlayedClipIds: string[] = [];

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

export function stopRealMagnusVoice(): void {
  playbackSeq += 1;
  if (endTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(endTimer);
    endTimer = null;
  }
  for (const src of activeSources) {
    try {
      src.stop();
      src.disconnect();
    } catch {
      // Already stopped
    }
  }
  activeSources = [];
  if (activeHtmlAudio) {
    try {
      activeHtmlAudio.pause();
      activeHtmlAudio.currentTime = 0;
    } catch {
      // Ignore
    }
    activeHtmlAudio = null;
  }
}

async function fetchAndDecodeBuffer(ctx: AudioContext, url: string): Promise<AudioBuffer | null> {
  const cached = decodedBufferCache.get(url);
  if (cached) return cached;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const arrayBuf = await res.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(arrayBuf.slice(0));
    decodedBufferCache.set(url, audioBuf);
    return audioBuf;
  } catch {
    return null;
  }
}

export function computeDetuneCents(pitch: number): number {
  const safePitch = Math.min(1.25, Math.max(0.65, pitch || DEFAULT_MAGNUS_VOICE_SETTINGS.pitch));
  // 0.84 is the neutral default for Fenrir (already deep baritone)
  const ratio = safePitch / DEFAULT_MAGNUS_VOICE_SETTINGS.pitch;
  const cents = Math.round(1200 * Math.log2(ratio));
  return Math.max(-400, Math.min(350, cents));
}

export interface RealMagnusPlaybackCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
  onError?: () => void;
}

/**
 * Plays an ordered list of real Magnus Carlsen (Fenrir) MP3 audio segments back-to-back
 * with Web Audio gapless scheduling and pitch/speed tuning.
 */
export async function playMagnusSegments(
  segments: MagnusAudioSegment[],
  settings?: MagnusVoiceSettings,
  callbacks?: RealMagnusPlaybackCallbacks
): Promise<boolean> {
  if (typeof window === 'undefined' || segments.length === 0) return false;

  stopRealMagnusVoice();
  const mySeq = playbackSeq;
  const activeSettings = settings ?? loadMagnusVoiceSettings();
  const rate = Math.min(1.3, Math.max(0.78, activeSettings.rate || 0.97));
  const detune = computeDetuneCents(activeSettings.pitch);

  const ctx = getAudioContext();
  if (ctx) {
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      if (mySeq !== playbackSeq) return false;

      // Decode all segments in parallel (almost instant after first fetch due to cache)
      const decoded = await Promise.all(
        segments.map((seg) => fetchAndDecodeBuffer(ctx, seg.url))
      );
      if (mySeq !== playbackSeq) return false;

      const validPairs = segments
        .map((seg, idx) => ({ seg, buffer: decoded[idx] }))
        .filter((p): p is { seg: MagnusAudioSegment; buffer: AudioBuffer } => Boolean(p.buffer));

      if (validPairs.length === 0) {
        callbacks?.onError?.();
        return false;
      }

      let cursor = ctx.currentTime + 0.02;
      const nodes: AudioBufferSourceNode[] = [];

      for (const { seg, buffer } of validPairs) {
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.playbackRate.value = rate;
        if ('detune' in src && typeof src.detune?.value === 'number') {
          src.detune.value = detune;
        }
        src.connect(ctx.destination);
        src.start(cursor);
        nodes.push(src);

        const effectiveDuration = buffer.duration / rate;
        cursor += effectiveDuration + seg.gapAfterMs / 1000;
      }

      activeSources = nodes;
      callbacks?.onStart?.();

      const totalMs = Math.max(120, Math.round((cursor - ctx.currentTime) * 1000) + 60);
      endTimer = window.setTimeout(() => {
        if (mySeq === playbackSeq) {
          activeSources = [];
          endTimer = null;
          callbacks?.onEnd?.();
        }
      }, totalMs);

      return true;
    } catch {
      if (mySeq !== playbackSeq) return false;
      // Fall through to sequential HTMLAudioElement playback
    }
  }

  // Fallback: sequential <audio> playback (works even if AudioContext decodeAudioData fails)
  try {
    let started = false;
    for (const seg of segments) {
      if (mySeq !== playbackSeq) return false;
      await new Promise<void>((resolve, reject) => {
        const audio = new Audio(seg.url);
        audio.playbackRate = rate;
        activeHtmlAudio = audio;
        audio.onplay = () => {
          if (!started) {
            started = true;
            callbacks?.onStart?.();
          }
        };
        audio.onended = () => resolve();
        audio.onerror = () => reject(new Error('Audio element error'));
        audio.play().catch(reject);
      });
    }
    if (mySeq === playbackSeq) {
      activeHtmlAudio = null;
      callbacks?.onEnd?.();
    }
    return started;
  } catch {
    if (mySeq === playbackSeq) {
      activeHtmlAudio = null;
      callbacks?.onError?.();
    }
    return false;
  }
}

/**
 * High-level helper used across Analysis Board, Live AR, Phone AR, and Ray-Ban Meta Glasses:
 * ALWAYS speaks the chess move + optional Magnus coaching clip in real Magnus Carlsen (Fenrir) voice.
 */
export async function speakMagnusMoveReal(params: {
  san?: string | null;
  toSquare?: string | null;
  category: MagnusVoiceCategory;
  preferredClipId?: string | null;
  includeMoveCallout?: boolean;
  includeReactionClip?: boolean;
  seed?: string;
  settings?: MagnusVoiceSettings;
  callbacks?: RealMagnusPlaybackCallbacks;
}): Promise<{ played: boolean; clipId: string | null }> {
  const plan = planMagnusSpeechSequence({
    san: params.san,
    toSquare: params.toSquare,
    category: params.category,
    preferredClipId: params.preferredClipId,
    includeMoveCallout: params.includeMoveCallout,
    includeReactionClip: params.includeReactionClip,
    recentClipIds: recentPlayedClipIds,
    seed: params.seed,
  });

  if (plan.segments.length === 0) {
    return { played: false, clipId: null };
  }

  if (plan.clipId) {
    const idx = recentPlayedClipIds.indexOf(plan.clipId);
    if (idx >= 0) recentPlayedClipIds.splice(idx, 1);
    recentPlayedClipIds.push(plan.clipId);
    if (recentPlayedClipIds.length > 10) recentPlayedClipIds.shift();
  }

  const played = await playMagnusSegments(plan.segments, params.settings, params.callbacks);
  return { played, clipId: plan.clipId };
}

/**
 * Plays a single bundled real Magnus clip directly from static assets (works 100% on GitHub Pages).
 */
export async function playBundledMagnusClip(
  clipId: string,
  settings?: MagnusVoiceSettings,
  callbacks?: RealMagnusPlaybackCallbacks
): Promise<boolean> {
  if (!BUNDLED_CLIP_SET.has(clipId)) return false;
  return playMagnusSegments(
    [{ id: clipId, url: buildClipUrl(clipId), gapAfterMs: 0 }],
    settings,
    callbacks
  );
}
