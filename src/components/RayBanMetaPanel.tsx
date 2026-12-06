import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Glasses,
  Headphones,
  MonitorPlay,
  Radio,
  Square,
  Volume2,
} from 'lucide-react';
import {
  GlassesAudioVerbosity,
  buildMetaDatBridgeSample,
  formatGlassesCallout,
} from '../engine/glassesAudio';
import { EnginePersona } from '../engine/magnusEngine';
import { ArTriggerMode } from '../engine/arTurnTracker';
import { PieceColor } from '../types/chess';
import { isBackendLikelyAvailable, resolveApiUrl } from '../utils/runtimeEnv';

interface RayBanMetaPanelProps {
  roomCode: string;
  customBackendUrl: string;
  isScreenCapturing: boolean;
  screenCaptureError: string | null;
  onStartScreenCapture: () => void;
  onStopScreenCapture: () => void;
  glassesAudioEnabled: boolean;
  onToggleGlassesAudio: () => void;
  audioVerbosity: GlassesAudioVerbosity;
  onChangeVerbosity: (v: GlassesAudioVerbosity) => void;
  onSpeakText: (text: string) => void;
  fen: string;
  enginePersona: EnginePersona;
  playerSide: PieceColor;
  triggerMode: ArTriggerMode;
  topMove: {
    san: string;
    from: string;
    to: string;
    scoreCp: number;
    mate: number | null;
  } | null;
  magnusLine: string | null;
  openingName: string | null;
  glassesConnected: boolean;
}

