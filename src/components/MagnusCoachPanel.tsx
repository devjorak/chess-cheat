import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, MessageSquare, Send, Square, Volume2, VolumeX } from 'lucide-react';
import { HistoryMove, PieceColor } from '../types/chess';
import { formatEvalScore } from '../engine/chessEngine';
import { MagnusDualAnalysis, scanBoardProblems } from '../engine/magnusEngine';
import { OpeningInfo } from '../engine/openingDetector';

interface CoachResponseData {
  mood: string;
  spokenFeedback: string;
  problems: string[];
  practicalTip: string;
}

interface MagnusCoachPanelProps {
  fen: string;
  history: HistoryMove[];
  currentPly: number;
  playerSide: PieceColor;
  opening: OpeningInfo;
  magnusAnalysis: MagnusDualAnalysis;
}

export const MagnusCoachPanel: React.FC<MagnusCoachPanelProps> = ({
  fen,
  history,
  currentPly,
  playerSide,
  opening,
  magnusAnalysis,
}) => {
  const [coachData, setCoachData] = useState<CoachResponseData | null>(null);
  const [coachFen, setCoachFen] = useState<string | null>(null);
  const [isLoadingCoach, setIsLoadingCoach] = useState(false);
  const [coachError, setCoachError] = useState<string | null>(null);

  const [question, setQuestion] = useState('');
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [isGeneratingVoice, setIsGeneratingVoice] = useState(false);
  const [isPlayingVoice, setIsPlayingVoice] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setIsPlayingVoice(false);
  }, []);

  // Stop voice playback on unmount
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  const activeCoachData = coachFen === fen ? coachData : null;
  const topLine = magnusAnalysis.current.lines[0];
  const evalLabel = topLine ? formatEvalScore(topLine.scoreCp, topLine.mate) : '0.0';

  const localProblems =
    magnusAnalysis.mistakeReport?.problems.length
      ? magnusAnalysis.mistakeReport.problems
      : scanBoardProblems(fen, playerSide);

  const displayedMood = activeCoachData?.mood ?? magnusAnalysis.emotion.label;
  const displayedSpeech = activeCoachData?.spokenFeedback ?? magnusAnalysis.emotion.thought;
  const displayedProblems =
    activeCoachData && activeCoachData.problems.length > 0
      ? activeCoachData.problems
      : localProblems;

  const speakText = useCallback(
    async (textToSpeak: string, emotionText: string) => {
      stopAudio();
      setVoiceError(null);
      setIsGeneratingVoice(true);

      try {
        const res = await fetch('/api/magnus-speak', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: textToSpeak,
            emotion: emotionText,
          }),
        });

        const payload = (await res.json().catch(() => ({}))) as {
          audioBase64?: string;
          mimeType?: string;
          error?: string;
        };

        if (!res.ok || !payload.audioBase64) {
          setVoiceError(payload.error ?? 'Could not generate Magnus voice.');
          return;
        }

        const audio = new Audio(
          `data:${payload.mimeType || 'audio/wav'};base64,${payload.audioBase64}`
        );
        audioRef.current = audio;
        audio.onended = () => {
          setIsPlayingVoice(false);
          audioRef.current = null;
        };
        audio.onerror = () => {
          setIsPlayingVoice(false);
          setVoiceError('Audio playback failed in this browser.');
          audioRef.current = null;
        };
        setIsPlayingVoice(true);
        await audio.play();
      } catch {
        setVoiceError('Unable to play voice audio right now.');
        setIsPlayingVoice(false);
      } finally {
        setIsGeneratingVoice(false);
      }
    },
    [stopAudio]
  );

  const requestCritique = useCallback(
    async (customQuestion?: string) => {
      setIsLoadingCoach(true);
      setCoachError(null);
      setVoiceError(null);

      const historySan = history.slice(0, currentPly).map((m) => m.san);
      const recommendedMoves = magnusAnalysis.current.lines
        .slice(0, 3)
        .map((l) => `${l.bestSan} (${magnusAnalysis.humanReasons[l.multipv] ?? 'practical'})`);

      try {
        const res = await fetch('/api/magnus-coach', {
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

        if (autoSpeak) {
          void speakText(nextData.spokenFeedback, nextData.mood);
        }
      } catch {
        setCoachError('Network error while asking Magnus Carlsen AI.');
      } finally {
        setIsLoadingCoach(false);
      }
    },
    [
      fen,
      history,
      currentPly,
      opening,
      playerSide,
      magnusAnalysis,
      evalLabel,
      localProblems,
      autoSpeak,
      speakText,
    ]
  );

  const handleAskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || isLoadingCoach) return;
    setQuestion('');
    void requestCritique(trimmed);
  };

  return (
    <section
      className="py-4 space-y-3"
      aria-label="Magnus Carlsen Talking AI Coach"
      data-testid="magnus-coach-panel"
    >
      {/* Header + Mood */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Magnus Carlsen AI
          </h3>
          <p
            className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate"
            data-testid="magnus-mood"
          >
            Mood: <span className="text-slate-800 dark:text-slate-200 font-medium">{displayedMood}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => setAutoSpeak((v) => !v)}
          aria-pressed={autoSpeak}
          className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
            autoSpeak
              ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          {autoSpeak ? (
            <Volume2 className="w-3 h-3" aria-hidden="true" />
          ) : (
            <VolumeX className="w-3 h-3" aria-hidden="true" />
          )}
          Auto-talk
        </button>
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
            onClick={() => void speakText(displayedSpeech, displayedMood)}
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
        <p className="text-xs leading-relaxed text-slate-800 dark:text-slate-200">
          &ldquo;{displayedSpeech}&rdquo;
        </p>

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
