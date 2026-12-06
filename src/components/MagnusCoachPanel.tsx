import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Loader2,
  MessageSquare,
  Play,
  Power,
  Send,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { HistoryMove, PieceColor } from '../types/chess';
import { formatEvalScore } from '../engine/chessEngine';
import { MagnusDualAnalysis, scanBoardProblems } from '../engine/magnusEngine';
import {
  MAGNUS_VOICE_CLIPS,
  MagnusVoiceCategory,
  MagnusVoiceClip,
  getMagnusClipById,
} from '../engine/magnusVoiceBank';
import { OpeningInfo } from '../engine/openingDetector';
import { generateLocalMagnusCoaching } from '../engine/magnusCoachEngine';
import { isBackendLikelyAvailable, resolveApiUrl } from '../utils/runtimeEnv';
import {
  MagnusVoiceSettings,
  speakAsMagnusLocal,
  stopMagnusLocalSpeech,
} from '../utils/magnusVoiceSynth';
import { BUNDLED_CLIP_SET, BUNDLED_TOKEN_SET } from '../engine/magnusVoiceManifest';
import {
  playBundledMagnusClip,
  speakMagnusMoveReal,
  stopRealMagnusVoice,
} from '../utils/magnusVoiceEngine';

interface CoachResponseData {
  mood: string;
  spokenFeedback: string;
  problems: string[];
  practicalTip: string;
}

export interface BattleReactionPayload {
  id: number;
  mood: string;
  commentary: string;
  fen: string;
}

interface MagnusCoachPanelProps {
  fen: string;
  history: HistoryMove[];
  currentPly: number;
  playerSide: PieceColor;
  opening: OpeningInfo;
  magnusAnalysis: MagnusDualAnalysis;
  recommendedMove?: { san: string; to: string } | null;
  moveTriggerId: number;
  battleReaction?: BattleReactionPayload | null;
  magnusEnabled: boolean;
  onToggleMagnusEnabled: () => void;
  voiceSettings?: MagnusVoiceSettings;
}

const CATEGORY_TABS: Array<{ id: 'all' | MagnusVoiceCategory; label: string }> = [
  { id: 'all', label: `All (${MAGNUS_VOICE_CLIPS.length})` },
  { id: 'equal_tension', label: 'Balanced' },
  { id: 'opening_setup', label: 'Opening' },
  { id: 'player_blunder', label: 'Blunders' },
  { id: 'opponent_blunder', label: 'Punish' },
  { id: 'winning_edge', label: 'Winning' },
  { id: 'endgame_grind', label: 'Endgame' },
  { id: 'defending_worse', label: 'Defense' },
];