export const RayBanMetaPanel: React.FC<RayBanMetaPanelProps> = ({
  roomCode,
  customBackendUrl,
  isScreenCapturing,
  screenCaptureError,
  onStartScreenCapture,
  onStopScreenCapture,
  glassesAudioEnabled,
  onToggleGlassesAudio,
  audioVerbosity,
  onChangeVerbosity,
  onSpeakText,
  fen,
  enginePersona,
  playerSide,
  triggerMode,
  topMove,
  magnusLine,
  openingName,
  glassesConnected,
}) => {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showDatPayload, setShowDatPayload] = useState<boolean>(false);
  const [bridgeTestResult, setBridgeTestResult] = useState<string | null>(null);
  const [testingBridge, setTestingBridge] = useState<boolean>(false);

  const previewCallout = useMemo(() => {
    if (!topMove) return 'Position ready. Waiting for next move.';
    return formatGlassesCallout({
      san: topMove.san,
      from: topMove.from,
      to: topMove.to,
      scoreCp: topMove.scoreCp,
      mate: topMove.mate,
      enginePersona,
      verbosity: audioVerbosity,
      magnusLine,
      openingName,
    });
  }, [topMove, enginePersona, audioVerbosity, magnusLine, openingName]);

  const originBase = useMemo(() => {
    if (customBackendUrl) return customBackendUrl;
    if (typeof window !== 'undefined') return window.location.origin;
    return 'http://localhost:3000';
  }, [customBackendUrl]);

  const datBridge = useMemo(
    () => buildMetaDatBridgeSample(originBase, roomCode || 'META26'),
    [originBase, roomCode]
  );

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard blocked in restricted browser contexts
    }
  };

  const handleTestDatBridge = async () => {
    setTestingBridge(true);
    setBridgeTestResult(null);
    if (!isBackendLikelyAvailable(customBackendUrl)) {
      setBridgeTestResult(
        'Static hosting detected — Bluetooth Open-Ear Audio & POV Capture work directly in your browser. Link a Node backend in GitHub Host to enable the live DAT SDK webhook.'
      );
      setTestingBridge(false);
      return;
    }
    try {
      const res = await fetch(resolveApiUrl('/api/glasses/frame', customBackendUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomCode: roomCode || 'META26',
          fen,
          enginePersona,
          playerSide,
          triggerMode,
          audioVerbosity,
        }),
      });
      if (!res.ok) {
        setBridgeTestResult(
          'Static hosting detected — run the Node server (or link your self-hosted backend in GitHub Host) to use the live DAT SDK endpoint.'
        );
        return;
      }
      const data = (await res.json()) as {
        bestMoveSan?: string | null;
        spokenCallout?: string;
        shouldShowMove?: boolean;
      };
      setBridgeTestResult(
        data.shouldShowMove && data.bestMoveSan
          ? `DAT Bridge live · Move ${data.bestMoveSan} · Audio: "${data.spokenCallout}"`
          : `DAT Bridge live · ${data.spokenCallout ?? 'Waiting for opponent move.'}`
      );
    } catch {
      setBridgeTestResult(
        'No backend server reachable (normal on static GitHub Pages). Bluetooth Open-Ear Audio & POV Capture still work directly in your browser.'
      );
    } finally {
      setTestingBridge(false);
    }
  };

  return (
    <div
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520] p-4 space-y-4"
      data-testid="rayban-meta-panel"
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-2">
            <Glasses className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            Ray-Ban Meta Smart Glasses
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Capture a live glasses POV call right now, stream discreet move callouts to open-ear
            Bluetooth speakers, or connect a future Meta Wearables DAT SDK companion app.
          </p>
        </div>

        <span className="text-xs font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
          {glassesConnected
            ? 'DAT Companion Linked'
            : isScreenCapturing
              ? 'POV Window Active'
              : 'Bluetooth & POV Ready'}
        </span>
      </div>

      {/* 1. Live POV Video Call / Screen Capture (Works Today) */}
      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            1. Live POV Video Call Capture (Works Today)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Start a WhatsApp, Messenger, or Instagram video call from your Ray-Ban Meta camera,
            open it on this computer, and capture that window to lock AR arrows onto your glasses
            POV.
          </p>
        </div>
        {isScreenCapturing ? (
          <button
            type="button"
            onClick={onStopScreenCapture}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 whitespace-nowrap shrink-0"
          >
            <Square className="w-3.5 h-3.5" aria-hidden="true" />
            Stop POV Capture
          </button>
        ) : (
          <button
            type="button"
            onClick={onStartScreenCapture}
            data-testid="capture-glasses-pov-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0"
          >
            <MonitorPlay className="w-3.5 h-3.5" aria-hidden="true" />
            Capture Glasses Feed
          </button>
        )}
      </div>

      {screenCaptureError && (
        <p className="text-xs text-amber-600 dark:text-amber-400" role="alert">
          {screenCaptureError}
        </p>
      )}

      {/* 2. Open-Ear Bluetooth Audio Callouts (Works Today, Hands-Free) */}
      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
              <Headphones className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              2. Open-Ear Bluetooth Audio Callouts
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Pair your Ray-Ban Meta glasses via Bluetooth. Moves are whispered only when allowed by
              your turn trigger ({triggerMode === 'opponent_only' ? 'After Opponent Moves' : 'Both Turns'}).
            </p>
          </div>

          <button
            type="button"
            onClick={onToggleGlassesAudio}
            aria-pressed={glassesAudioEnabled}
            data-testid="glasses-audio-toggle"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors whitespace-nowrap ${
              glassesAudioEnabled
                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
            }`}
          >
            <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
            Glasses Audio: {glassesAudioEnabled ? 'ON' : 'OFF'}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="inline-flex items-center gap-1 p-1 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            role="group"
            aria-label="Glasses audio callout style"
          >
            {(
              [
                { id: 'short', label: 'Short Move' },
                { id: 'tactical', label: 'Tactical' },
                { id: 'magnus', label: 'Full Magnus' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeVerbosity(opt.id)}
                aria-pressed={audioVerbosity === opt.id}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  audioVerbosity === opt.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onSpeakText(previewCallout)}
            data-testid="test-glasses-audio-btn"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
            Test Glasses Audio
          </button>
        </div>

        <p
          className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-md px-3 py-2"
          data-testid="glasses-callout-preview"
        >
          Next spoken callout: <span className="font-medium text-slate-900 dark:text-white">&ldquo;{previewCallout}&rdquo;</span>
        </p>
      </div>

      {/* 3. Meta Wearables DAT SDK Companion Bridge (Future Native Glasses App) */}
      <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              3. Meta Wearables DAT SDK Bridge (Future Native Integration)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Ready for Android/iOS companion apps built with Meta&apos;s Device Access Toolkit.
              Stream POV frames to this endpoint or join WebSocket role <code className="font-mono">glasses</code>.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleTestDatBridge()}
              disabled={testingBridge}
              data-testid="test-dat-bridge-btn"
              className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
            >
              {testingBridge ? 'Testing...' : 'Test Bridge'}
            </button>
            <button
              type="button"
              onClick={() => setShowDatPayload((v) => !v)}
              aria-expanded={showDatPayload}
              className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {showDatPayload ? 'Hide SDK Spec' : 'SDK Endpoints'}
            </button>
          </div>
        </div>

        {bridgeTestResult && (
          <p className="text-xs text-emerald-700 dark:text-emerald-400" data-testid="dat-bridge-result">
            {bridgeTestResult}
          </p>
        )}

        {showDatPayload && (
          <div className="space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <span className="font-mono text-[11px] text-slate-800 dark:text-slate-200 truncate">
                POST {datBridge.ingestEndpoint}
              </span>
              <button
                type="button"
                onClick={() => void copyText('ingest', datBridge.ingestEndpoint)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0"
              >
                {copiedKey === 'ingest' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                {copiedKey === 'ingest' ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-md bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <span className="font-mono text-[11px] text-slate-800 dark:text-slate-200 truncate">
                WSS {datBridge.wsEndpoint} (role: &quot;glasses&quot;, room: {roomCode || 'META26'})
              </span>
              <button
                type="button"
                onClick={() => void copyText('ws', datBridge.wsEndpoint)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap shrink-0"
              >
                {copiedKey === 'ws' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                {copiedKey === 'ws' ? 'Copied' : 'Copy'}
              </button>
            </div>

            <pre className="p-3 rounded-md bg-slate-950 text-slate-200 font-mono text-[11px] overflow-x-auto border border-slate-800">
              {datBridge.sampleRequestJson}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
