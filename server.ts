import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  extractJsonObject,
  normalizeAndValidateFen,
  validateBoardScanPayload,
  visualGridToFen,
} from './src/engine/fenParser.ts';
import { MAGNUS_VOICE_CLIPS, getMagnusClipById } from './src/engine/magnusVoiceBank.ts';
import { DEFAULT_BOARD_CORNERS, sanitizeBoardCorners } from './src/engine/arHomography.ts';
import { analyzeBothEnginesFast } from './src/engine/magnusEngine.ts';
import { formatEvalScore } from './src/engine/chessEngine.ts';
import { evaluateArSuggestionGate } from './src/engine/arTurnTracker.ts';
import { formatGlassesCallout, GlassesAudioVerbosity } from './src/engine/glassesAudio.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const VOICE_CACHE_DIR = path.resolve(__dirname, 'data', 'magnus-voices');
const inFlightVoiceClips = new Map<string, Promise<Buffer>>();

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

let cachedAi: GoogleGenAI | null = null;
let cachedTtsAi: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAi;
}

// speechMetadata and speechConfig require v1beta on @google/genai 3.x
function getGeminiTtsClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedTtsAi) {
    cachedTtsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedTtsAi;
}

function cleanShortString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function isRetryableGeminiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('500') ||
    msg.includes('INTERNAL')
  );
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Invokes Gemini with exponential backoff. Retries gemini-4-hydrogen before falling back
 * to gemini-3.1-flash-lite so high-precision tasks stay on gemini-4-hydrogen whenever possible.
 */
async function generateContentWithFallback(
  ai: GoogleGenAI,
  request: {
    contents: Parameters<GoogleGenAI['models']['generateContent']>[0]['contents'];
    config: Parameters<GoogleGenAI['models']['generateContent']>[0]['config'];
    preferPrimaryRetries?: boolean;
  }
) {
  const attempts: Array<{ model: string; delayMs: number }> = request.preferPrimaryRetries
    ? [
        { model: 'gemini-4-hydrogen', delayMs: 0 },
        { model: 'gemini-4-hydrogen', delayMs: 850 },
        { model: 'gemini-3.1-flash-lite', delayMs: 600 },
      ]
    : [
        { model: 'gemini-4-hydrogen', delayMs: 0 },
        { model: 'gemini-3.1-flash-lite', delayMs: 400 },
        { model: 'gemini-3.1-flash-lite', delayMs: 1100 },
      ];

  let lastErr: unknown;
  for (let i = 0; i < attempts.length; i++) {
    const { model, delayMs } = attempts[i];
    if (delayMs > 0) await sleep(delayMs);
    try {
      return await ai.models.generateContent({
        model,
        contents: request.contents,
        config: request.config,
      });
    } catch (err) {
      lastErr = err;
      if (!isRetryableGeminiError(err)) {
        throw err;
      }
    }
  }
  throw lastErr;
}