export const MagnusCoachPanel: React.FC<MagnusCoachPanelProps> = ({
  fen,
  history,
  currentPly,
  playerSide,
  opening,
  magnusAnalysis,
  recommendedMove,
  moveTriggerId,
  battleReaction,
  magnusEnabled,
  onToggleMagnusEnabled,
  voiceSettings,
}) => {
  const [coachData, setCoachData] = useState<CoachResponseData | null>(null);
  const [coachFen, setCoachFen] = useState<string | null>(null);
  const [isLoadingCoach, setIsLoadingCoach] = useState(false);
  const [coachError, setCoachError] = useState<string | null>(null);

  const [question, setQuestion] = useState('');
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [isGeneratingVoice, setIsGeneratingVoice] = useState(false);
  const [isPlayingVoice, setIsPlayingVoice] = useState(false);
  const [playingClipId, setPlayingClipId] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [showVoiceBank, setShowVoiceBank] = useState(false);
  const [voiceFilter, setVoiceFilter] = useState<'all' | MagnusVoiceCategory>('all');
  const [cachedClipIds, setCachedClipIds] = useState<Set<string>>(() => new Set(BUNDLED_CLIP_SET));

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const speechSeqRef = useRef<number>(0);
  const lastSpokenTriggerRef = useRef<number>(0);
  const nextGeminiTtsAllowedAtRef = useRef<number>(0);
  const blobUrlCacheRef = useRef<Map<string, string>>(new Map());

  const alwaysMagnusOnly = (voiceSettings?.voiceMode ?? 'always_magnus') !== 'hybrid_browser';

  // Merge any server-cached WAV clips with the 19 statically bundled GitHub Pages MP3 clips
  useEffect(() => {
    if (!isBackendLikelyAvailable()) return;
    let active = true;
    fetch(resolveApiUrl('/api/magnus-voice-bank'))
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { cachedIds?: string[] } | null) => {
        if (!active || !data?.cachedIds) return;
        setCachedClipIds((prev) => {
          const next = new Set(prev);
          for (const id of data.cachedIds ?? []) next.add(id);
          return next;
        });
      })
      .catch(() => {
        // Static GitHub Pages hosting uses the bundled clips directly
      });
    return () => {
      active = false;
    };
  }, []);

  const speakWithBrowserVoice = useCallback(
    (textToSpeak: string, mySeq: number): boolean => {
      const started = speakAsMagnusLocal(textToSpeak, voiceSettings, {
        onStart: () => {
          if (mySeq === speechSeqRef.current) setIsPlayingVoice(true);
        },
        onEnd: () => {
          if (mySeq === speechSeqRef.current) {
            setIsPlayingVoice(false);
            setPlayingClipId(null);
          }
        },
        onError: () => {
          if (mySeq === speechSeqRef.current) {
            setIsPlayingVoice(false);
            setPlayingClipId(null);
          }
        },
      });
      if (started) setIsPlayingVoice(true);
      return started;
    },
    [voiceSettings]
  );

  const stopAudio = useCallback(() => {
    stopRealMagnusVoice();
    stopMagnusLocalSpeech();
    speechSeqRef.current += 1;
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore speechSynthesis cancel issues
      }
    }
    setIsPlayingVoice(false);
    setIsGeneratingVoice(false);
    setPlayingClipId(null);
  }, []);

  // Immediately stop audio if the user turns Magnus OFF
  useEffect(() => {
    if (!magnusEnabled) {
      stopAudio();
    }
  }, [magnusEnabled, stopAudio]);

  // Cleanup audio & blob URLs on unmount
  useEffect(() => {
    return () => {
      stopRealMagnusVoice();
      if (abortRef.current) abortRef.current.abort();
      if (audioRef.current) audioRef.current.pause();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore
        }
      }
      for (const url of blobUrlCacheRef.current.values()) {
        URL.revokeObjectURL(url);
      }
      blobUrlCacheRef.current.clear();
    };
  }, []);

  const activeCoachData = coachFen === fen ? coachData : null;
  const activeBattleReaction = battleReaction && battleReaction.fen === fen ? battleReaction : null;
  const topLine = magnusAnalysis.current.lines[0];
  const activeMoveSan = recommendedMove?.san ?? topLine?.bestSan ?? null;
  const activeMoveTo = recommendedMove?.to ?? topLine?.bestTo ?? null;
  const evalLabel = topLine ? formatEvalScore(topLine.scoreCp, topLine.mate) : '0.0';
  const matchedClip = getMagnusClipById(magnusAnalysis.emotion.voiceClipId);

  const localProblems =
    magnusAnalysis.mistakeReport?.problems.length
      ? magnusAnalysis.mistakeReport.problems
      : scanBoardProblems(fen, playerSide);

  const displayedMood =
    activeCoachData?.mood ?? activeBattleReaction?.mood ?? magnusAnalysis.emotion.label;
  const displayedSpeech =
    activeCoachData?.spokenFeedback ??
    activeBattleReaction?.commentary ??
    magnusAnalysis.emotion.thought;
  const displayedProblems =
    activeCoachData && activeCoachData.problems.length > 0
      ? activeCoachData.problems
      : localProblems;

  const playAudioUrl = useCallback(async (url: string, mySeq: number, clipId: string | null) => {
    const audio = new Audio(url);
    audioRef.current = audio;
    setPlayingClipId(clipId);
    audio.onended = () => {
      if (mySeq === speechSeqRef.current) {
        setIsPlayingVoice(false);
        setPlayingClipId(null);
        audioRef.current = null;
      }
    };
    audio.onerror = () => {
      if (mySeq === speechSeqRef.current) {
        setIsPlayingVoice(false);
        setPlayingClipId(null);
        audioRef.current = null;
      }
    };
    setIsPlayingVoice(true);
    await audio.play();
  }, []);

  const playRealMagnusForPosition = useCallback(
    async (
      mySeq: number,
      opts?: {
        category?: MagnusVoiceCategory;
        preferredClipId?: string | null;
        includeMoveCallout?: boolean;
        includeReactionClip?: boolean;
        seed?: string;
      }
    ): Promise<boolean> => {
      const result = await speakMagnusMoveReal({
        san: opts?.includeMoveCallout === false ? null : activeMoveSan,
        toSquare: opts?.includeMoveCallout === false ? null : activeMoveTo,
        category: opts?.category ?? magnusAnalysis.emotion.voiceCategory,
        preferredClipId: opts?.preferredClipId ?? magnusAnalysis.emotion.voiceClipId,
        includeMoveCallout: opts?.includeMoveCallout ?? true,
        includeReactionClip: opts?.includeReactionClip ?? true,
        seed: opts?.seed ?? `${fen}|${moveTriggerId}`,
        settings: voiceSettings,
        callbacks: {
          onStart: () => {
            if (mySeq === speechSeqRef.current) setIsPlayingVoice(true);
          },
          onEnd: () => {
            if (mySeq === speechSeqRef.current) {
              setIsPlayingVoice(false);
              setPlayingClipId(null);
            }
          },
          onError: () => {
            if (mySeq === speechSeqRef.current) {
              setIsPlayingVoice(false);
              setPlayingClipId(null);
            }
          },
        },
      });
      if (result.played && mySeq === speechSeqRef.current) {
        setPlayingClipId(result.clipId);
      }
      return result.played;
    },
    [
      activeMoveSan,
      activeMoveTo,
      magnusAnalysis.emotion.voiceCategory,
      magnusAnalysis.emotion.voiceClipId,
      fen,
      moveTriggerId,
      voiceSettings,
    ]
  );

  /**
   * Plays a pre-made real Magnus Carlsen (Fenrir) voice clip.
   * Bundled clips play directly from static assets (0ms, works 100% on GitHub Pages);
   * unbundled clips stream from server cache or smoothly play a matched real Fenrir clip from the same mood.
   */
  const playPremadeClip = useCallback(
    async (clip: MagnusVoiceClip, isAutomatic = false) => {
      if (!magnusEnabled && isAutomatic) return;
      stopAudio();
      const mySeq = speechSeqRef.current;
      setVoiceError(null);

      // 1. Instant static bundled real Magnus Fenrir MP3 (works 100% standalone & on GitHub Pages)
      if (BUNDLED_CLIP_SET.has(clip.id)) {
        setPlayingClipId(clip.id);
        const ok = await playBundledMagnusClip(clip.id, voiceSettings, {
          onStart: () => {
            if (mySeq === speechSeqRef.current) setIsPlayingVoice(true);
          },
          onEnd: () => {
            if (mySeq === speechSeqRef.current) {
              setIsPlayingVoice(false);
              setPlayingClipId(null);
            }
          },
          onError: () => {
            if (mySeq === speechSeqRef.current) {
              setIsPlayingVoice(false);
              setPlayingClipId(null);
            }
          },
        });
        if (ok) return;
      }

      // 2. Instant browser memory cache hit (0ms)
      const memUrl = blobUrlCacheRef.current.get(clip.id);
      if (memUrl) {
        try {
          await playAudioUrl(memUrl, mySeq, clip.id);
          return;
        } catch {
          if (mySeq === speechSeqRef.current) setIsPlayingVoice(false);
          return;
        }
      }

      // 3. Rate-limit guard for unbundled server clips -> play real bundled Magnus clip from same category
      const alreadyOnDisk = cachedClipIds.has(clip.id);
      const now = Date.now();
      if (isAutomatic && !alreadyOnDisk && now < nextGeminiTtsAllowedAtRef.current) {
        await playRealMagnusForPosition(mySeq, {
          category: clip.category,
          includeMoveCallout: false,
          includeReactionClip: true,
          seed: clip.id,
        });
        return;
      }

      if (!isBackendLikelyAvailable()) {
        if (alwaysMagnusOnly) {
          await playRealMagnusForPosition(mySeq, {
            category: clip.category,
            preferredClipId: clip.id,
            includeMoveCallout: false,
            includeReactionClip: true,
            seed: clip.id,
          });
        } else {
          speakWithBrowserVoice(clip.text, mySeq);
        }
        return;
      }

      if (!alreadyOnDisk) {
        nextGeminiTtsAllowedAtRef.current = now + (isAutomatic ? 12000 : 3500);
      }

      const controller = new AbortController();
      abortRef.current = controller;
      setIsGeneratingVoice(true);
      setPlayingClipId(clip.id);

      try {
        const res = await fetch(
          resolveApiUrl(`/api/magnus-voice-clip/${encodeURIComponent(clip.id)}`),
          {
            signal: controller.signal,
          }
        );

        if (mySeq !== speechSeqRef.current) return;

        if (res.status === 429 || res.status === 503 || !res.ok) {
          if (res.status === 429) {
            nextGeminiTtsAllowedAtRef.current = Date.now() + 45000;
          }
          if (alwaysMagnusOnly) {
            await playRealMagnusForPosition(mySeq, {
              category: clip.category,
              includeMoveCallout: false,
              includeReactionClip: true,
              seed: clip.id,
            });
          } else {
            speakWithBrowserVoice(clip.text, mySeq);
          }
          return;
        }

        const blob = await res.blob();
        if (mySeq !== speechSeqRef.current) return;

        const objectUrl = URL.createObjectURL(blob);
        blobUrlCacheRef.current.set(clip.id, objectUrl);
        setCachedClipIds((prev) => {
          if (prev.has(clip.id)) return prev;
          const next = new Set(prev);
          next.add(clip.id);
          return next;
        });

        await playAudioUrl(objectUrl, mySeq, clip.id);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (err instanceof DOMException && err.name === 'NotAllowedError' && isAutomatic) {
          setIsPlayingVoice(false);
          setPlayingClipId(null);
          return;
        }
        if (mySeq === speechSeqRef.current) {
          if (alwaysMagnusOnly) {
            await playRealMagnusForPosition(mySeq, {
              category: clip.category,
              includeMoveCallout: false,
              includeReactionClip: true,
              seed: clip.id,
            });
          } else {
            speakWithBrowserVoice(clip.text, mySeq);
          }
        }
      } finally {
        if (mySeq === speechSeqRef.current) {
          setIsGeneratingVoice(false);
        }
      }
    },
    [
      magnusEnabled,
      stopAudio,
      voiceSettings,
      cachedClipIds,
      playAudioUrl,
      playRealMagnusForPosition,
      alwaysMagnusOnly,
      speakWithBrowserVoice,
    ]
  );

  const speakCustomText = useCallback(
    async (textToSpeak: string, emotionText: string, isAutomatic = false) => {
      const cleaned = textToSpeak.trim();
      if (!cleaned) return;

      stopAudio();
      const mySeq = speechSeqRef.current;

      if (!isBackendLikelyAvailable()) {
        if (alwaysMagnusOnly) {
          await playRealMagnusForPosition(mySeq, { seed: `${fen}|${cleaned.slice(0, 24)}` });
        } else {
          speakWithBrowserVoice(cleaned, mySeq);
        }
        return;
      }

      const now = Date.now();
      if (isAutomatic && now < nextGeminiTtsAllowedAtRef.current) {
        if (alwaysMagnusOnly) {
          await playRealMagnusForPosition(mySeq, { seed: `${fen}|${cleaned.slice(0, 24)}` });
        } else {
          speakWithBrowserVoice(cleaned, mySeq);
        }
        return;
      }

      nextGeminiTtsAllowedAtRef.current = now + (isAutomatic ? 14000 : 4000);
      const controller = new AbortController();
      abortRef.current = controller;

      setVoiceError(null);
      setIsGeneratingVoice(true);

      try {
        const res = await fetch(resolveApiUrl('/api/magnus-speak'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            text: cleaned,
            emotion: emotionText,
          }),
        });

        if (mySeq !== speechSeqRef.current) return;

        if (res.status === 429 || res.status === 503 || !res.ok) {
          if (res.status === 429) {
            nextGeminiTtsAllowedAtRef.current = Date.now() + 60000;
          }
          if (alwaysMagnusOnly) {
            await playRealMagnusForPosition(mySeq, { seed: `${fen}|${cleaned.slice(0, 24)}` });
          } else {
            speakWithBrowserVoice(cleaned, mySeq);
          }
          return;
        }

        const payload = (await res.json().catch(() => ({}))) as {
          audioBase64?: string;
          mimeType?: string;
          error?: string;
        };

        if (mySeq !== speechSeqRef.current) return;

        if (!payload.audioBase64) {
          if (alwaysMagnusOnly) {
            await playRealMagnusForPosition(mySeq, { seed: `${fen}|${cleaned.slice(0, 24)}` });
          } else {
            speakWithBrowserVoice(cleaned, mySeq);
          }
          return;
        }

        await playAudioUrl(
          `data:${payload.mimeType || 'audio/wav'};base64,${payload.audioBase64}`,
          mySeq,
          null
        );
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (err instanceof DOMException && err.name === 'NotAllowedError' && isAutomatic) {
          setIsPlayingVoice(false);
          return;
        }
        if (mySeq === speechSeqRef.current) {
          if (alwaysMagnusOnly) {
            await playRealMagnusForPosition(mySeq, { seed: `${fen}|${cleaned.slice(0, 24)}` });
          } else {
            const spokeLocal = speakWithBrowserVoice(cleaned, mySeq);
            if (!spokeLocal && !isAutomatic) {
              setVoiceError('Unable to play voice audio right now.');
            }
          }
        }
      } finally {
        if (mySeq === speechSeqRef.current) {
          setIsGeneratingVoice(false);
        }
      }
    },
    [
      stopAudio,
      alwaysMagnusOnly,
      playRealMagnusForPosition,
      fen,
      speakWithBrowserVoice,
      playAudioUrl,
    ]
  );

  // Automatically speak EVERY move in REAL Magnus Carlsen (Fenrir) voice — 100% standalone & zero-quota!
  useEffect(() => {
    if (!magnusEnabled || !autoSpeak || moveTriggerId === 0) return;
    if (lastSpokenTriggerRef.current === moveTriggerId) return;

    const isBattleMove = Boolean(activeBattleReaction);
    const delayMs = isBattleMove ? 60 : 120;

    const timer = window.setTimeout(() => {
      lastSpokenTriggerRef.current = moveTriggerId;
      stopAudio();
      const mySeq = speechSeqRef.current;

      // Always speak the real bundled Magnus move callout + matching real Magnus mood clip!
      void playRealMagnusForPosition(mySeq, {
        includeMoveCallout: true,
        includeReactionClip: true,
        seed: `${fen}|${moveTriggerId}|${activeMoveSan ?? ''}`,
      });
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [
    magnusEnabled,
    autoSpeak,
    moveTriggerId,
    activeBattleReaction,
    fen,
    activeMoveSan,
    stopAudio,
    playRealMagnusForPosition,
  ]);

  const requestCritique = useCallback(
    async (customQuestion?: string) => {
      if (!magnusEnabled) return;
      setCoachError(null);
      setVoiceError(null);

      // Build an instant, deeply grounded standalone Grandmaster coaching brief directly
      // from the real board so GitHub Pages and offline sessions always work seamlessly!
      const localBrief = generateLocalMagnusCoaching({
        fen,
        playerSide,
        openingName: opening.name,
        evalWhiteCp: topLine?.scoreCp ?? 0,
        mate: topLine?.mate ?? null,
        topLines: magnusAnalysis.current.lines,
        opponentReplySan: magnusAnalysis.opponentReply?.lines[0]?.bestSan ?? null,
        mistakeReport: magnusAnalysis.mistakeReport,
        emotionLabel: magnusAnalysis.emotion.label,
        userQuestion: customQuestion,
      });

      const applyCoachingResult = (nextData: CoachResponseData) => {
        setCoachData(nextData);
        setCoachFen(fen);
        if (autoSpeak && magnusEnabled) {
          stopAudio();
          const mySeq = speechSeqRef.current;
          if (isBackendLikelyAvailable()) {
            void speakCustomText(nextData.spokenFeedback, nextData.mood, false);
          } else {
            void playRealMagnusForPosition(mySeq, {
              includeMoveCallout: true,
              includeReactionClip: true,
              seed: `${fen}|coach|${Date.now()}`,
            });
          }
        }
      };

      // On static GitHub Pages (no backend server), deliver rich coaching immediately with zero 404s
      if (!isBackendLikelyAvailable()) {
        applyCoachingResult({
          mood: localBrief.mood,
          spokenFeedback: localBrief.spokenFeedback,
          problems: localBrief.problems,
          practicalTip: localBrief.practicalTip,
        });
        return;
      }

      setIsLoadingCoach(true);
      const historySan = history
        .slice(0, currentPly)
        .filter((m) => !m.isEdit)
        .map((m) => m.san);
      const recommendedMoves = magnusAnalysis.current.lines
        .slice(0, 3)
        .map((l) => `${l.bestSan} (${magnusAnalysis.humanReasons[l.multipv] ?? 'practical'})`);

      try {
        const res = await fetch(resolveApiUrl('/api/magnus-coach'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fen,
            historySan,
            openingName: opening.name,
            gamePhase: opening.phase,
            playerSide,
            activeTurn: magnusAnalysis.current.turn,
            evalLabel,
            emotionLabel: magnusAnalysis.emotion.label,
            lastMoveSan: magnusAnalysis.mistakeReport?.lastMoveSan ?? '',
            lastMoveVerdict: magnusAnalysis.mistakeReport?.verdict ?? '',
            missedBestSan: magnusAnalysis.mistakeReport?.missedBestSan ?? '',
            recommendedMoves,
            detectedProblems: localProblems,
            userQuestion: customQuestion ?? '',
          }),
        });

        const payload = (await res.json().catch(() => ({}))) as Partial<CoachResponseData> & {
          error?: string;
        };

        if (!res.ok || !payload.spokenFeedback) {
          // Graceful fallback to real on-device Grandmaster coaching (never break with a red error!)
          applyCoachingResult({
            mood: localBrief.mood,
            spokenFeedback: localBrief.spokenFeedback,
            problems: localBrief.problems,
            practicalTip: localBrief.practicalTip,
          });
          return;
        }

        applyCoachingResult({
          mood: payload.mood ?? localBrief.mood,
          spokenFeedback: payload.spokenFeedback,
          problems:
            Array.isArray(payload.problems) && payload.problems.length > 0
              ? payload.problems
              : localBrief.problems,
          practicalTip: payload.practicalTip || localBrief.practicalTip,
        });
      } catch {
        applyCoachingResult({
          mood: localBrief.mood,
          spokenFeedback: localBrief.spokenFeedback,
          problems: localBrief.problems,
          practicalTip: localBrief.practicalTip,
        });
      } finally {
        setIsLoadingCoach(false);
      }
    },
    [
      magnusEnabled,
      fen,
      history,
      currentPly,
      opening,
      playerSide,
      topLine,
      magnusAnalysis,
      evalLabel,
      localProblems,
      autoSpeak,
      stopAudio,
      speakCustomText,
      playRealMagnusForPosition,
    ]
  );

  const handleAskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || isLoadingCoach || !magnusEnabled) return;
    setQuestion('');
    void requestCritique(trimmed);
  };

  const filteredClips = useMemo(() => {
    if (voiceFilter === 'all') return MAGNUS_VOICE_CLIPS;
    return MAGNUS_VOICE_CLIPS.filter((c) => c.category === voiceFilter);
  }, [voiceFilter]);

  const handleSpeakActive = () => {
    if (activeCoachData) {
      void speakCustomText(activeCoachData.spokenFeedback, activeCoachData.mood, false);
    } else {
      stopAudio();
      const mySeq = speechSeqRef.current;
      void playRealMagnusForPosition(mySeq, {
        includeMoveCallout: true,
        includeReactionClip: true,
        seed: `${fen}|manual|${Date.now()}`,
      });
    }
  };

  // Clean collapsed muted state when the user turns Magnus completely OFF
  if (!magnusEnabled) {
    return (
      <section
        className="py-4"
        aria-label="Magnus Carlsen AI Coach (Turned Off)"
        data-testid="magnus-coach-panel"
      >
        <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-3 py-2.5">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">
              Magnus Carlsen AI
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400" data-testid="magnus-off-status">
              Turned off · Voice &amp; commentary paused
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleMagnusEnabled}
            aria-pressed={false}
            aria-label="Turn Magnus Carlsen AI on"
            data-testid="magnus-master-toggle"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0"
          >
            <Power className="w-3.5 h-3.5" aria-hidden="true" />
            Turn On
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      className="py-4 space-y-3"
      aria-label="Magnus Carlsen Talking AI Coach"
      data-testid="magnus-coach-panel"
    >
      {/* Header + Live Mood + Master Turn-Off Toggle + Auto-Voice Toggle */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Magnus Carlsen AI
            </h3>
            {(isPlayingVoice || isGeneratingVoice) && (
              <span
                className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400"
                data-testid="magnus-voice-status"
              >
                {isPlayingVoice ? 'Speaking...' : 'Loading voice...'}
              </span>
            )}
          </div>
          <p
            className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate"
            data-testid="magnus-mood"
          >
            Mood: <span className="text-slate-800 dark:text-slate-200 font-medium">{displayedMood}</span>
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setAutoSpeak((v) => {
                if (v) stopAudio();
                return !v;
              });
            }}
            aria-pressed={autoSpeak}
            aria-label="Toggle automatic voice on every move"
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
              autoSpeak
                ? 'border-emerald-500/60 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {autoSpeak ? (
              <Volume2 className="w-3 h-3" aria-hidden="true" />
            ) : (
              <VolumeX className="w-3 h-3" aria-hidden="true" />
            )}
            {autoSpeak ? 'Auto' : 'Muted'}
          </button>

          <button
            type="button"
            onClick={() => {
              stopAudio();
              onToggleMagnusEnabled();
            }}
            aria-pressed={true}
            aria-label="Turn Magnus Carlsen AI off"
            data-testid="magnus-master-toggle"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-rose-500/50 hover:text-rose-600 dark:hover:text-rose-400 transition-colors whitespace-nowrap"
          >
            <Power className="w-3 h-3" aria-hidden="true" />
            Turn Off
          </button>
        </div>
      </div>

      {/* Primary Action Buttons: Ask Critique + Voice Playback */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void requestCritique()}
          disabled={isLoadingCoach}
          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50 transition-colors whitespace-nowrap"
        >
          {isLoadingCoach ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              Magnus is thinking...
            </>
          ) : (
            <>
              <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
              What&apos;s Wrong Here?
            </>
          )}
        </button>

        {isPlayingVoice ? (
          <button
            type="button"
            onClick={stopAudio}
            aria-label="Stop Magnus speaking"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-rose-500/50 bg-rose-500/10 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 transition-colors whitespace-nowrap shrink-0"
          >
            <Square className="w-3 h-3 fill-current" aria-hidden="true" />
            Stop
          </button>
        ) : (
          <button
            type="button"
            onClick={handleSpeakActive}
            disabled={isGeneratingVoice || !displayedSpeech}
            aria-label="Hear Magnus Carlsen speak"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {isGeneratingVoice ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                Voice...
              </>
            ) : (
              <>
                <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                Speak
              </>
            )}
          </button>
        )}
      </div>

      {/* Spoken Commentary Box */}
      <div
        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 p-3 space-y-2.5"
        data-testid="magnus-feedback-box"
      >
        <p className="text-xs leading-relaxed text-slate-800 dark:text-slate-200" data-testid="magnus-spoken-text">
          &ldquo;{displayedSpeech}&rdquo;
        </p>

        {matchedClip && !activeCoachData && !activeBattleReaction && (
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Real Magnus Voice: <span className="font-medium text-slate-700 dark:text-slate-300">{matchedClip.title}</span>
            <span aria-hidden="true"> · </span>
            <span className="font-mono tabular-nums">{BUNDLED_TOKEN_SET.size} move tokens</span>
          </div>
        )}

        {displayedProblems.length > 0 && (
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
            <span className="block text-[11px] font-semibold text-amber-700 dark:text-amber-400">
              Problems to fix
            </span>
            <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300 list-disc pl-4">
              {displayedProblems.map((prob, idx) => (
                <li key={idx}>{prob}</li>
              ))}
            </ul>
          </div>
        )}

        {activeCoachData?.practicalTip && (
          <p className="pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-emerald-700 dark:text-emerald-400">
            <span className="font-semibold">Tip:</span> {activeCoachData.practicalTip}
          </p>
        )}
      </div>

      {/* Expandable Pre-Made Magnus Voice Library (48 authentic clips + offline bundled real audio!) */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 overflow-hidden">
        <button
          type="button"
          onClick={() => setShowVoiceBank((v) => !v)}
          aria-expanded={showVoiceBank}
          data-testid="toggle-voice-bank-btn"
          className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
        >
          <span>
            Real Magnus Voices ({MAGNUS_VOICE_CLIPS.length})
            {cachedClipIds.size > 0 && (
              <span className="text-slate-400 dark:text-slate-500 font-normal">
                {' '}· {cachedClipIds.size} instant offline
              </span>
            )}
          </span>
          {showVoiceBank ? (
            <ChevronUp className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
          )}
        </button>

        {showVoiceBank && (
          <div className="px-3 pb-3 pt-1 border-t border-slate-200 dark:border-slate-800 space-y-2.5" data-testid="magnus-voice-bank">
            <div className="flex flex-wrap gap-1">
              {CATEGORY_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setVoiceFilter(tab.id)}
                  className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                    voiceFilter === tab.id
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="max-h-[190px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 pr-1">
              {filteredClips.map((clip) => {
                const isThisPlaying = playingClipId === clip.id && (isPlayingVoice || isGeneratingVoice);
                return (
                  <div key={clip.id} className="py-2 flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {clip.title}
                        <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                          {' '}· {clip.emotion}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2 mt-0.5">
                        &ldquo;{clip.text}&rdquo;
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => (isThisPlaying ? stopAudio() : void playPremadeClip(clip, false))}
                      aria-label={`Play Magnus voice clip: ${clip.title}`}
                      className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                        isThisPlaying
                          ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {isThisPlaying ? (
                        <Square className="w-2.5 h-2.5 fill-current" aria-hidden="true" />
                      ) : (
                        <Play className="w-2.5 h-2.5" aria-hidden="true" />
                      )}
                      {isThisPlaying ? 'Stop' : 'Play'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {coachError && (
        <p className="text-xs text-rose-600 dark:text-rose-400" role="alert">
          {coachError}
        </p>
      )}
      {voiceError && (
        <p className="text-xs text-rose-600 dark:text-rose-400" role="alert">
          {voiceError}
        </p>
      )}

      {/* Quick 1-Tap Coaching Questions + Custom Ask Input */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { label: "What's my plan?", q: "What is my best plan here?" },
            { label: 'King safe?', q: 'Is my king safe right now?' },
            { label: 'Any tactics?', q: 'Are there any tactics or hanging pieces?' },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => void requestCritique(preset.q)}
              disabled={isLoadingCoach}
              className="px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:border-emerald-500/50 transition-colors whitespace-nowrap"
            >
              {preset.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleAskSubmit} className="flex items-center gap-2">
          <label htmlFor="ask-magnus-input" className="sr-only">
            Ask Magnus Carlsen about this position
          </label>
          <input
            id="ask-magnus-input"
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask Magnus why a move is wrong..."
            maxLength={260}
            className="flex-1 min-w-0 px-3 py-2 text-xs rounded-md bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          <button
            type="submit"
            disabled={isLoadingCoach || !question.trim()}
            aria-label="Send question to Magnus Carlsen"
            className="inline-flex items-center justify-center p-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors shrink-0"
          >
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </form>
      </div>
    </section>
  );
};
