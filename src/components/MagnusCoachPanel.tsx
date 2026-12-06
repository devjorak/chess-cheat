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
import { resolveApiUrl } from '../utils/runtimeEnv';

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
  moveTriggerId: number;
  battleReaction?: BattleReactionPayload | null;
  magnusEnabled: boolean;
  onToggleMagnusEnabled: () => void;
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
  moveTriggerId,
  battleReaction,
  magnusEnabled,
  onToggleMagnusEnabled,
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
  const [cachedClipIds, setCachedClipIds] = useState<Set<string>>(() => new Set());

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const speechSeqRef = useRef<number>(0);
  const lastSpokenTriggerRef = useRef<number>(0);
  const nextGeminiTtsAllowedAtRef = useRef<number>(0);
  const blobUrlCacheRef = useRef<Map<string, string>>(new Map());

  // Fetch which pre-made Magnus voice WAV clips are already cached on disk
  useEffect(() => {
    let active = true;
    fetch(resolveApiUrl('/api/magnus-voice-bank'))
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { cachedIds?: string[] } | null) => {
        if (!active || !data?.cachedIds) return;
        setCachedClipIds(new Set(data.cachedIds));
      })
      .catch(() => {
        // Ignore network errors on optional status check
      });
    return () => {
      active = false;
    };
  }, []);

  const speakWithBrowserVoice = useCallback((textToSpeak: string, mySeq: number): boolean => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(textToSpeak);
      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find(
          (v) =>
            /en/i.test(v.lang) &&
            /(male|daniel|david|alex|google uk english male|mark|arthur)/i.test(v.name)
        ) ?? voices.find((v) => /en/i.test(v.lang));
      if (preferred) utterance.voice = preferred;
      utterance.rate = 1.03;
      utterance.pitch = 0.9;
      utterance.onstart = () => {
        if (mySeq === speechSeqRef.current) setIsPlayingVoice(true);
      };
      utterance.onend = () => {
        if (mySeq === speechSeqRef.current) {
          setIsPlayingVoice(false);
          setPlayingClipId(null);
        }
      };
      utterance.onerror = () => {
        if (mySeq === speechSeqRef.current) {
          setIsPlayingVoice(false);
          setPlayingClipId(null);
        }
      };
      setIsPlayingVoice(true);
      window.speechSynthesis.speak(utterance);
      return true;
    } catch {
      return false;
    }
  }, []);

  const stopAudio = useCallback(() => {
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

  /**
   * Plays a pre-made Magnus voice clip from the disk-cached WAV bank (/api/magnus-voice-clip/:id).
   * Cached clips play instantaneously with zero TTS quota consumption; uncached clips are
   * synthesized once in Magnus's Fenrir voice and permanently cached on disk.
   */
  const playPremadeClip = useCallback(
    async (clip: MagnusVoiceClip, isAutomatic = false) => {
      if (!magnusEnabled && isAutomatic) return;
      stopAudio();
      const mySeq = speechSeqRef.current;
      setVoiceError(null);

      // 1. Instant browser memory cache hit (0ms)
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

      // 2. If not already cached on server disk and rate-limited for auto-play, speak instantly via local voice
      const alreadyOnDisk = cachedClipIds.has(clip.id);
      const now = Date.now();
      if (isAutomatic && !alreadyOnDisk && now < nextGeminiTtsAllowedAtRef.current) {
        setPlayingClipId(clip.id);
        speakWithBrowserVoice(clip.text, mySeq);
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
        });

        if (mySeq !== speechSeqRef.current) return;

        if (res.status === 429 || res.status === 503 || !res.ok) {
          if (res.status === 429) {
            nextGeminiTtsAllowedAtRef.current = Date.now() + 45000;
          }
          const spokeLocal = speakWithBrowserVoice(clip.text, mySeq);
          if (!spokeLocal && !isAutomatic) {
            setVoiceError('Magnus voice is briefly busy. Please retry in a moment.');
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
          speakWithBrowserVoice(clip.text, mySeq);
        }
      } finally {
        if (mySeq === speechSeqRef.current) {
          setIsGeneratingVoice(false);
        }
      }
    },
    [magnusEnabled, stopAudio, cachedClipIds, playAudioUrl, speakWithBrowserVoice]
  );

  const speakCustomText = useCallback(
    async (textToSpeak: string, emotionText: string, isAutomatic = false) => {
      const cleaned = textToSpeak.trim();
      if (!cleaned) return;

      stopAudio();
      const mySeq = speechSeqRef.current;

      const now = Date.now();
      if (isAutomatic && now < nextGeminiTtsAllowedAtRef.current) {
        speakWithBrowserVoice(cleaned, mySeq);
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

        if (res.status === 429 || res.status === 503) {
          nextGeminiTtsAllowedAtRef.current = Date.now() + 60000;
          const spokeLocal = speakWithBrowserVoice(cleaned, mySeq);
          if (!spokeLocal && !isAutomatic) {
            setVoiceError('Magnus voice is briefly busy. Please retry in a moment.');
          }
          return;
        }

        const payload = (await res.json().catch(() => ({}))) as {
          audioBase64?: string;
          mimeType?: string;
          error?: string;
        };

        if (mySeq !== speechSeqRef.current) return;

        if (!res.ok || !payload.audioBase64) {
          const spokeLocal = isAutomatic ? speakWithBrowserVoice(cleaned, mySeq) : false;
          if (!spokeLocal && !isAutomatic) {
            setVoiceError(payload.error ?? 'Could not generate Magnus voice.');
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
          const spokeLocal = isAutomatic ? speakWithBrowserVoice(cleaned, mySeq) : false;
          if (!spokeLocal && !isAutomatic) {
            setVoiceError('Unable to play voice audio right now.');
          }
          if (!spokeLocal) setIsPlayingVoice(false);
        }
      } finally {
        if (mySeq === speechSeqRef.current) {
          setIsGeneratingVoice(false);
        }
      }
    },
    [stopAudio, speakWithBrowserVoice, playAudioUrl]
  );

  // Automatically play a fresh, non-repeating pre-made Magnus voice clip after every move (only when Magnus is ON)
  useEffect(() => {
    if (!magnusEnabled || !autoSpeak || moveTriggerId === 0) return;
    if (lastSpokenTriggerRef.current === moveTriggerId) return;

    const isBattleMove = Boolean(activeBattleReaction);
    const delayMs = isBattleMove ? 60 : 180;

    const timer = window.setTimeout(() => {
      lastSpokenTriggerRef.current = moveTriggerId;

      if (activeBattleReaction) {
        void speakCustomText(activeBattleReaction.commentary, activeBattleReaction.mood, true);
        return;
      }

      const clip = getMagnusClipById(magnusAnalysis.emotion.voiceClipId);
      if (clip) {
        void playPremadeClip(clip, true);
      } else {
        void speakCustomText(magnusAnalysis.emotion.thought, magnusAnalysis.emotion.label, true);
      }
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [
    magnusEnabled,
    autoSpeak,
    moveTriggerId,
    activeBattleReaction,
    magnusAnalysis.emotion.voiceClipId,
    magnusAnalysis.emotion.thought,
    magnusAnalysis.emotion.label,
    playPremadeClip,
    speakCustomText,
  ]);

  const requestCritique = useCallback(
    async (customQuestion?: string) => {
      if (!magnusEnabled) return;
      setIsLoadingCoach(true);
      setCoachError(null);
      setVoiceError(null);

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
          setCoachError(payload.error ?? 'Magnus Carlsen AI could not analyze this board.');
          return;
        }

        const nextData: CoachResponseData = {
          mood: payload.mood ?? magnusAnalysis.emotion.label,
          spokenFeedback: payload.spokenFeedback,
          problems: Array.isArray(payload.problems) ? payload.problems : [],
          practicalTip: payload.practicalTip ?? '',
        };

        setCoachData(nextData);
        setCoachFen(fen);

        if (autoSpeak && magnusEnabled) {
          void speakCustomText(nextData.spokenFeedback, nextData.mood, false);
        }
      } catch {
        setCoachError('Network error while asking Magnus Carlsen AI.');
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
      magnusAnalysis,
      evalLabel,
      localProblems,
      autoSpeak,
      speakCustomText,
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
    } else if (activeBattleReaction) {
      void speakCustomText(activeBattleReaction.commentary, activeBattleReaction.mood, false);
    } else if (matchedClip) {
      void playPremadeClip(matchedClip, false);
    } else {
      void speakCustomText(displayedSpeech, displayedMood, false);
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
            Voice clip: <span className="font-medium text-slate-700 dark:text-slate-300">{matchedClip.title}</span>
            <span aria-hidden="true"> · </span>
            <span className="font-mono tabular-nums">{MAGNUS_VOICE_CLIPS.length} pre-made clips</span>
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

      {/* Expandable Pre-Made Magnus Voice Library (48 authentic clips!) */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 overflow-hidden">
        <button
          type="button"
          onClick={() => setShowVoiceBank((v) => !v)}
          aria-expanded={showVoiceBank}
          data-testid="toggle-voice-bank-btn"
          className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
        >
          <span>
            Pre-Made Magnus Voices ({MAGNUS_VOICE_CLIPS.length})
            {cachedClipIds.size > 0 && (
              <span className="text-slate-400 dark:text-slate-500 font-normal">
                {' '}· {cachedClipIds.size} cached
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

      {/* Ask Magnus a follow-up question */}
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
    </section>
  );
};
