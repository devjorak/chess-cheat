import React, { useEffect, useState } from 'react';
import { Play, SlidersHorizontal, Volume2 } from 'lucide-react';
import { PieceColor } from '../types/chess';
import { EnginePersona } from '../engine/magnusEngine';
import { ArTriggerMode } from '../engine/arTurnTracker';
import {
  MagnusVoiceSettings,
} from '../utils/magnusVoiceSynth';
import { speakMagnusMoveReal } from '../utils/magnusVoiceEngine';

interface QuickSetupBarProps {
  playerSide: PieceColor;
  onPlayerSideChange: (side: PieceColor) => void;
  enginePersona: EnginePersona;
  onEnginePersonaChange: (persona: EnginePersona) => void;
  triggerMode: ArTriggerMode;
  onTriggerModeChange: (mode: ArTriggerMode) => void;
  magnusEnabled: boolean;
  onToggleMagnusEnabled: () => void;
  voiceSettings: MagnusVoiceSettings;
  onVoiceSettingsChange: (next: MagnusVoiceSettings) => void;
  topMoveLabel: string | null;
  topMoveUci: string | null;
  shouldShowBestMove: boolean;
  onPlayBestMove: () => void;
  onSubmitMoveOrFen: (raw: string) => { ok: boolean; error?: string };
}

