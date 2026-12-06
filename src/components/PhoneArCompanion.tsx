import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  ArrowLeft,
  Camera,
  Crosshair,
  Headphones,
  Loader2,
  Play,
  Radio,
  Scan,
  Smartphone,
  VideoOff,
} from 'lucide-react';
import { PieceColor } from '../types/chess';
import { formatEvalScore } from '../engine/chessEngine';
import { BoardCorners, DEFAULT_BOARD_CORNERS } from '../engine/arHomography';
import { ArTriggerMode, evaluateArSuggestionGate } from '../engine/arTurnTracker';
import { EnginePersona, analyzeBothEnginesFast } from '../engine/magnusEngine';
import { formatGlassesCallout } from '../engine/glassesAudio';
import { isBackendLikelyAvailable, resolveApiUrl, resolveWsUrl } from '../utils/runtimeEnv';
import { scanBoardImageLocally } from '../engine/clientBoardScanner';
import { speakMagnusMoveReal } from '../utils/magnusVoiceEngine';
import { ArBoardOverlay, ArOverlayArrow } from './ArBoardOverlay';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

interface SharedArState {
  fen?: string;
  orientation?: PieceColor;
  corners?: BoardCorners;
  arrows?: ArOverlayArrow[];
  shouldShowArrows?: boolean;
  enginePersona?: EnginePersona;
  triggerMode?: ArTriggerMode;
  gateHeadline?: string;
  gateSublabel?: string;
  boardStyleLabel?: string;
}

interface PhoneArCompanionProps {
  initialRoomCode: string;
  customBackendUrl: string;
  onExitToDesktop: () => void;
}