async function startServer() {
  const app = express();

  app.use(express.json({ limit: '16mb' }));

  // Allow GitHub Pages or configured self-hosted frontend origins to reach this API safely
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    const configuredOrigin = process.env.ALLOWED_ORIGIN?.trim();
    if (origin) {
      let allowed = false;
      try {
        const parsed = new URL(origin);
        const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
        const isGitHubPages = parsed.protocol === 'https:' && parsed.hostname.endsWith('.github.io');
        const matchesEnv = Boolean(configuredOrigin && origin === configuredOrigin);
        allowed = isLocal || isGitHubPages || matchesEnv;
      } catch {
        allowed = false;
      }
      if (allowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      }
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      visionConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      wsRelay: true,
      glassesBridge: true,
    });
  });

  app.post('/api/scan-board', async (req, res) => {
    const validation = validateBoardScanPayload(req.body);
    if (!validation.valid || !validation.mimeType || !validation.base64Data) {
      res.status(400).json({ error: validation.error ?? 'Invalid screenshot upload.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Vision scanner is unavailable because GEMINI_API_KEY is not configured in Settings > Secrets.',
      });
      return;
    }

    const orientationInstruction =
      validation.orientationHint === 'w'
        ? 'The user confirmed White is at the bottom of the board (top row is Rank 8, bottom row is Rank 1, left-to-right is a-h). Set orientation="w".'
        : validation.orientationHint === 'b'
          ? 'The user confirmed Black is at the bottom of the board (top row is Rank 1, bottom row is Rank 8, left-to-right is h-a). Set orientation="b".'
          : 'Auto-detect orientation from edge rank/file labels (if "8" is top-left and "1" is bottom-left -> orientation="w"; if "1" is top-left and "8" is bottom-left -> orientation="b"). If labels are absent, check which side has White pieces on the bottom two rows.';

    const turnInstruction =
      validation.turnHint === 'w'
        ? 'Set turn="w".'
        : validation.turnHint === 'b'
          ? 'Set turn="b".'
          : 'Infer active side to move from any last-move highlight (if a White piece just moved onto a highlighted square, it is Black to move "b"; if a Black piece just moved, it is White to move "w") or active clock/label; otherwise default to "w".';

    const promptText = [
      'You are performing a square-by-square computer vision audit of an 8x8 chessboard in this image (which may be a cropped chessboard OR a full desktop/mobile screenshot with UI chrome around it).',
      '',
      'CRITICAL ACCURACY RULES — FOLLOW EVERY RULE STRICTLY:',
      '1. LOCATE THE 8x8 GRID: Find the exact 8 rows x 8 columns of the chessboard. Ignore browser toolbars, evaluation bars, sidebars, move lists, and clocks.',
      '2. READ STRICTLY VISUALLY (NO MENTAL ROTATION!): Output `visualRows` as an array of EXACTLY 8 strings, from the TOP visual row of the chessboard (index 0) down to the BOTTOM visual row (index 7). Each row MUST contain EXACTLY 8 space-separated tokens from LEFT column (col 0) to RIGHT column (col 7).',
      '   - Use `.` for an empty square.',
      '   - Use UPPERCASE `P N B R Q K` for WHITE pieces (light/white/ivory interior fill, even when standing on a dark green/brown square or yellow highlighted square!).',
      '   - Use lowercase `p n b r q k` for BLACK pieces (dark/black/charcoal interior fill, even when standing on a light cream square or yellow highlighted square!).',
      '3. DOUBLE-CHECK PIECE COLOR vs SQUARE COLOR (MOST IMPORTANT!): Never confuse a dark-colored square for a Black piece, and NEVER skip a White piece standing on a LIGHT cream/beige square (e.g., a White pawn on e4 or d5 has a light fill with a thin dark outline — look closely for the black piece outline on every light square!). Likewise, never miss a Black piece on a dark green/brown square — check every dark square for a black piece silhouette!',
      '4. IGNORE OVERLAY ARROWS & HIGHLIGHTS: If colored arrows, numbered circles, dots, or yellow last-move square highlights overlap a square, look THROUGH them at the chess piece standing on that square! Do NOT skip a piece just because an arrow or highlight overlaps it.',
      '5. OUTER GRID RULERS: If the image has Row 1..8 / Col 1..8 ruler labels drawn along the outside margin, use those exact row & column guides to map each square.',
      '6. DISTINGUISH PIECE SHAPES CAREFULLY: King has a cross on top (`K`/`k`), Queen has a multi-pointed crown (`Q`/`q`), Bishop has a mitre slit/point (`B`/`b`), Knight is a horse head (`N`/`n`), Rook has a flat crenellated castle top (`R`/`r`), Pawn is a small round head (`P`/`p`).',
      `7. ORIENTATION: ${orientationInstruction}`,
      `8. TURN: ${turnInstruction}`,
      '9. SELF-CHECK BEFORE ANSWERING: Verify EVERY row has EXACTLY 8 space-separated tokens, verify every central square (rows 4 and 5, cols 3-6) has not missed a white-on-light pawn, and verify there is exactly one `K` and one `k`.',
    ].join('\n');

    try {
      const response = await generateContentWithFallback(ai, {
        preferPrimaryRetries: true,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: validation.mimeType,
                data: validation.base64Data,
              },
            },
            { text: promptText },
          ],
        },
        config: {
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.MEDIUM,
          },
          systemInstruction:
            'You are a world-class chess board OCR specialist. You NEVER drop pieces, NEVER swap White/Black piece colors, and ALWAYS inspect every single square of the 8x8 grid row by row from top to bottom and left to right before returning strict JSON.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              detected: {
                type: Type.BOOLEAN,
                description: 'True if an 8x8 chessboard is visible anywhere in the image.',
              },
              orientation: {
                type: Type.STRING,
                description: 'Which color is at the bottom of the screenshot: "w" or "b".',
              },
              turn: {
                type: Type.STRING,
                description: 'Active side to move: "w" or "b".',
              },
              visualRows: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description:
                  'EXACTLY 8 strings from TOP visual row to BOTTOM visual row of the chessboard. Each string has EXACTLY 8 space-separated tokens left-to-right: "." for empty, UPPERCASE P/N/B/R/Q/K for White pieces, lowercase p/n/b/r/q/k for Black pieces. Example: "r . b q k b n r".',
              },
              fen: {
                type: Type.STRING,
                description: 'Backup standard 6-field FEN string matching visualRows.',
              },
              confidence: {
                type: Type.STRING,
                description: 'Recognition confidence: "high", "medium", or "low".',
              },
              summary: {
                type: Type.STRING,
                description: 'Brief 1-sentence description of the scanned position.',
              },
              suggestedTitle: {
                type: Type.STRING,
                description: 'Short 2-5 word title for this chess position.',
              },
            },
            required: [
              'detected',
              'orientation',
              'turn',
              'visualRows',
              'fen',
              'confidence',
              'summary',
              'suggestedTitle',
            ],
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'Vision model returned an empty response. Please retry.' });
        return;
      }

      const parsed = extractJsonObject(rawText);
      if (!parsed) {
        res.status(502).json({ error: 'Could not parse vision scanner output. Please try a clearer screenshot.' });
        return;
      }

      if (parsed.detected === false) {
        res.status(422).json({
          error:
            typeof parsed.summary === 'string' && parsed.summary.trim()
              ? parsed.summary
              : 'No clear chessboard was detected in this screenshot. Use Crop Board to frame the 8x8 squares and try again.',
        });
        return;
      }

      const orientation: 'w' | 'b' =
        validation.orientationHint === 'w' || validation.orientationHint === 'b'
          ? validation.orientationHint
          : parsed.orientation === 'b'
            ? 'b'
            : 'w';

      const turn: 'w' | 'b' =
        validation.turnHint === 'w' || validation.turnHint === 'b'
          ? validation.turnHint
          : parsed.turn === 'b'
            ? 'b'
            : 'w';

      // Prefer deterministic 8x8 visual grid reconstruction; fall back to raw FEN only if visualRows is malformed
      let normalized = visualGridToFen(parsed.visualRows, orientation, turn);
      if (!normalized.valid || !normalized.fen) {
        const rawFen = typeof parsed.fen === 'string' ? parsed.fen : '';
        normalized = normalizeAndValidateFen(rawFen, turn);
      }

      if (!normalized.valid || !normalized.fen) {
        res.status(422).json({
          error: `Detected board could not be validated (${normalized.error ?? 'invalid board grid'}). Try clicking Crop Board to frame the exact 8x8 squares.`,
        });
        return;
      }

      const fenParts = normalized.fen.split(' ');
      if (validation.turnHint === 'w' || validation.turnHint === 'b') {
        fenParts[1] = validation.turnHint;
      }
      const finalFen = fenParts.join(' ');

      const confidence =
        parsed.confidence === 'high' || parsed.confidence === 'medium' || parsed.confidence === 'low'
          ? parsed.confidence
          : 'medium';

      res.json({
        detected: true,
        fen: finalFen,
        orientation,
        turn: fenParts[1] === 'b' ? 'b' : 'w',
        pieceCount: normalized.pieceCount ?? 0,
        confidence,
        summary:
          typeof parsed.summary === 'string' && parsed.summary.trim()
            ? parsed.summary.trim()
            : 'Position extracted from screenshot.',
        suggestedTitle:
          typeof parsed.suggestedTitle === 'string' && parsed.suggestedTitle.trim()
            ? parsed.suggestedTitle.trim().slice(0, 60)
            : 'Scanned Position',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected server error while scanning screenshot.';
      const status =
        msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')
          ? 429
          : msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand')
            ? 503
            : msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY')
              ? 403
              : 500;
      res.status(status).json({
        error:
          status === 429
            ? 'Vision API quota limit reached. Check Settings > Secrets or retry in a moment.'
            : status === 503
              ? 'Vision service is temporarily busy. Please click Re-scan in a moment.'
              : status === 403
                ? 'Vision API key was rejected. Verify your API key in Settings > Secrets.'
                : `Could not scan screenshot: ${msg}`,
      });
    }
  });

  app.post('/api/magnus-coach', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawFen = cleanShortString(body.fen, 140);
    const fenCheck = normalizeAndValidateFen(rawFen);
    if (!fenCheck.valid || !fenCheck.fen) {
      res.status(400).json({ error: 'Invalid chess position provided for Magnus commentary.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Magnus Carlsen AI is unavailable because GEMINI_API_KEY is not configured in Settings > Secrets.',
      });
      return;
    }

    const openingName = cleanShortString(body.openingName, 80) || 'Active position';
    const gamePhase = cleanShortString(body.gamePhase, 30) || 'Middlegame';
    const playerSide = body.playerSide === 'b' ? 'Black' : 'White';
    const activeTurn = body.activeTurn === 'b' ? 'Black' : 'White';
    const evalLabel = cleanShortString(body.evalLabel, 20) || '0.0';
    const emotionLabel = cleanShortString(body.emotionLabel, 60) || 'Patient & Calculating';
    const lastMoveSan = cleanShortString(body.lastMoveSan, 20);
    const lastMoveVerdict = cleanShortString(body.lastMoveVerdict, 20);
    const missedBestSan = cleanShortString(body.missedBestSan, 20);
    const userQuestion = cleanShortString(body.userQuestion, 280);

    const historySan = Array.isArray(body.historySan)
      ? body.historySan
          .filter((item): item is string => typeof item === 'string')
          .slice(-24)
          .map((s) => s.trim().slice(0, 14))
          .join(' ')
      : '';

    const recommendedMoves = Array.isArray(body.recommendedMoves)
      ? body.recommendedMoves
          .filter((item): item is string => typeof item === 'string')
          .slice(0, 3)
          .map((s) => s.trim().slice(0, 40))
          .join(', ')
      : '';

    const detectedProblems = Array.isArray(body.detectedProblems)
      ? body.detectedProblems
          .filter((item): item is string => typeof item === 'string')
          .slice(0, 4)
          .map((s) => s.trim().slice(0, 140))
      : [];

    const contextLines = [
      `Board FEN: ${fenCheck.fen}`,
      `Opening / Phase: ${openingName} (${gamePhase})`,
      `Player plays: ${playerSide}. Current turn: ${activeTurn} to move.`,
      `Evaluation (White POV): ${evalLabel}`,
      `Current human mood: ${emotionLabel}`,
      historySan ? `Recent moves played: ${historySan}` : 'Recent moves: none yet (loaded position).',
      lastMoveSan
        ? `Last move played: ${lastMoveSan} (verdict: ${lastMoveVerdict || 'normal'}${missedBestSan ? `, better was ${missedBestSan}` : ''})`
        : '',
      recommendedMoves ? `Magnus engine top practical moves right now: ${recommendedMoves}` : '',
      detectedProblems.length > 0
        ? `Concrete tactical/positional problems already spotted: ${detectedProblems.join(' | ')}`
        : '',
      userQuestion ? `The player specifically asks you: "${userQuestion}"` : '',
    ].filter(Boolean);

    try {
      const response = await generateContentWithFallback(ai, {
        contents: contextLines.join('\n'),
        config: {
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
          systemInstruction: [
            'You are Magnus Carlsen acting as a candid, emotional, deeply human chess coach talking directly to the player.',
            'Speak like a real grandmaster — blunt when a move is sloppy, dryly amused or excited when the opponent slips, calm and clinical when squeezing an edge.',
            'Always explain clearly WHAT IS WRONG or what practical problems exist in the position (weak squares, hanging pieces, wasted tempo, king safety, or why the last move hurt), and explain the human idea behind the best move rather than reciting cold engine lines.',
            'Keep spokenFeedback to 2-3 natural spoken sentences (under 55 words) so it sounds crisp and punchy when read aloud via voice.',
            'Return strict JSON matching the schema.',
          ].join(' '),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              mood: {
                type: Type.STRING,
                description: 'Short 2-4 word human emotional state (e.g., "Blunt & Annoyed", "Dryly Confident", "Sensing Blood").',
              },
              spokenFeedback: {
                type: Type.STRING,
                description: '2-3 natural conversational sentences in Magnus Carlsen style explaining what is wrong and what to do.',
              },
              problems: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: '1 to 3 concrete, plain-English problems or mistakes in the current board.',
              },
              practicalTip: {
                type: Type.STRING,
                description: 'One short actionable human tip for the next move.',
              },
            },
            required: ['mood', 'spokenFeedback', 'problems', 'practicalTip'],
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'Magnus AI returned an empty response. Please try again.' });
        return;
      }

      const parsed = extractJsonObject(rawText);
      if (!parsed) {
        res.status(502).json({ error: 'Could not parse Magnus AI coaching response.' });
        return;
      }

      const problems = Array.isArray(parsed.problems)
        ? parsed.problems
            .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
            .slice(0, 3)
            .map((p) => p.trim())
        : [];

      res.json({
        mood: cleanShortString(parsed.mood, 48) || emotionLabel,
        spokenFeedback:
          cleanShortString(parsed.spokenFeedback, 600) ||
          'Keep your pieces active and watch out for loose squares before pushing pawns.',
        problems,
        practicalTip:
          cleanShortString(parsed.practicalTip, 180) ||
          'Improve your least active piece and keep the pressure on.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected error calling Magnus AI coach.';
      const status =
        msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')
          ? 429
          : msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand')
            ? 503
            : msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY')
              ? 403
              : 500;
      res.status(status).json({
        error:
          status === 429
            ? 'AI coaching quota limit reached. Check Settings > Secrets or retry shortly.'
            : status === 503
              ? 'Magnus AI is temporarily busy. Please try again in a moment.'
              : status === 403
                ? 'API key was rejected. Verify your key in Settings > Secrets.'
                : `Magnus AI could not respond: ${msg}`,
      });
    }
  });

  const TTS_MODELS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'] as const;

  async function synthesizeFenrirWav(
    ttsAi: GoogleGenAI,
    text: string,
    voiceStyle: string
  ): Promise<Buffer> {
    let lastErr: unknown = null;
    for (const model of TTS_MODELS) {
      try {
        const response = await ttsAi.models.generateContent({
          model,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text,
                  speechMetadata: {
                    style: voiceStyle,
                  },
                },
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: 'Fenrir' },
              },
            },
          },
        });

        const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        if (base64Audio) {
          return Buffer.from(base64Audio, 'base64');
        }
        lastErr = new Error('Voice model returned no audio data.');
      } catch (err) {
        lastErr = err;
        if (!isRetryableGeminiError(err)) {
          throw err;
        }
      }
    }
    throw lastErr ?? new Error('Voice generation failed.');
  }

  app.post('/api/magnus-speak', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const text = cleanShortString(body.text, 700);
    const emotion = cleanShortString(body.emotion, 60);

    if (!text) {
      res.status(400).json({ error: 'Text is required for Magnus voice playback.' });
      return;
    }

    const cacheHash = crypto
      .createHash('sha256')
      .update(`fenrir|${emotion.toLowerCase()}|${text}`)
      .digest('hex')
      .slice(0, 24);
    const cachedFilePath = path.resolve(VOICE_CACHE_DIR, `phrase_${cacheHash}.wav`);

    try {
      const cached = await fs.readFile(cachedFilePath);
      if (cached.length > 44) {
        res.json({
          audioBase64: cached.toString('base64'),
          mimeType: 'audio/wav',
          cached: true,
        });
        return;
      }
    } catch {
      // Cache miss
    }

    const ttsAi = getGeminiTtsClient();
    if (!ttsAi) {
      res.status(503).json({
        error:
          'Magnus voice is unavailable because GEMINI_API_KEY is not configured in Settings > Secrets.',
      });
      return;
    }

    const voiceStyle = emotion
      ? `Calm, candid Scandinavian male chess grandmaster sounding ${emotion.toLowerCase()}, natural human pacing`
      : 'Calm, dryly confident Scandinavian male chess grandmaster with natural human pacing';

    try {
      const wavBuffer = await synthesizeFenrirWav(ttsAi, text, voiceStyle);
      try {
        await fs.mkdir(VOICE_CACHE_DIR, { recursive: true });
        const tmpPath = `${cachedFilePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
        await fs.writeFile(tmpPath, wavBuffer);
        await fs.rename(tmpPath, cachedFilePath);
      } catch {
        // Ignore disk cache write errors
      }

      res.json({
        audioBase64: wavBuffer.toString('base64'),
        mimeType: 'audio/wav',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected voice generation error.';
      const status =
        msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')
          ? 429
          : msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY')
            ? 403
            : 500;
      res.status(status).json({
        error:
          status === 429
            ? 'Voice quota limit reached. Retry in a moment.'
            : status === 403
              ? 'API key was rejected for voice playback. Check Settings > Secrets.'
              : `Could not generate Magnus voice: ${msg}`,
      });
    }
  });

  // Pre-made Magnus Voice Bank status (lists which pre-made WAV clips are already cached on disk)
  app.get('/api/magnus-voice-bank', async (_req, res) => {
    try {
      await fs.mkdir(VOICE_CACHE_DIR, { recursive: true });
      const files = await fs.readdir(VOICE_CACHE_DIR);
      const cachedIds = files
        .filter((f) => f.endsWith('.wav'))
        .map((f) => f.slice(0, -4))
        .filter((id) => Boolean(getMagnusClipById(id)));
      res.json({
        totalClips: MAGNUS_VOICE_CLIPS.length,
        cachedIds,
      });
    } catch {
      res.json({
        totalClips: MAGNUS_VOICE_CLIPS.length,
        cachedIds: [],
      });
    }
  });

  // Serves a pre-made Magnus Carlsen WAV voice clip by allowlisted clipId.
  // Permanently caches generated Gemini TTS audio to disk so repeat plays are instant & zero-quota.
  app.get('/api/magnus-voice-clip/:clipId', async (req, res) => {
    const rawId = typeof req.params.clipId === 'string' ? req.params.clipId.trim() : '';
    const clip = getMagnusClipById(rawId);
    if (!clip) {
      res.status(404).json({ error: 'Unknown Magnus voice clip ID.' });
      return;
    }

    const filePath = path.resolve(VOICE_CACHE_DIR, `${clip.id}.wav`);
    if (!filePath.startsWith(VOICE_CACHE_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid voice clip path.' });
      return;
    }

    try {
      const existing = await fs.readFile(filePath);
      if (existing.length > 44) {
        res.setHeader('Content-Type', 'audio/wav');
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        res.setHeader('X-Voice-Cache', 'hit');
        res.send(existing);
        return;
      }
    } catch {
      // Cache miss — generate once and cache on disk
    }

    const ttsAi = getGeminiTtsClient();
    if (!ttsAi) {
      res.status(503).json({
        error: 'Magnus voice is unavailable because GEMINI_API_KEY is not configured.',
      });
      return;
    }

    try {
      let pending = inFlightVoiceClips.get(clip.id);
      if (!pending) {
        pending = (async () => {
          const voiceStyle = `Calm, candid Norwegian male chess grandmaster sounding ${clip.emotion.toLowerCase()}, crisp natural pacing`;
          const wavBuffer = await synthesizeFenrirWav(ttsAi, clip.text, voiceStyle);
          await fs.mkdir(VOICE_CACHE_DIR, { recursive: true });
          const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
          await fs.writeFile(tmpPath, wavBuffer);
          await fs.rename(tmpPath, filePath);
          return wavBuffer;
        })();
        inFlightVoiceClips.set(clip.id, pending);
      }

      let wavBuffer: Buffer;
      try {
        wavBuffer = await pending;
      } finally {
        if (inFlightVoiceClips.get(clip.id) === pending) {
          inFlightVoiceClips.delete(clip.id);
        }
      }

      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('X-Voice-Cache', 'miss');
      res.send(wavBuffer);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected voice generation error.';
      const status =
        msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')
          ? 429
          : msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY')
            ? 403
            : 500;
      res.status(status).json({
        error:
          status === 429
            ? 'Voice quota briefly reached.'
            : `Could not synthesize Magnus clip: ${msg}`,
      });
    }
  });

  // Universal Live AR Board Scanner — recognizes ANY physical 3D or digital 2D chessboard,
  // identifies its appearance/material/lighting, and returns 4 normalized board corners for AR projection.
  app.post('/api/ar-scan-board', async (req, res) => {
    const validation = validateBoardScanPayload(req.body);
    if (!validation.valid || !validation.mimeType || !validation.base64Data) {
      res.status(400).json({ error: validation.error ?? 'Invalid AR camera frame.' });
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'AR Vision scanner is unavailable because GEMINI_API_KEY is not configured in Settings > Secrets.',
      });
      return;
    }

    const orientationInstruction =
      validation.orientationHint === 'w'
        ? 'The player confirmed White is at the bottom nearest the camera (orientation="w").'
        : validation.orientationHint === 'b'
          ? 'The player confirmed Black is at the bottom nearest the camera (orientation="b").'
          : 'Auto-detect orientation: if White pieces start/sit near the bottom edge closest to the camera -> "w", if Black pieces sit near the bottom edge -> "b".';

    const promptText = [
      'You are a universal Augmented Reality (AR) chessboard computer-vision engine inspecting a live phone or laptop camera frame.',
      'The chessboard may be ANY type of physical OR digital board: wooden Staunton 3D board, plastic vinyl tournament roll-up mat, marble/stone set, glass/metal novelty set, travel magnetic board, OR a 2D/3D screen (Chess.com, Lichess, tablet, laptop) filmed at ANY angle or perspective.',
      '',
      'PERFORM THESE 4 TASKS WITH EXTREME PRECISION:',
      '1. IDENTIFY BOARD APPEARANCE: Classify what the chessboard looks like (boardType: "physical" or "digital", style name like "Physical Staunton Wood", "Club Vinyl Mat", "Marble 3D Set", "Chess.com Emerald 2D", squarePalette, pieceStyle, camera angle, and lighting quality).',
      '2. LOCATE THE 4 EXACT BOARD CORNERS (outer edges of the 8x8 playing grid, excluding wooden borders/clocks): Return normalized coordinates in [0.0, 1.0] (x=0 left, x=1 right, y=0 top, y=1 bottom) for topLeft, topRight, bottomRight, bottomLeft.',
      '3. READ EVERY SQUARE ON THE 8x8 GRID STRICTLY VISUALLY (NO MENTAL ROTATION): Output `visualRows` as EXACTLY 8 strings from the TOP visual row (farthest from camera, index 0) down to the BOTTOM visual row (closest to camera, index 7). Each row MUST have EXACTLY 8 space-separated tokens left-to-right: "." empty, UPPERCASE P/N/B/R/Q/K for White/light pieces, lowercase p/n/b/r/q/k for Black/dark pieces.',
      '   - For angled 3D physical pieces: map each piece to the square where its BASE stands, NOT where its tall top overlaps the square behind it!',
      '   - Never drop light/white pieces on light squares or dark/black pieces on dark squares.',
      `4. ORIENTATION: ${orientationInstruction}`,
      '   - Verify every row has 8 tokens and there is exactly one K and one k.',
    ].join('\n');

    try {
      const response = await generateContentWithFallback(ai, {
        preferPrimaryRetries: true,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: validation.mimeType,
                data: validation.base64Data,
              },
            },
            { text: promptText },
          ],
        },
        config: {
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.MEDIUM,
          },
          systemInstruction:
            'You are a precision AR chessboard tracker that recognizes every physical and digital chessboard style, locates the exact 4 corners of the 8x8 grid in perspective, and outputs strict JSON with all 64 squares.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              detected: { type: Type.BOOLEAN },
              orientation: { type: Type.STRING },
              turn: { type: Type.STRING },
              visualRows: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              fen: { type: Type.STRING },
              confidence: { type: Type.STRING },
              summary: { type: Type.STRING },
              boardCorners: {
                type: Type.OBJECT,
                properties: {
                  topLeft: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                  topRight: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                  bottomRight: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                  bottomLeft: { type: Type.ARRAY, items: { type: Type.NUMBER } },
                },
                required: ['topLeft', 'topRight', 'bottomRight', 'bottomLeft'],
              },
              boardAppearance: {
                type: Type.OBJECT,
                properties: {
                  style: { type: Type.STRING },
                  boardType: { type: Type.STRING },
                  squarePalette: { type: Type.STRING },
                  pieceStyle: { type: Type.STRING },
                  angle: { type: Type.STRING },
                  lighting: { type: Type.STRING },
                },
                required: ['style', 'boardType', 'squarePalette', 'pieceStyle', 'angle', 'lighting'],
              },
            },
            required: [
              'detected',
              'orientation',
              'turn',
              'visualRows',
              'fen',
              'confidence',
              'summary',
              'boardCorners',
              'boardAppearance',
            ],
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      const parsed = extractJsonObject(rawText);
      if (!parsed) {
        res.status(502).json({ error: 'Could not parse AR board scan response.' });
        return;
      }

      if (parsed.detected === false) {
        res.status(422).json({
          error:
            typeof parsed.summary === 'string' && parsed.summary.trim()
              ? parsed.summary
              : 'No chessboard spotted in the camera frame yet. Point the camera clearly at all 4 board corners.',
        });
        return;
      }

      const orientation: 'w' | 'b' =
        validation.orientationHint === 'w' || validation.orientationHint === 'b'
          ? validation.orientationHint
          : parsed.orientation === 'b'
            ? 'b'
            : 'w';

      const turn: 'w' | 'b' =
        validation.turnHint === 'w' || validation.turnHint === 'b'
          ? validation.turnHint
          : parsed.turn === 'b'
            ? 'b'
            : 'w';

      let normalized = visualGridToFen(parsed.visualRows, orientation, turn);
      if (!normalized.valid || !normalized.fen) {
        normalized = normalizeAndValidateFen(typeof parsed.fen === 'string' ? parsed.fen : '', turn);
      }

      if (!normalized.valid || !normalized.fen) {
        res.status(422).json({
          error: `Board seen, but piece grid was ambiguous (${normalized.error ?? 'try steadier angle'}).`,
        });
        return;
      }

      const corners = sanitizeBoardCorners(parsed.boardCorners) ?? DEFAULT_BOARD_CORNERS;
      const rawApp = (parsed.boardAppearance ?? {}) as Record<string, unknown>;
      const boardAppearance = {
        style: cleanShortString(rawApp.style, 48) || 'Detected Chessboard',
        boardType: rawApp.boardType === 'digital' ? 'digital' : 'physical',
        squarePalette: cleanShortString(rawApp.squarePalette, 40) || 'Classic Contrast',
        pieceStyle: cleanShortString(rawApp.pieceStyle, 40) || 'Staunton',
        angle: cleanShortString(rawApp.angle, 32) || 'Perspective',
        lighting: cleanShortString(rawApp.lighting, 32) || 'Balanced',
      };

      res.json({
        detected: true,
        fen: normalized.fen,
        orientation,
        turn: normalized.fen.split(' ')[1] === 'b' ? 'b' : 'w',
        pieceCount: normalized.pieceCount ?? 0,
        confidence:
          parsed.confidence === 'high' || parsed.confidence === 'medium' || parsed.confidence === 'low'
            ? parsed.confidence
            : 'medium',
        summary: cleanShortString(parsed.summary, 180) || 'Board locked for AR projection.',
        boardCorners: corners,
        boardAppearance,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected AR scan error.';
      const status =
        msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')
          ? 429
          : msg.includes('503') || msg.includes('UNAVAILABLE')
            ? 503
            : msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY')
              ? 403
              : 500;
      res.status(status).json({
        error:
          status === 429
            ? 'AR Vision quota reached. Wait a few seconds before scanning again.'
            : `AR scan failed: ${msg}`,
      });
    }
  });

  // Create a cryptographically random Phone / Ray-Ban Meta / Laptop AR pairing room
  interface ArRoomClient {
    ws: WebSocket;
    role: 'laptop' | 'phone' | 'glasses';
  }
  interface ArRoomState {
    code: string;
    clients: Set<ArRoomClient>;
    lastState: Record<string, unknown> | null;
    lastFrame: string | null;
    updatedAt: number;
  }

  const arRooms = new Map<string, ArRoomState>();
  const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  function generateRoomCode(): string {
    const bytes = crypto.randomBytes(6);
    let out = '';
    for (let i = 0; i < 6; i++) {
      out += ROOM_CODE_ALPHABET[bytes[i] % ROOM_CODE_ALPHABET.length];
    }
    return out;
  }

  function pruneStaleRooms() {
    const cutoff = Date.now() - 15 * 60 * 1000;
    for (const [code, room] of arRooms.entries()) {
      if (room.clients.size === 0 && room.updatedAt < cutoff) {
        arRooms.delete(code);
      }
    }
    if (arRooms.size > 64) {
      const oldest = [...arRooms.values()].sort((a, b) => a.updatedAt - b.updatedAt);
      while (arRooms.size > 64 && oldest.length > 0) {
        const drop = oldest.shift();
        if (drop && drop.clients.size === 0) {
          arRooms.delete(drop.code);
        }
      }
    }
  }

  function broadcastRoom(room: ArRoomState, payload: unknown, excludeWs?: WebSocket) {
    const serialized = JSON.stringify(payload);
    for (const client of room.clients) {
      if (client.ws === excludeWs) continue;
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(serialized);
      }
    }
  }

  function sendRoomPresence(room: ArRoomState) {
    let laptopCount = 0;
    let phoneCount = 0;
    let glassesCount = 0;
    for (const c of room.clients) {
      if (c.role === 'laptop') laptopCount++;
      if (c.role === 'phone') phoneCount++;
      if (c.role === 'glasses') glassesCount++;
    }
    broadcastRoom(room, {
      type: 'presence',
      roomCode: room.code,
      laptopConnected: laptopCount > 0,
      phoneConnected: phoneCount > 0,
      glassesConnected: glassesCount > 0,
      laptopCount,
      phoneCount,
      glassesCount,
    });
  }

  app.post('/api/ar-room', (_req, res) => {
    pruneStaleRooms();
    let code = generateRoomCode();
    while (arRooms.has(code)) {
      code = generateRoomCode();
    }
    arRooms.set(code, {
      code,
      clients: new Set(),
      lastState: null,
      lastFrame: null,
      updatedAt: Date.now(),
    });
    res.json({ roomCode: code });
  });

  // Meta Wearables DAT SDK Companion Bridge:
  // Accepts a FEN (or optional POV camera frame) from a Ray-Ban Meta companion app,
  // computes the Stockfish or Magnus move + open-ear spoken callout, and syncs the room.
  app.post('/api/glasses/frame', (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const rawCode = typeof body.roomCode === 'string' ? body.roomCode.trim().toUpperCase() : '';
    if (!/^[A-Z0-9]{4,8}$/.test(rawCode)) {
      res.status(400).json({ error: 'Valid roomCode (4-8 alphanumeric characters) is required.' });
      return;
    }

    const enginePersona = body.enginePersona === 'magnus' ? 'magnus' : 'stockfish';
    const playerSide = body.playerSide === 'b' ? 'b' : 'w';
    const triggerMode = body.triggerMode === 'both_turns' ? 'both_turns' : 'opponent_only';
    const verbosity: GlassesAudioVerbosity =
      body.audioVerbosity === 'tactical' || body.audioVerbosity === 'magnus'
        ? body.audioVerbosity
        : 'short';

    // Accept an optional POV frame preview to forward to the paired laptop Live AR cockpit
    const imageDataUrl = typeof body.imageDataUrl === 'string' ? body.imageDataUrl : '';
    const hasValidFrame = imageDataUrl.startsWith('data:image/') && imageDataUrl.length <= 2_200_000;

    // Normalize optional FEN or use existing room state / starting position
    pruneStaleRooms();
    let room = arRooms.get(rawCode);
    if (!room) {
      room = {
        code: rawCode,
        clients: new Set(),
        lastState: null,
        lastFrame: null,
        updatedAt: Date.now(),
      };
      arRooms.set(rawCode, room);
    }

    const rawFen =
      typeof body.fen === 'string' && body.fen.trim()
        ? body.fen.trim()
        : typeof room.lastState?.fen === 'string'
          ? room.lastState.fen
          : 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

    const fenCheck = normalizeAndValidateFen(rawFen);
    const activeFen = fenCheck.valid && fenCheck.fen
      ? fenCheck.fen
      : 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

    const both = analyzeBothEnginesFast({
      fen: activeFen,
      prevFen: null,
      lastMove: null,
      playerSide,
    });
    const chosen = enginePersona === 'magnus' ? both.magnus : both.stockfish;
    const topLine = chosen.current.lines[0] ?? null;
    const gate = evaluateArSuggestionGate({
      activeTurn: chosen.current.turn,
      playerSide,
      triggerMode,
      lastOpponentMoveSan: null,
    });

    const evalLabel = topLine ? formatEvalScore(topLine.scoreCp, topLine.mate) : '0.0';
    const spokenCallout =
      gate.shouldShowArrows && topLine
        ? formatGlassesCallout({
            san: topLine.bestSan,
            from: topLine.bestFrom,
            to: topLine.bestTo,
            scoreCp: topLine.scoreCp,
            mate: topLine.mate,
            enginePersona,
            verbosity,
            magnusLine: both.magnus.emotion.thought,
          })
        : 'Waiting for opponent to move.';

    const payload = {
      roomCode: rawCode,
      fen: activeFen,
      orientation: playerSide,
      shouldShowMove: gate.shouldShowArrows,
      bestMoveSan: gate.shouldShowArrows && topLine ? topLine.bestSan : null,
      bestMoveUci: gate.shouldShowArrows && topLine ? `${topLine.bestFrom}${topLine.bestTo}` : null,
      evalLabel,
      spokenCallout,
      boardStyle: 'Ray-Ban Meta POV',
      timestamp: Date.now(),
    };

    room.updatedAt = Date.now();
    if (hasValidFrame) {
      room.lastFrame = imageDataUrl;
      broadcastRoom(room, { type: 'phone:frame', frame: imageDataUrl, source: 'glasses', timestamp: Date.now() });
    }
    room.lastState = {
      ...(room.lastState ?? {}),
      fen: activeFen,
      orientation: playerSide,
      shouldShowArrows: gate.shouldShowArrows,
      enginePersona,
      triggerMode,
      gateHeadline: gate.headline,
      gateSublabel: gate.sublabel,
      spokenCallout,
    };
    broadcastRoom(room, { type: 'ar:state', state: room.lastState, timestamp: Date.now() });

    res.json(payload);
  });

  app.get('/api/glasses/latest/:roomCode', (req, res) => {
    const rawCode = cleanShortString(req.params.roomCode, 12).toUpperCase();
    if (!/^[A-Z0-9]{4,8}$/.test(rawCode)) {
      res.status(400).json({ error: 'Invalid room code.' });
      return;
    }
    const room = arRooms.get(rawCode);
    if (!room) {
      res.status(404).json({ error: 'Room not active yet.' });
      return;
    }
    res.json({
      roomCode: room.code,
      updatedAt: room.updatedAt,
      state: room.lastState,
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 2.5 * 1024 * 1024, // 2.5 MB cap for live phone camera frames
  });

  server.on('upgrade', (request, socket, head) => {
    const reqUrl = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
    if (reqUrl.pathname !== '/ws/ar') {
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (ws) => {
    let joinedRoom: ArRoomState | null = null;
    let joinedClient: ArRoomClient | null = null;

    ws.on('message', (raw) => {
      try {
        const text = typeof raw === 'string' ? raw : raw.toString('utf8');
        const msg = JSON.parse(text) as Record<string, unknown>;
        const type = typeof msg.type === 'string' ? msg.type : '';

        if (type === 'join') {
          const rawCode = typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '';
          if (!/^[A-Z0-9]{4,8}$/.test(rawCode)) {
            ws.send(JSON.stringify({ type: 'error', error: 'Invalid AR pairing room code.' }));
            return;
          }
          const role: 'laptop' | 'phone' | 'glasses' =
            msg.role === 'phone' ? 'phone' : msg.role === 'glasses' ? 'glasses' : 'laptop';

          // Detach from any previous room
          if (joinedRoom && joinedClient) {
            joinedRoom.clients.delete(joinedClient);
            sendRoomPresence(joinedRoom);
          }

          pruneStaleRooms();
          let room = arRooms.get(rawCode);
          if (!room) {
            room = {
              code: rawCode,
              clients: new Set(),
              lastState: null,
              lastFrame: null,
              updatedAt: Date.now(),
            };
            arRooms.set(rawCode, room);
          }

          if (room.clients.size >= 4) {
            ws.send(JSON.stringify({ type: 'error', error: 'Pairing room is full.' }));
            return;
          }

          const client: ArRoomClient = { ws, role };
          room.clients.add(client);
          room.updatedAt = Date.now();
          joinedRoom = room;
          joinedClient = client;

          ws.send(
            JSON.stringify({
              type: 'joined',
              roomCode: room.code,
              role,
              state: room.lastState,
              frame: room.lastFrame,
            })
          );
          sendRoomPresence(room);
          return;
        }

        if (!joinedRoom || !joinedClient) return;
        joinedRoom.updatedAt = Date.now();

        if (type === 'phone:frame') {
          const frame = typeof msg.frame === 'string' ? msg.frame : '';
          if (!frame.startsWith('data:image/') || frame.length > 2_200_000) return;
          joinedRoom.lastFrame = frame;
          broadcastRoom(
            joinedRoom,
            {
              type: 'phone:frame',
              frame,
              timestamp: Date.now(),
            },
            ws
          );
          return;
        }

        if (type === 'ar:state' && msg.state && typeof msg.state === 'object') {
          joinedRoom.lastState = msg.state as Record<string, unknown>;
          broadcastRoom(
            joinedRoom,
            {
              type: 'ar:state',
              state: joinedRoom.lastState,
              timestamp: Date.now(),
            },
            ws
          );
          return;
        }

        if (type === 'ar:request-scan') {
          broadcastRoom(
            joinedRoom,
            {
              type: 'ar:request-scan',
              timestamp: Date.now(),
            },
            ws
          );
        }
      } catch {
        // Ignore malformed JSON frames safely
      }
    });

    ws.on('close', () => {
      if (joinedRoom && joinedClient) {
        joinedRoom.clients.delete(joinedClient);
        joinedRoom.updatedAt = Date.now();
        sendRoomPresence(joinedRoom);
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`ChessLens server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