export const QuickSetupBar: React.FC<QuickSetupBarProps> = ({
  playerSide,
  onPlayerSideChange,
  enginePersona,
  onEnginePersonaChange,
  triggerMode,
  onTriggerModeChange,
  magnusEnabled,
  onToggleMagnusEnabled,
  voiceSettings,
  onVoiceSettingsChange,
  topMoveLabel,
  topMoveUci,
  shouldShowBestMove,
  onPlayBestMove,
  onSubmitMoveOrFen,
}) => {
  const [inputVal, setInputVal] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [showVars, setShowVars] = useState(false);
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const load = () => {
      const list = window.speechSynthesis.getVoices();
      if (list.length > 0) setAvailableVoices(list);
    };
    load();
    window.speechSynthesis.onvoiceschanged = load;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inputVal.trim();
    if (!trimmed) return;
    const res = onSubmitMoveOrFen(trimmed);
    if (!res.ok) {
      setInputError(res.error ?? 'Enter a legal move (like e4, Nf3, O-O) or a valid FEN.');
      return;
    }
    setInputError(null);
    setInputVal('');
  };

  return (
    <div
      className="w-full max-w-[616px] mt-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-3 space-y-2.5"
      data-testid="quick-setup-bar"
    >
      {/* Row 1: Fast Move / FEN Input + 1-Click Apply Best Move + Variables Toggle */}
      <div className="flex flex-wrap items-center gap-2">
        <form onSubmit={handleSubmit} className="flex-1 min-w-[190px] flex items-center gap-1.5">
          <label htmlFor="quick-move-fen-input" className="sr-only">
            Type a move (e4, Nf3) or paste a FEN position
          </label>
          <input
            id="quick-move-fen-input"
            type="text"
            value={inputVal}
            onChange={(e) => {
              setInputVal(e.target.value);
              if (inputError) setInputError(null);
            }}
            placeholder="Type move (e4, Nf3, O-O) or paste FEN..."
            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          <button
            type="submit"
            className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            Go
          </button>
        </form>

        {shouldShowBestMove && topMoveLabel && topMoveUci ? (
          <button
            type="button"
            onClick={onPlayBestMove}
            data-testid="apply-best-move-btn"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-emerald-600 text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3 h-3" aria-hidden="true" />
            Play {topMoveLabel}
          </button>
        ) : (
          <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            Waiting for opponent...
          </span>
        )}

        <button
          type="button"
          onClick={() => setShowVars((v) => !v)}
          aria-expanded={showVars}
          data-testid="toggle-variables-btn"
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
            showVars
              ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
          Variables
        </button>
      </div>

      {inputError && (
        <p className="text-xs text-rose-600 dark:text-rose-400" role="alert">
          {inputError}
        </p>
      )}

      {/* Expandable Site Variables Drawer (Persisted locally for GitHub Pages standalone use) */}
      {showVars && (
        <div
          className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs"
          data-testid="site-variables-panel"
        >
          <div className="space-y-1.5">
            <span className="font-semibold text-slate-800 dark:text-slate-200 block">
              Engine &amp; Your Side
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onEnginePersonaChange('stockfish')}
                aria-pressed={enginePersona === 'stockfish'}
                className={`flex-1 py-1.5 px-2 rounded-md border font-medium transition-colors whitespace-nowrap ${
                  enginePersona === 'stockfish'
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                }`}
              >
                Stockfish
              </button>
              <button
                type="button"
                onClick={() => onEnginePersonaChange('magnus')}
                aria-pressed={enginePersona === 'magnus'}
                className={`flex-1 py-1.5 px-2 rounded-md border font-medium transition-colors whitespace-nowrap ${
                  enginePersona === 'magnus'
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                }`}
              >
                Magnus
              </button>
              <button
                type="button"
                onClick={() => onPlayerSideChange(playerSide === 'w' ? 'b' : 'w')}
                className="py-1.5 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 font-medium whitespace-nowrap"
              >
                {playerSide === 'w' ? 'White' : 'Black'}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="font-semibold text-slate-800 dark:text-slate-200 block">
              When to Show Best Move
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onTriggerModeChange('opponent_only')}
                aria-pressed={triggerMode === 'opponent_only'}
                className={`flex-1 py-1.5 px-2 rounded-md border font-medium transition-colors whitespace-nowrap ${
                  triggerMode === 'opponent_only'
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                }`}
              >
                After Opponent
              </button>
              <button
                type="button"
                onClick={() => onTriggerModeChange('both_turns')}
                aria-pressed={triggerMode === 'both_turns'}
                className={`flex-1 py-1.5 px-2 rounded-md border font-medium transition-colors whitespace-nowrap ${
                  triggerMode === 'both_turns'
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                }`}
              >
                Both Turns
              </button>
            </div>
          </div>

          <div className="sm:col-span-2 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                Real Magnus Carlsen Voice (Bundled Offline · Every Chess Move)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onToggleMagnusEnabled}
                  aria-pressed={magnusEnabled}
                  className={`px-2.5 py-1 rounded-md border font-medium whitespace-nowrap ${
                    magnusEnabled
                      ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-300 dark:border-slate-700 text-slate-500'
                  }`}
                >
                  Magnus Voice: {magnusEnabled ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  data-testid="test-magnus-voice-btn"
                  onClick={() =>
                    void speakMagnusMoveReal({
                      san: 'Nf3',
                      toSquare: 'f3',
                      category: 'opening_setup',
                      preferredClipId: 'op_01',
                      includeMoveCallout: true,
                      includeReactionClip: true,
                      seed: `test-${Date.now()}`,
                      settings: voiceSettings,
                    })
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Test Voice
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onVoiceSettingsChange({ ...voiceSettings, voiceMode: 'always_magnus' })
                }
                aria-pressed={voiceSettings.voiceMode !== 'hybrid_browser'}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                  voiceSettings.voiceMode !== 'hybrid_browser'
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                }`}
              >
                Real Magnus Voice Always
              </button>
              <button
                type="button"
                onClick={() =>
                  onVoiceSettingsChange({ ...voiceSettings, voiceMode: 'hybrid_browser' })
                }
                aria-pressed={voiceSettings.voiceMode === 'hybrid_browser'}
                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors whitespace-nowrap ${
                  voiceSettings.voiceMode === 'hybrid_browser'
                    ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                }`}
              >
                Allow Browser Fallback (Q&amp;A)
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                  Voice Pitch ({voiceSettings.pitch.toFixed(2)})
                </span>
                <input
                  type="range"
                  min={0.65}
                  max={1.2}
                  step={0.02}
                  value={voiceSettings.pitch}
                  onChange={(e) =>
                    onVoiceSettingsChange({
                      ...voiceSettings,
                      pitch: Number(e.target.value),
                    })
                  }
                  className="w-full accent-emerald-600"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                  Voice Speed ({voiceSettings.rate.toFixed(2)}x)
                </span>
                <input
                  type="range"
                  min={0.78}
                  max={1.28}
                  step={0.02}
                  value={voiceSettings.rate}
                  onChange={(e) =>
                    onVoiceSettingsChange({
                      ...voiceSettings,
                      rate: Number(e.target.value),
                    })
                  }
                  className="w-full accent-emerald-600"
                />
              </label>

              {voiceSettings.voiceMode === 'hybrid_browser' && (
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    Fallback Browser Voice (only for offline Q&amp;A)
                  </span>
                  <select
                    value={voiceSettings.voiceName}
                    onChange={(e) =>
                      onVoiceSettingsChange({
                        ...voiceSettings,
                        voiceName: e.target.value,
                      })
                    }
                    className="w-full px-2 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="">Auto (Deep Baritone)</option>
                    {availableVoices.map((v) => (
                      <option key={`${v.name}-${v.lang}`} value={v.name}>
                        {v.name} ({v.lang})
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