export const PhoneArCompanion: React.FC<PhoneArCompanionProps> = ({
  initialRoomCode,
  customBackendUrl,
  onExitToDesktop,
}) => {
  const [roomInput, setRoomInput] = useState(initialRoomCode.toUpperCase());
  const [connectedRoom, setConnectedRoom] = useState<string | null>(null);
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'disconnected'>('disconnected');
  const [laptopConnected, setLaptopConnected] = useState(false);

  // Standalone phone controls (works directly on GitHub Pages on any phone with NO laptop!)
  const [localFen, setLocalFen] = useState<string>(START_FEN);
  const [localEngine, setLocalEngine] = useState<EnginePersona>('stockfish');
  const [localPlayerSide, setLocalPlayerSide] = useState<PieceColor>('w');
  const [localTriggerMode, setLocalTriggerMode] = useState<ArTriggerMode>('opponent_only');
  const [lastOpponentMoveSan, setLastOpponentMoveSan] = useState<string | null>(null);
  const [glassesAudioOn, setGlassesAudioOn] = useState<boolean>(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanMessage, setScanMessage] = useState<string | null>(null);
  const [isCalibrating, setIsCalibrating] = useState(false);
  const [corners, setCorners] = useState<BoardCorners>(DEFAULT_BOARD_CORNERS);

  const [sharedState, setSharedState] = useState<SharedArState | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastSpokenRef = useRef<string>('');

  // Standalone local engine analysis (runs 100% on-device inside mobile browser)
  const localAnalysis = useMemo(
    () =>
      analyzeBothEnginesFast({
        fen: localFen,
        prevFen: null,
        lastMove: null,
        playerSide: localPlayerSide,
      }),
    [localFen, localPlayerSide]
  );

  const localActiveEngine =
    localEngine === 'magnus' ? localAnalysis.magnus : localAnalysis.stockfish;
  const localActiveTurn: PieceColor = localActiveEngine.current.turn;

  const localGate = useMemo(
    () =>
      evaluateArSuggestionGate({
        activeTurn: localActiveTurn,
        playerSide: localPlayerSide,
        triggerMode: localTriggerMode,
        lastOpponentMoveSan,
      }),
    [localActiveTurn, localPlayerSide, localTriggerMode, lastOpponentMoveSan]
  );

  const localArrows: ArOverlayArrow[] = useMemo(() => {
    if (localActiveEngine.current.status !== 'ready') return [];
    return localActiveEngine.current.lines.slice(0, 2).map((line, idx) => ({
      from: line.bestFrom,
      to: line.bestTo,
      san: line.bestSan,
      evalLabel: formatEvalScore(line.scoreCp, line.mate),
      isPrimary: idx === 0,
    }));
  }, [localActiveEngine]);

  const useRemoteState = laptopConnected && sharedState !== null;
  const displayOrientation: PieceColor = useRemoteState
    ? (sharedState.orientation ?? localPlayerSide)
    : localPlayerSide;
  const displayArrows: ArOverlayArrow[] = useRemoteState
    ? (sharedState.arrows ?? [])
    : localArrows;
  const displayShowArrows: boolean = useRemoteState
    ? Boolean(sharedState.shouldShowArrows)
    : localGate.shouldShowArrows;
  const displayEngine: EnginePersona = useRemoteState
    ? (sharedState.enginePersona ?? localEngine)
    : localEngine;
  const displayHeadline = useRemoteState
    ? (sharedState.gateHeadline ?? 'Linked to Laptop AR')
    : localGate.headline;
  const displaySublabel = useRemoteState
    ? (sharedState.gateSublabel ?? 'Live AR moves synced from laptop')
    : localGate.sublabel;

  // Speak discreet move callouts in real Magnus Carlsen voice straight from phone
  useEffect(() => {
    if (!glassesAudioOn || !displayShowArrows) return;
    const topArrow = displayArrows[0];
    if (!topArrow) return;
    const key = `${localFen}|${topArrow.san}|${displayEngine}`;
    if (key === lastSpokenRef.current) return;
    lastSpokenRef.current = key;
    void speakMagnusMoveReal({
      san: topArrow.san,
      toSquare: topArrow.to,
      category: localAnalysis.magnus.emotion.voiceCategory,
      preferredClipId: localAnalysis.magnus.emotion.voiceClipId,
      includeMoveCallout: true,
      includeReactionClip: false,
      seed: key,
    });
  }, [
    glassesAudioOn,
    displayShowArrows,
    displayArrows,
    localFen,
    displayEngine,
    localAnalysis.magnus.emotion.voiceCategory,
    localAnalysis.magnus.emotion.voiceClipId,
  ]);

  const captureCurrentFrame = useCallback((quality = 0.72, maxWidth = 720): string | null => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0) return null;
    const scale = Math.min(1, maxWidth / video.videoWidth);
    const w = Math.max(320, Math.round(video.videoWidth * scale));
    const h = Math.max(240, Math.round(video.videoHeight * scale));

    let canvas = captureCanvasRef.current;
    if (!canvas) {
      canvas = document.createElement('canvas');
      captureCanvasRef.current = canvas;
    }
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', quality);
  }, []);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const startRearCamera = useCallback(async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not available in this browser context.');
      return;
    }
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraActive(true);
    } catch {
      setCameraError('Allow camera permission on your phone to start live AR viewing.');
    }
  }, [stopCamera]);

  const handleStepLocalMove = useCallback(() => {
    const line = localActiveEngine.current.lines[0];
    if (!line) return;
    try {
      const chess = new Chess(localFen);
      const moved = chess.move({ from: line.bestFrom, to: line.bestTo, promotion: 'q' });
      if (!moved) return;
      if (moved.color !== localPlayerSide) {
        setLastOpponentMoveSan(moved.san);
      } else {
        setLastOpponentMoveSan(null);
      }
      setLocalFen(chess.fen());
    } catch {
      // Ignore invalid local step
    }
  }, [localActiveEngine, localFen, localPlayerSide]);

  const sendLiveScan = useCallback(async () => {
    const frame = captureCurrentFrame(0.88, 960);
    if (!frame) {
      setScanMessage('Start the phone camera first before scanning.');
      return;
    }
    setIsScanning(true);
    setScanMessage('Scanning chessboard...');
    try {
      if (!isBackendLikelyAvailable(customBackendUrl)) {
        const localRes = await scanBoardImageLocally(frame, localPlayerSide, 'auto');
        setLocalFen(localRes.fen);
        setScanMessage(`Standalone scan: ${localRes.boardAppearance.style} (${localRes.pieceCount} pieces)`);
        return;
      }

      const res = await fetch(resolveApiUrl('/api/ar-scan-board', customBackendUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl: frame,
          orientationHint: localPlayerSide,
          turnHint: 'auto',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        fen?: string;
        orientation?: PieceColor;
        boardCorners?: BoardCorners;
        boardAppearance?: { style?: string };
        error?: string;
      };
      if (!res.ok || !data.fen) {
        const localRes = await scanBoardImageLocally(frame, localPlayerSide, 'auto');
        setLocalFen(localRes.fen);
        setScanMessage(`Standalone scan: ${localRes.boardAppearance.style} (${localRes.pieceCount} pieces)`);
        return;
      }
      const nextCorners = data.boardCorners ?? corners;
      setCorners(nextCorners);
      setLocalFen(data.fen);
      setScanMessage(`Locked: ${data.boardAppearance?.style ?? 'Chessboard'}`);
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'ar:state',
            state: {
              ...(sharedState ?? {}),
              fen: data.fen,
              orientation: data.orientation ?? localPlayerSide,
              corners: nextCorners,
              boardStyleLabel: data.boardAppearance?.style,
              fromPhoneScan: true,
            },
          })
        );
      }
    } catch {
      try {
        const localRes = await scanBoardImageLocally(frame, localPlayerSide, 'auto');
        setLocalFen(localRes.fen);
        setScanMessage(`Standalone scan: ${localRes.boardAppearance.style} (${localRes.pieceCount} pieces)`);
      } catch {
        setScanMessage('Using on-device Stockfish & Magnus engines on your phone.');
      }
    } finally {
      setIsScanning(false);
    }
  }, [captureCurrentFrame, corners, sharedState, customBackendUrl, localPlayerSide]);

  const connectRoom = useCallback(
    (code: string) => {
      const cleaned = code.trim().toUpperCase();
      if (!/^[A-Z0-9]{4,8}$/.test(cleaned)) return;

      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }

      setWsStatus('connecting');
      const ws = new WebSocket(resolveWsUrl('/ws/ar', customBackendUrl));
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'join', roomCode: cleaned, role: 'phone' }));
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
          if (msg.type === 'joined') {
            setWsStatus('connected');
            setConnectedRoom(cleaned);
            if (msg.state && typeof msg.state === 'object') {
              const st = msg.state as SharedArState;
              setSharedState((prev) => ({ ...(prev ?? {}), ...st }));
              if (st.corners) setCorners(st.corners);
            }
          } else if (msg.type === 'presence') {
            setLaptopConnected(Boolean(msg.laptopConnected));
          } else if (msg.type === 'ar:state' && msg.state && typeof msg.state === 'object') {
            const st = msg.state as SharedArState;
            setSharedState((prev) => ({ ...(prev ?? {}), ...st }));
            if (st.corners) setCorners(st.corners);
          } else if (msg.type === 'ar:request-scan') {
            void sendLiveScan();
          }
        } catch {
          // Ignore malformed relay messages
        }
      };

      ws.onerror = () => {
        setWsStatus('disconnected');
      };

      ws.onclose = () => {
        setWsStatus('disconnected');
        setLaptopConnected(false);
      };
    },
    [sendLiveScan, customBackendUrl]
  );

  // Auto-join when opened via QR code link (?mode=phone&room=XXXX)
  useEffect(() => {
    if (initialRoomCode && /^[A-Z0-9]{4,8}$/i.test(initialRoomCode)) {
      connectRoom(initialRoomCode);
    }
    return () => {
      stopCamera();
      if (wsRef.current) wsRef.current.close();
    };
  }, [initialRoomCode, connectRoom, stopCamera]);

  // Stream throttled live frames from phone camera to laptop over WebSocket
  useEffect(() => {
    if (!cameraActive || wsStatus !== 'connected') return;
    const interval = window.setInterval(() => {
      if (wsRef.current?.readyState !== WebSocket.OPEN) return;
      const frame = captureCurrentFrame(0.58, 640);
      if (frame) {
        wsRef.current.send(JSON.stringify({ type: 'phone:frame', frame }));
      }
    }, 500);
    return () => window.clearInterval(interval);
  }, [cameraActive, wsStatus, captureCurrentFrame]);

  const topDisplayArrow = displayArrows[0] ?? null;

  return (
    <div
      className="min-h-screen flex flex-col bg-[#090D14] text-slate-100"
      data-testid="phone-ar-companion"
    >
      {/* Compact Mobile Header (well under 15% mobile height cap) */}
      <header className="h-12 px-3 flex items-center justify-between gap-2 border-b border-slate-800 bg-[#0E131D]">
        <button
          type="button"
          onClick={onExitToDesktop}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          Back
        </button>

        <div className="flex items-center gap-1.5 text-xs font-semibold text-white truncate">
          <Smartphone className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
          <span className="truncate">Phone AR Camera</span>
        </div>

        <span
          className={`text-[11px] font-mono whitespace-nowrap shrink-0 ${
            laptopConnected
              ? 'text-emerald-400'
              : wsStatus === 'connected'
                ? 'text-amber-400'
                : 'text-emerald-300'
          }`}
          data-testid="phone-ws-status"
        >
          {laptopConnected
            ? `Linked · ${connectedRoom}`
            : wsStatus === 'connected'
              ? 'Waiting Laptop'
              : 'Standalone AR'}
        </span>
      </header>

      {/* Live Rear Camera + AR Overlay Viewfinder */}
      <main className="flex-1 flex flex-col p-3 gap-3 max-w-xl w-full mx-auto">
        <div className="relative w-full aspect-[4/3] rounded-xl overflow-hidden border border-slate-800 bg-slate-950">
          <video
            ref={videoRef}
            playsInline
            muted
            className="w-full h-full object-cover"
          />

          {!cameraActive && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center bg-slate-950/90">
              <Camera className="w-8 h-8 text-emerald-400 mb-2" aria-hidden="true" />
              <p className="text-sm font-semibold text-white">Standalone Phone AR Ready</p>
              <p className="text-xs text-slate-400 mt-1 max-w-xs">
                Runs Stockfish &amp; Magnus directly on your phone — no laptop or USB cable needed.
                Pair Bluetooth Ray-Ban Meta glasses for open-ear move audio.
              </p>
              <button
                type="button"
                onClick={() => void startRearCamera()}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 transition-colors"
              >
                <Camera className="w-4 h-4" aria-hidden="true" />
                Start Rear Camera
              </button>
              {cameraError && (
                <p className="mt-2 text-xs text-rose-400" role="alert">
                  {cameraError}
                </p>
              )}
            </div>
          )}

          {cameraActive && (
            <ArBoardOverlay
              corners={corners}
              orientation={displayOrientation}
              arrows={displayArrows}
              shouldShowArrows={displayShowArrows}
              enginePersona={displayEngine}
              showGrid={isCalibrating}
              isCalibrating={isCalibrating}
              onCornersChange={setCorners}
              gateHeadline={displayHeadline}
              gateSublabel={displaySublabel}
              boardStyleLabel={sharedState?.boardStyleLabel ?? 'Phone Camera'}
            />
          )}
        </div>

        {/* Live Move Recommendation Bar (Visible even before camera starts) */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/80 px-3.5 py-2.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white truncate">
              {displayShowArrows && topDisplayArrow
                ? `${displayEngine === 'magnus' ? 'Magnus' : 'Stockfish'}: ${topDisplayArrow.san} (${topDisplayArrow.evalLabel})`
                : displayHeadline}
            </p>
            <p className="text-[11px] text-slate-400 truncate">{displaySublabel}</p>
          </div>
          {!useRemoteState && (
            <button
              type="button"
              onClick={handleStepLocalMove}
              className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-700 bg-slate-950 text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Play className="w-3 h-3" aria-hidden="true" />
              {localActiveTurn === localPlayerSide ? 'My Move' : 'Opp Move'}
            </button>
          )}
        </div>

        {/* Mobile Touch Controls */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => void sendLiveScan()}
            disabled={isScanning || !cameraActive}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-45 transition-colors whitespace-nowrap"
          >
            {isScanning ? (
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
            ) : (
              <Scan className="w-4 h-4" aria-hidden="true" />
            )}
            Scan Board
          </button>

          <button
            type="button"
            onClick={() => setIsCalibrating((v) => !v)}
            className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              isCalibrating
                ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                : 'border-slate-700 bg-slate-900 text-slate-200'
            }`}
          >
            <Crosshair className="w-4 h-4" aria-hidden="true" />
            {isCalibrating ? 'Done Grid' : 'Align 4x'}
          </button>

          <button
            type="button"
            onClick={() => (cameraActive ? stopCamera() : void startRearCamera())}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-700 bg-slate-900 text-slate-200 whitespace-nowrap"
          >
            {cameraActive ? (
              <>
                <VideoOff className="w-4 h-4" aria-hidden="true" />
                Stop Cam
              </>
            ) : (
              <>
                <Camera className="w-4 h-4" aria-hidden="true" />
                Camera
              </>
            )}
          </button>
        </div>

        {/* Standalone Engine, Trigger & Ray-Ban Meta Bluetooth Audio Controls */}
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <div className="flex rounded-lg bg-slate-950 p-1 border border-slate-800">
              <button
                type="button"
                onClick={() => setLocalEngine('stockfish')}
                aria-pressed={localEngine === 'stockfish'}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  localEngine === 'stockfish'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400'
                }`}
              >
                Stockfish
              </button>
              <button
                type="button"
                onClick={() => setLocalEngine('magnus')}
                aria-pressed={localEngine === 'magnus'}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  localEngine === 'magnus'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400'
                }`}
              >
                Magnus
              </button>
            </div>

            <div className="flex rounded-lg bg-slate-950 p-1 border border-slate-800">
              <button
                type="button"
                onClick={() => setLocalPlayerSide('w')}
                aria-pressed={localPlayerSide === 'w'}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  localPlayerSide === 'w' ? 'bg-slate-800 text-white' : 'text-slate-400'
                }`}
              >
                White
              </button>
              <button
                type="button"
                onClick={() => setLocalPlayerSide('b')}
                aria-pressed={localPlayerSide === 'b'}
                className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  localPlayerSide === 'b' ? 'bg-slate-800 text-white' : 'text-slate-400'
                }`}
              >
                Black
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex-1 flex rounded-lg bg-slate-950 p-1 border border-slate-800">
              <button
                type="button"
                onClick={() => setLocalTriggerMode('opponent_only')}
                aria-pressed={localTriggerMode === 'opponent_only'}
                className={`flex-1 py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                  localTriggerMode === 'opponent_only'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400'
                }`}
              >
                After Opponent
              </button>
              <button
                type="button"
                onClick={() => setLocalTriggerMode('both_turns')}
                aria-pressed={localTriggerMode === 'both_turns'}
                className={`flex-1 py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap ${
                  localTriggerMode === 'both_turns'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400'
                }`}
              >
                Both Turns
              </button>
            </div>

            <button
              type="button"
              onClick={() => setGlassesAudioOn((v) => !v)}
              aria-pressed={glassesAudioOn}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                glassesAudioOn
                  ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                  : 'border-slate-700 bg-slate-950 text-slate-300'
              }`}
            >
              <Headphones className="w-3.5 h-3.5" aria-hidden="true" />
              Meta Audio {glassesAudioOn ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        {scanMessage && (
          <p className="text-xs text-emerald-300 text-center">{scanMessage}</p>
        )}

        {/* Optional Pair to Laptop Room Box */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            connectRoom(roomInput);
          }}
          className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2"
        >
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-white inline-flex items-center gap-1.5">
              <Radio className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              Optional Laptop Relay Room
            </span>
            <span className="text-[11px] text-slate-400">Self-Hosted / Wi-Fi</span>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="phone-room-code" className="sr-only">
              Enter 6-character laptop room code
            </label>
            <input
              id="phone-room-code"
              type="text"
              value={roomInput}
              onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
              placeholder="Room code (optional)"
              maxLength={8}
              className="flex-1 min-w-0 px-3 py-2.5 text-sm font-mono uppercase rounded-lg bg-slate-950 border border-slate-700 text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <button
              type="submit"
              className="min-h-[44px] px-4 py-2 text-xs font-semibold rounded-lg bg-slate-100 text-slate-900 hover:bg-white transition-colors whitespace-nowrap shrink-0"
            >
              Connect
            </button>
          </div>
        </form>
      </main>
    </div>
  );
};
