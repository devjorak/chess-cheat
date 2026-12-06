import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  normalizeAndValidateFen,
  validateBoardScanPayload,
} from './src/engine/fenParser.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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

async function startServer() {
  const app = express();

  app.use(express.json({ limit: '12mb' }));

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
        ? 'The user indicates White is at the bottom of the board (rank 1 at bottom, file a on left).'
        : validation.orientationHint === 'b'
          ? 'The user indicates Black is at the bottom of the board (rank 8 at bottom, file h on left).'
          : 'Auto-detect board perspective by checking rank/file coordinates (1-8, a-h) and pawn/piece starting sides.';

    const turnInstruction =
      validation.turnHint === 'w'
        ? 'Set the active turn in the FEN to White ("w").'
        : validation.turnHint === 'b'
          ? 'Set the active turn in the FEN to Black ("b").'
          : 'Infer active side to move from last-move highlights or active clock if visible; otherwise default to "w".';

    const promptText = [
      'Analyze this image and extract the exact chess board position as a valid FEN string.',
      'Step 1: Determine if the image contains a recognizable 8x8 chessboard (from Lichess, Chess.com, another chess app, diagram, or photo). If not, set detected=false.',
      `Step 2: ${orientationInstruction}`,
      'Step 3: Carefully read every square on all 8 ranks and convert into standard FEN piece placement ALWAYS ordered from Rank 8 down to Rank 1, and from File a to File h (even if Black is at the bottom of the screenshot!).',
      'Double-check that every rank sums to exactly 8 squares, White pieces are UPPERCASE (PNBRQK), Black pieces are lowercase (pnbrqk), and both Kings (K and k) are present.',
      `Step 4: ${turnInstruction}`,
      'Step 5: Provide a concise 1-sentence summary of the position and a short 2-5 word title for this custom game (e.g., "Sicilian Middlegame Tactic" or "Rook Endgame Study").',
    ].join('\n');

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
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
            thinkingLevel: ThinkingLevel.LOW,
          },
          systemInstruction:
            'You are a precision chess board computer-vision parser. Always inspect all 64 squares carefully and return strict JSON matching the schema.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              detected: {
                type: Type.BOOLEAN,
                description: 'True if a chessboard is clearly visible in the image.',
              },
              fen: {
                type: Type.STRING,
                description: 'Standard 6-field FEN string from Rank 8 to Rank 1, File a to File h.',
              },
              orientation: {
                type: Type.STRING,
                description: 'Which color is at the bottom of the screenshot: "w" or "b".',
              },
              turn: {
                type: Type.STRING,
                description: 'Side to move: "w" or "b".',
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
                description: 'Short 2-5 word title for this custom chess game.',
              },
            },
            required: ['detected', 'fen', 'orientation', 'turn', 'confidence', 'summary', 'suggestedTitle'],
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'Vision model returned an empty response. Please retry.' });
        return;
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        res.status(502).json({ error: 'Could not parse vision scanner output. Please try a clearer screenshot.' });
        return;
      }

      if (parsed.detected === false) {
        res.status(422).json({
          error:
            typeof parsed.summary === 'string' && parsed.summary.trim()
              ? parsed.summary
              : 'No clear chessboard was detected in this screenshot. Crop closer to the 8x8 board and try again.',
        });
        return;
      }

      const rawFen = typeof parsed.fen === 'string' ? parsed.fen : '';
      const turn: 'w' | 'b' =
        validation.turnHint === 'w' || validation.turnHint === 'b'
          ? validation.turnHint
          : parsed.turn === 'b'
            ? 'b'
            : 'w';

      const normalized = normalizeAndValidateFen(rawFen, turn);
      if (!normalized.valid || !normalized.fen) {
        res.status(422).json({
          error: `Detected board could not be validated (${normalized.error ?? 'invalid FEN'}). Try cropping closer to the chessboard or adjusting pieces in the Board Editor.`,
        });
        return;
      }

      // Apply user's explicit turn override if specified
      const fenParts = normalized.fen.split(' ');
      if (validation.turnHint === 'w' || validation.turnHint === 'b') {
        fenParts[1] = validation.turnHint;
      }
      const finalFen = fenParts.join(' ');

      const orientation: 'w' | 'b' =
        validation.orientationHint === 'w' || validation.orientationHint === 'b'
          ? validation.orientationHint
          : parsed.orientation === 'b'
            ? 'b'
            : 'w';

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
            : 'Scanned Custom Game',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unexpected server error while scanning screenshot.';
      const status =
        msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')
          ? 429
          : msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY')
            ? 403
            : 500;
      res.status(status).json({
        error:
          status === 429
            ? 'Vision API quota limit reached. Check Settings > Secrets or retry in a moment.'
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
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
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

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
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
          : msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY')
            ? 403
            : 500;
      res.status(status).json({
        error:
          status === 429
            ? 'AI coaching quota limit reached. Check Settings > Secrets or retry shortly.'
            : status === 403
              ? 'API key was rejected. Verify your key in Settings > Secrets.'
              : `Magnus AI could not respond: ${msg}`,
      });
    }
  });

  app.post('/api/magnus-speak', async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const text = cleanShortString(body.text, 700);
    const emotion = cleanShortString(body.emotion, 60);

    if (!text) {
      res.status(400).json({ error: 'Text is required for Magnus voice playback.' });
      return;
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
      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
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
      if (!base64Audio) {
        res.status(502).json({ error: 'Voice model returned no audio data. Please retry.' });
        return;
      }

      res.json({
        audioBase64: base64Audio,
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ChessLens server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
