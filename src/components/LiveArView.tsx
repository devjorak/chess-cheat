import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import QRCode from 'qrcode';
import {
  ArrowUpRight,
  Camera,
  Check,
  Copy,
  Crosshair,
  Eye,
  Glasses,
  Grid3x3,
  Loader2,
  MonitorPlay,
  Play,
  Power,
  QrCode,
  RefreshCw,
  Scan,
  Smartphone,
  Upload,
  Usb,
  VideoOff,
} from 'lucide-react';
import { PieceColor } from '../types/chess';
import { formatEvalScore } from '../engine/chessEngine';
import {
  BoardCorners,
  DEFAULT_BOARD_CORNERS,
  PERSPECTIVE_BOARD_CORNERS,
} from '../engine/arHomography';
import {
  AR_BOARD_STYLE_PRESETS,
  ArTriggerMode,
  BoardAppearanceInfo,
  detectBoardTransition,
  evaluateArSuggestionGate,
} from '../engine/arTurnTracker';
import { EnginePersona, analyzeBothEnginesFast } from '../engine/magnusEngine';
import { detectOpeningAndPhase } from '../engine/openingDetector';
import { ArBoardOverlay, ArOverlayArrow } from './ArBoardOverlay';
import { ArPreviewStageCanvas } from './ArPreviewStageCanvas';
import { RayBanMetaPanel } from './RayBanMetaPanel';
import {
  GlassesAudioVerbosity,
  formatGlassesCallout,
} from '../engine/glassesAudio';
import {
  buildPhoneJoinUrl,
  isBackendLikelyAvailable,
  resolveApiUrl,
  resolveWsUrl,
} from '../utils/runtimeEnv';
import { scanBoardImageLocally } from '../engine/clientBoardScanner';
import { speakMagnusMoveReal } from '../utils/magnusVoiceEngine';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export type ArInputSource = 'usb_camera' | 'phone_link' | 'rayban_meta' | 'board_studio';

interface LiveArViewProps {
  initialSource?: ArInputSource;
  customBackendUrl: string;
  magnusEnabled: boolean;
  onToggleMagnusEnabled: () => void;
  onSendToAnalysisBoard: (fen: string, orientation: PieceColor) => void;
  onOpenPhoneCompanion: (roomCode: string) => void;
}

export const LiveArView: React.FC<LiveArViewProps> = ({
  initialSource = 'usb_camera',
  customBackendUrl,
  magnusEnabled,
  onToggleMagnusEnabled,
  onSendToAnalysisBoard,
  onOpenPhoneCompanion,
}) => {
  // Source & camera states
  const [source, setSource] = useState<ArInputSource>(initialSource);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  // Ray-Ban Meta POV Window Capture + Open-Ear Bluetooth Audio states
  const [isScreenCapturing, setIsScreenCapturing] = useState<boolean>(false);
  const [screenCaptureError, setScreenCaptureError] = useState<string | null>(null);
  const [glassesAudioEnabled, setGlassesAudioEnabled] = useState<boolean>(false);
  const [audioVerbosity, setAudioVerbosity] = useState<GlassesAudioVerbosity>('short');
  const [glassesConnected, setGlassesConnected] = useState<boolean>(false);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const lastSpokenKeyRef = useRef<string>('');

  useEffect(() => {
    setSource(initialSource);
  }, [initialSource]);

  // Phone-to-Laptop WebSocket room state
  const [roomCode, setRoomCode] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [phoneConnected, setPhoneConnected] = useState<boolean>(false);
  const [remotePhoneFrame, setRemotePhoneFrame] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  // Calibrated preview / uploaded photo source state
  const [selectedPresetId, setSelectedPresetId] = useState<string>(AR_BOARD_STYLE_PRESETS[0].id);
  const [uploadedPhotoUrl, setUploadedPhotoUrl] = useState<string | null>(null);

  // AR Engine, Color & Trigger settings (Default: After Opponent Moves!)
  const [enginePersona, setEnginePersona] = useState<EnginePersona>('stockfish');
  const [playerSide, setPlayerSide] = useState<PieceColor>('w');
  const [orientation, setOrientation] = useState<PieceColor>('w');
  const [triggerMode, setTriggerMode] = useState<ArTriggerMode>('opponent_only');
  const [autoWatch, setAutoWatch] = useState<boolean>(false);
  const [showGrid, setShowGrid] = useState<boolean>(false);
  const [isCalibrating, setIsCalibrating] = useState<boolean>(false);

  // Detected board state
  const [fen, setFen] = useState<string>(START_FEN);
  const [corners, setCorners] = useState<BoardCorners>(PERSPECTIVE_BOARD_CORNERS);
  const [appearance, setAppearance] = useState<BoardAppearanceInfo>(
    AR_BOARD_STYLE_PRESETS[0].appearance
  );
  const [lastOpponentMoveSan, setLastOpponentMoveSan] = useState<string | null>(null);
  const [lastDetectedTransition, setLastDetectedTransition] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanInfo, setScanInfo] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const prevMotionPixelsRef = useRef<Uint8ClampedArray | null>(null);
  const motionSpikedRef = useRef<boolean>(false);
  const settleTimerRef = useRef<number | null>(null);
  const isScanningRef = useRef<boolean>(false);
  const fenRef = useRef<string>(fen);

  useEffect(() => {
    fenRef.current = fen;
  }, [fen]);

  const activePreset = useMemo(
    () =>
      AR_BOARD_STYLE_PRESETS.find((p) => p.id === selectedPresetId) ?? AR_BOARD_STYLE_PRESETS[0],
    [selectedPresetId]
  );

  // Compute Stockfish & Magnus analysis for the live AR board
  const dualEngines = useMemo(
    () =>
      analyzeBothEnginesFast({
        fen,
        prevFen: null,
        lastMove: null,
        playerSide,
      }),
    [fen, playerSide]
  );

  const opening = useMemo(() => detectOpeningAndPhase(fen, [], 0), [fen]);
  const activeEngine = enginePersona === 'magnus' ? dualEngines.magnus : dualEngines.stockfish;
  const activeTurn: PieceColor = activeEngine.current.turn;

  const suggestionGate = useMemo(
    () =>
      evaluateArSuggestionGate({
        activeTurn,
        playerSide,
        triggerMode,
        lastOpponentMoveSan,
      }),
    [activeTurn, playerSide, triggerMode, lastOpponentMoveSan]
  );

  const arArrows: ArOverlayArrow[] = useMemo(() => {
    if (activeEngine.current.status !== 'ready') return [];
    return activeEngine.current.lines.slice(0, 2).map((line, idx) => ({
      from: line.bestFrom,
      to: line.bestTo,
      san: line.bestSan,
      evalLabel: formatEvalScore(line.scoreCp, line.mate),
      isPrimary: idx === 0,
    }));
  }, [activeEngine]);

  const phoneJoinUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return buildPhoneJoinUrl(window.location.href, roomCode, customBackendUrl);
  }, [roomCode, customBackendUrl]);

  const speakGlassesCallout = useCallback(
    (_text?: string) => {
      const best = activeEngine.current.lines[0];
      void speakMagnusMoveReal({
        san: best?.bestSan ?? 'Nf3',
        toSquare: best?.bestTo ?? 'f3',
        category: dualEngines.magnus.emotion.voiceCategory,
        preferredClipId: dualEngines.magnus.emotion.voiceClipId,
        includeMoveCallout: true,
        includeReactionClip: audioVerbosity === 'magnus',
        seed: `${fen}|${best?.bestSan ?? 'test'}|${audioVerbosity}`,
      });
    },
    [
      activeEngine,
      dualEngines.magnus.emotion.voiceCategory,
      dualEngines.magnus.emotion.voiceClipId,
      audioVerbosity,
      fen,
    ]
  );

  // Automatically speak discreet open-ear move callouts in real Magnus Carlsen voice when Glasses Audio is ON
  useEffect(() => {
    if (!glassesAudioEnabled) return;
    if (!suggestionGate.shouldShowArrows) return;
    const best = activeEngine.current.lines[0];
    if (!best) return;
    const key = `${fen}|${best.bestSan}|${enginePersona}|${audioVerbosity}`;
    if (key === lastSpokenKeyRef.current) return;
    lastSpokenKeyRef.current = key;
    void speakMagnusMoveReal({
      san: best.bestSan,
      toSquare: best.bestTo,
      category: dualEngines.magnus.emotion.voiceCategory,
      preferredClipId: dualEngines.magnus.emotion.voiceClipId,
      includeMoveCallout: true,
      includeReactionClip: audioVerbosity === 'magnus',
      seed: key,
    });
  }, [
    glassesAudioEnabled,
    suggestionGate.shouldShowArrows,
    activeEngine,
    fen,
    enginePersona,
    audioVerbosity,
    dualEngines.magnus.emotion.voiceCategory,
    dualEngines.magnus.emotion.voiceClipId,
  ]);

  // Enumerate connected USB-C phone cameras & webcams
  const refreshCameraDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = list.filter((d) => d.kind === 'videoinput');
      setDevices(videoInputs);
      if (videoInputs.length > 0 && !selectedDeviceId) {
        // Prioritize USB / Phone / Continuity / DroidCam / Camo / Iriun cameras automatically
        const phoneCam = videoInputs.find((d) =>
          /(iphone|android|usb|camo|droidcam|iriun|continuity|rear|back)/i.test(d.label)
        );
        setSelectedDeviceId((phoneCam ?? videoInputs[0]).deviceId);
      }
    } catch {
      // Ignore permission-restricted enumeration before first camera prompt
    }
  }, [selectedDeviceId]);

  useEffect(() => {
    void refreshCameraDevices();
  }, [refreshCameraDevices]);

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

  const startCamera = useCallback(
    async (deviceIdOverride?: string) => {
      setCameraError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('Live camera API is unavailable in this browser.');
        return;
      }
      stopCamera();
      try {
        const chosenId = deviceIdOverride ?? selectedDeviceId;
        const stream = await navigator.mediaDevices.getUserMedia({
          video: chosenId
            ? { deviceId: { exact: chosenId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setCameraActive(true);
        await refreshCameraDevices();
      } catch {
        setCameraError(
          'Could not open camera. Plug in your phone via USB-C (Webcam mode) or switch to Phone Link / Board Preview.'
        );
      }
    },
    [selectedDeviceId, stopCamera, refreshCameraDevices]
  );

  const stopScreenCapture = useCallback(() => {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = null;
    }
    setIsScreenCapturing(false);
  }, []);

  const startScreenCapture = useCallback(async () => {
    setScreenCaptureError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setScreenCaptureError(
        'Window/screen capture is unavailable in this browser. Open in desktop Chrome, Edge, or Brave to capture a Ray-Ban Meta video call window.'
      );
      return;
    }
    stopScreenCapture();
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 15, max: 30 } },
        audio: false,
      });
      screenStreamRef.current = stream;
      const [track] = stream.getVideoTracks();
      if (track) {
        track.onended = () => {
          stopScreenCapture();
        };
      }
      if (screenVideoRef.current) {
        screenVideoRef.current.srcObject = stream;
        await screenVideoRef.current.play().catch(() => {});
      }
      setIsScreenCapturing(true);
    } catch {
      setScreenCaptureError(
        'Capture canceled or blocked. Pick the WhatsApp, Messenger, or Instagram window streaming from your Ray-Ban Meta glasses.'
      );
    }
  }, [stopScreenCapture]);

  // Stop webcam & screen capture on unmount
  useEffect(() => {
    return () => {
      stopCamera();
      stopScreenCapture();
      if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
      if (wsRef.current) wsRef.current.close();
    };
  }, [stopCamera, stopScreenCapture]);

  // Create Phone / Glasses-to-Laptop WebSocket room + QR code automatically
  const initPairingRoom = useCallback(async () => {
    try {
      if (!isBackendLikelyAvailable(customBackendUrl)) {
        const standaloneUrl = buildPhoneJoinUrl(window.location.href, '', customBackendUrl);
        const qr = await QRCode.toDataURL(standaloneUrl, {
          width: 196,
          margin: 1,
          color: { dark: '#0F172A', light: '#FFFFFF' },
        });
        setQrDataUrl(qr);
        setRoomCode('');
        setWsConnected(false);
        return;
      }

      const res = await fetch(resolveApiUrl('/api/ar-room', customBackendUrl), { method: 'POST' });
      if (!res.ok) {
        // Static GitHub Pages fallback: still render a standalone Phone AR QR code!
        const standaloneUrl = buildPhoneJoinUrl(window.location.href, '', customBackendUrl);
        const qr = await QRCode.toDataURL(standaloneUrl, {
          width: 196,
          margin: 1,
          color: { dark: '#0F172A', light: '#FFFFFF' },
        });
        setQrDataUrl(qr);
        setRoomCode('');
        setWsConnected(false);
        return;
      }
      const data = (await res.json()) as { roomCode?: string };
      if (!data.roomCode) return;
      const code = data.roomCode;
      setRoomCode(code);

      const joinUrl = buildPhoneJoinUrl(window.location.href, code, customBackendUrl);
      const qr = await QRCode.toDataURL(joinUrl, {
        width: 196,
        margin: 1,
        color: { dark: '#0F172A', light: '#FFFFFF' },
      });
      setQrDataUrl(qr);

      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }

      const ws = new WebSocket(resolveWsUrl('/ws/ar', customBackendUrl));
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'join', roomCode: code, role: 'laptop' }));
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
          if (msg.type === 'joined') {
            setWsConnected(true);
          } else if (msg.type === 'presence') {
            setPhoneConnected(Boolean(msg.phoneConnected));
            setGlassesConnected(Boolean(msg.glassesConnected));
          } else if (msg.type === 'phone:frame' && typeof msg.frame === 'string') {
            setRemotePhoneFrame(msg.frame);
          } else if (msg.type === 'ar:state' && msg.state && typeof msg.state === 'object') {
            const st = msg.state as Record<string, unknown>;
            if (typeof st.fen === 'string') {
              applyScannedPosition(
                st.fen,
                st.orientation === 'b' ? 'b' : 'w',
                (st.corners as BoardCorners | undefined) ?? undefined,
                undefined
              );
            }
          }
        } catch {
          // Ignore malformed ws messages
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        setPhoneConnected(false);
        setGlassesConnected(false);
      };
    } catch {
      // Static GitHub Pages fallback: still show QR code to open standalone Phone AR on user's phone
      try {
        const standaloneUrl = buildPhoneJoinUrl(window.location.href, '', customBackendUrl);
        const qr = await QRCode.toDataURL(standaloneUrl, {
          width: 196,
          margin: 1,
          color: { dark: '#0F172A', light: '#FFFFFF' },
        });
        setQrDataUrl(qr);
      } catch {
        // Ignore QR fallback error
      }
      setWsConnected(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customBackendUrl]);

  useEffect(() => {
    void initPairingRoom();
  }, [initPairingRoom]);

  // Push live AR overlay arrows & gate state to paired phone whenever analysis or toggle changes
  useEffect(() => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(
      JSON.stringify({
        type: 'ar:state',
        state: {
          fen,
          orientation,
          corners,
          arrows: arArrows,
          shouldShowArrows: suggestionGate.shouldShowArrows,
          enginePersona,
          triggerMode,
          gateHeadline: suggestionGate.headline,
          gateSublabel: suggestionGate.sublabel,
          boardStyleLabel: appearance.style,
        },
      })
    );
  }, [
    fen,
    orientation,
    corners,
    arArrows,
    suggestionGate,
    enginePersona,
    triggerMode,
    appearance.style,
  ]);

  const applyScannedPosition = useCallback(
    (
      nextFen: string,
      nextOrientation: PieceColor,
      nextCorners?: BoardCorners,
      nextAppearance?: BoardAppearanceInfo
    ) => {
      const transition = detectBoardTransition(fenRef.current, nextFen);
      let resolvedFen = nextFen;

      if (transition.changed && transition.inferredNextTurn) {
        const parts = nextFen.split(' ');
        parts[1] = transition.inferredNextTurn;
        resolvedFen = parts.join(' ');
      }

      if (transition.changed && transition.detectedSan && transition.moverColor) {
        const moverLabel = transition.moverColor === playerSide ? 'You' : 'Opponent';
        setLastDetectedTransition(`${moverLabel} played ${transition.detectedSan}`);
        if (transition.moverColor !== playerSide) {
          setLastOpponentMoveSan(transition.detectedSan);
        } else {
          setLastOpponentMoveSan(null);
        }
      }

      setFen(resolvedFen);
      setOrientation(nextOrientation);
      if (nextCorners) setCorners(nextCorners);
      if (nextAppearance) setAppearance(nextAppearance);
    },
    [playerSide]
  );

  // Captures a crisp PNG/JPEG frame from whichever active source is visible
  const captureSourceDataUrl = useCallback((): string | null => {
    if (source === 'usb_camera') {
      const video = videoRef.current;
      if (!video || !cameraActive || video.readyState < 2 || video.videoWidth === 0) return null;
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, 1024 / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/png');
    }

    if (source === 'phone_link') {
      return remotePhoneFrame;
    }

    if (source === 'rayban_meta') {
      const video = screenVideoRef.current;
      if (video && isScreenCapturing && video.readyState >= 2 && video.videoWidth > 0) {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 1024 / video.videoWidth);
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          return canvas.toDataURL('image/png');
        }
      }
      if (remotePhoneFrame) return remotePhoneFrame;
      return null;
    }

    if (uploadedPhotoUrl) {
      return uploadedPhotoUrl;
    }

    const previewCanvas = previewCanvasRef.current;
    if (previewCanvas) {
      return previewCanvas.toDataURL('image/png');
    }
    return null;
  }, [source, cameraActive, isScreenCapturing, remotePhoneFrame, uploadedPhotoUrl]);

  const handleScanFrame = useCallback(async () => {
    if (isScanningRef.current) return;
    const dataUrl = captureSourceDataUrl();
    if (!dataUrl) {
      setScanError(
        source === 'usb_camera'
          ? 'Start your USB-C / webcam camera first, or switch to Board Preview to test.'
          : source === 'phone_link'
            ? 'Waiting for live camera frame from your phone. Scan the QR code on your phone first.'
            : source === 'rayban_meta'
              ? 'Click Capture Glasses Feed to pick your Ray-Ban Meta video call window first.'
              : 'No board image available to scan.'
      );
      return;
    }

    isScanningRef.current = true;
    setIsScanning(true);
    setScanError(null);
    setScanInfo('Analyzing board appearance, 4 corners & all 64 squares...');

    try {
      if (!isBackendLikelyAvailable(customBackendUrl)) {
        const localRes = await scanBoardImageLocally(dataUrl, orientation, 'auto');
        applyScannedPosition(localRes.fen, localRes.orientation, undefined, localRes.boardAppearance);
        setScanInfo(
          `Standalone scan: ${localRes.boardAppearance.style} · ${localRes.pieceCount} pieces`
        );
        return;
      }

      const res = await fetch(resolveApiUrl('/api/ar-scan-board', customBackendUrl), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageDataUrl: dataUrl,
          orientationHint: orientation,
          turnHint: 'auto',
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        fen?: string;
        orientation?: PieceColor;
        pieceCount?: number;
        confidence?: string;
        summary?: string;
        boardCorners?: BoardCorners;
        boardAppearance?: BoardAppearanceInfo;
        error?: string;
      };

      if (!res.ok || !payload.fen) {
        // Standalone GitHub Pages fallback: scan board locally in the browser!
        if (res.status === 404 || res.status === 405 || res.status === 503 || res.status >= 500) {
          const localRes = await scanBoardImageLocally(dataUrl, orientation, 'auto');
          applyScannedPosition(localRes.fen, localRes.orientation, undefined, localRes.boardAppearance);
          setScanInfo(
            `Standalone scan: ${localRes.boardAppearance.style} · ${localRes.pieceCount} pieces`
          );
          return;
        }
        setScanError(payload.error ?? 'Could not identify the chessboard in this frame.');
        setScanInfo(null);
        return;
      }

      applyScannedPosition(
        payload.fen,
        payload.orientation ?? orientation,
        payload.boardCorners,
        payload.boardAppearance
      );
      setScanInfo(
        `Identified ${payload.boardAppearance?.style ?? 'board'} · ${payload.pieceCount ?? 0} pieces (${payload.confidence ?? 'medium'})`
      );
    } catch {
      // Offline / static GitHub Pages fallback
      try {
        const localRes = await scanBoardImageLocally(dataUrl, orientation, 'auto');
        applyScannedPosition(localRes.fen, localRes.orientation, undefined, localRes.boardAppearance);
        setScanInfo(
          `Standalone scan: ${localRes.boardAppearance.style} · ${localRes.pieceCount} pieces`
        );
      } catch {
        setScanError('Could not scan camera frame locally. Align the 4 board corners and retry.');
        setScanInfo(null);
      }
    } finally {
      isScanningRef.current = false;
      setIsScanning(false);
    }
  }, [captureSourceDataUrl, source, orientation, applyScannedPosition]);

  // Auto-Watch Motion Stabilization Detector for Live Camera / USB-C Feed
  useEffect(() => {
    if (!autoWatch || !cameraActive || source !== 'usb_camera') return;
    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 64;
    sampleCanvas.height = 48;
    const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || isScanningRef.current) return;
      ctx.drawImage(video, 0, 0, 64, 48);
      const data = ctx.getImageData(0, 0, 64, 48).data;
      const prev = prevMotionPixelsRef.current;
      if (prev && prev.length === data.length) {
        let diffSum = 0;
        for (let i = 0; i < data.length; i += 4) {
          diffSum +=
            Math.abs(data[i] - prev[i]) +
            Math.abs(data[i + 1] - prev[i + 1]) +
            Math.abs(data[i + 2] - prev[i + 2]);
        }
        const avgDiff = diffSum / (64 * 48 * 3);
        if (avgDiff > 11) {
          motionSpikedRef.current = true;
          if (settleTimerRef.current) {
            window.clearTimeout(settleTimerRef.current);
            settleTimerRef.current = null;
          }
        } else if (motionSpikedRef.current && avgDiff < 4.5 && !settleTimerRef.current) {
          // Hand cleared the board — trigger an automatic crisp AR scan!
          settleTimerRef.current = window.setTimeout(() => {
            motionSpikedRef.current = false;
            settleTimerRef.current = null;
            void handleScanFrame();
          }, 650);
        }
      }
      prevMotionPixelsRef.current = new Uint8ClampedArray(data);
    }, 450);

    return () => {
      window.clearInterval(timer);
      if (settleTimerRef.current) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
    };
  }, [autoWatch, cameraActive, source, handleScanFrame]);

  // Apply a move directly on the AR board (used when clicking a recommendation or testing opponent move)
  const playMoveOnArBoard = useCallback(
    (from: string, to: string, promotion?: 'q' | 'r' | 'b' | 'n') => {
      try {
        const chess = new Chess(fen);
        const move = chess.move({ from, to, promotion: promotion ?? 'q' });
        if (!move) return;
        const nextFen = chess.fen();
        if (move.color !== playerSide) {
          setLastOpponentMoveSan(move.san);
          setLastDetectedTransition(`Opponent played ${move.san}`);
        } else {
          setLastOpponentMoveSan(null);
          setLastDetectedTransition(`You played ${move.san}`);
        }
        setFen(nextFen);
      } catch {
        // Ignore invalid move
      }
    },
    [fen, playerSide]
  );

  // Trigger a realistic next move for whichever side is to move (lets users test "After Opponent Moves" live!)
  const handleSimulateNextMove = useCallback(() => {
    const top = activeEngine.current.lines[0];
    if (!top) return;
    const uci = top.pvUci[0] ?? `${top.bestFrom}${top.bestTo}`;
    const promo = uci.length === 5 ? (uci[4] as 'q' | 'r' | 'b' | 'n') : undefined;
    playMoveOnArBoard(top.bestFrom, top.bestTo, promo);
  }, [activeEngine, playMoveOnArBoard]);

  const handleSelectBoardPreset = (presetId: string) => {
    const found = AR_BOARD_STYLE_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setSelectedPresetId(found.id);
    setUploadedPhotoUrl(null);
    setAppearance(found.appearance);
    setCorners(found.perspective ? PERSPECTIVE_BOARD_CORNERS : DEFAULT_BOARD_CORNERS);
    setScanError(null);
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setUploadedPhotoUrl(reader.result);
        setSource('board_studio');
        setScanError(null);
        setScanInfo('Photo loaded — click Scan Board Now to detect its style & project AR arrows.');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleCopyPhoneLink = async () => {
    if (!phoneJoinUrl) return;
    try {
      await navigator.clipboard.writeText(phoneJoinUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const topLine = activeEngine.current.lines[0] ?? null;

  return (
    <div
      className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_400px] gap-8 items-start"
      data-testid="live-ar-view"
    >
      {/* Left Dominant Column: Live AR Camera / Phone Stream / Universal Board Viewfinder */}
      <section className="space-y-4" aria-label="Live AR Chessboard Viewfinder">
        {/* Source Switcher Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            role="tablist"
            aria-label="AR camera input source"
          >
            <button
              type="button"
              role="tab"
              aria-selected={source === 'usb_camera'}
              onClick={() => setSource('usb_camera')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                source === 'usb_camera'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Usb className="w-3.5 h-3.5" aria-hidden="true" />
              USB-C / Camera
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={source === 'phone_link'}
              onClick={() => setSource('phone_link')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                source === 'phone_link'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
              Phone Link
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={source === 'rayban_meta'}
              onClick={() => setSource('rayban_meta')}
              data-testid="tab-rayban-meta"
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                source === 'rayban_meta'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Glasses className="w-3.5 h-3.5" aria-hidden="true" />
              Ray-Ban Meta
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={source === 'board_studio'}
              onClick={() => setSource('board_studio')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                source === 'board_studio'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              Board Styles / Photo
            </button>
          </div>

          <button
            type="button"
            onClick={() => onSendToAnalysisBoard(fen, orientation)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            Open in Analysis Board
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        {/* Live AR Viewport Stage (16:10 / 3:2 cinematic camera frame) */}
        <div className="relative w-full aspect-[3/2] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-[#0D1119]">
          {/* Mode 1: Real USB-C Phone / Webcam Video Feed */}
          {source === 'usb_camera' && (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
              />
              {!cameraActive && (
                <div className="w-full h-full relative">
                  <ArPreviewStageCanvas
                    fen={fen}
                    orientation={orientation}
                    corners={corners}
                    preset={activePreset}
                    canvasRef={previewCanvasRef}
                  />
                  <div className="absolute bottom-3 right-3 z-10">
                    <button
                      type="button"
                      onClick={() => void startCamera()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-emerald-600/95 text-white hover:bg-emerald-500 shadow-md transition-colors whitespace-nowrap"
                    >
                      <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                      Start USB-C / Camera
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {/* Mode 2: Live WebSocket Phone Camera Relay */}
          {source === 'phone_link' && (
            <>
              {remotePhoneFrame ? (
                <img
                  src={remotePhoneFrame}
                  alt="Live camera feed streamed from connected phone"
                  className="w-full h-full object-contain bg-black"
                />
              ) : (
                <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-slate-950">
                  <QrCode className="w-8 h-8 text-emerald-400 mb-2" aria-hidden="true" />
                  <p className="text-sm font-semibold text-white">
                    {phoneConnected
                      ? 'Phone linked — tap Start Rear Camera on your phone'
                      : 'Scan QR Code on Your Phone to Stream Live AR'}
                  </p>
                  <p className="text-xs text-slate-400 mt-1 max-w-md">
                    Works over USB-C tethering or Wi-Fi. Both your phone screen and laptop will
                    render perspective-aligned Stockfish &amp; Magnus move arrows in real time.
                  </p>
                  {roomCode && (
                    <button
                      type="button"
                      onClick={() => onOpenPhoneCompanion(roomCode)}
                      className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-slate-700 bg-slate-900 text-slate-200 hover:bg-slate-800 transition-colors"
                    >
                      <Smartphone className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                      Preview Phone AR Screen Here
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {/* Mode 3: Ray-Ban Meta Smart Glasses Live POV Capture or Calibrated Preview */}
          {source === 'rayban_meta' && (
            <>
              <video
                ref={screenVideoRef}
                playsInline
                muted
                className={`w-full h-full object-contain bg-black ${isScreenCapturing ? 'block' : 'hidden'}`}
              />
              {!isScreenCapturing && (
                <div className="w-full h-full relative">
                  <ArPreviewStageCanvas
                    fen={fen}
                    orientation={orientation}
                    corners={corners}
                    preset={activePreset}
                    canvasRef={previewCanvasRef}
                  />
                  <div className="absolute bottom-3 right-3 z-10">
                    <button
                      type="button"
                      onClick={() => void startScreenCapture()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-emerald-600/95 text-white hover:bg-emerald-500 shadow-md transition-colors whitespace-nowrap"
                    >
                      <MonitorPlay className="w-3.5 h-3.5" aria-hidden="true" />
                      Capture Glasses Feed
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {/* Mode 4: Universal Board Style Preview / Uploaded Photo */}
          {source === 'board_studio' && (
            <>
              {uploadedPhotoUrl ? (
                <img
                  src={uploadedPhotoUrl}
                  alt="Uploaded chessboard photo for AR projection"
                  className="w-full h-full object-contain bg-black"
                />
              ) : (
                <ArPreviewStageCanvas
                  fen={fen}
                  orientation={orientation}
                  corners={corners}
                  preset={activePreset}
                  canvasRef={previewCanvasRef}
                />
              )}
            </>
          )}

          {/* Perspective Homography AR Arrow & Calibration Overlay (hidden only on empty Phone Link screen) */}
          {(source !== 'phone_link' || Boolean(remotePhoneFrame)) && (
            <ArBoardOverlay
              corners={corners}
              orientation={orientation}
              arrows={arArrows}
              shouldShowArrows={suggestionGate.shouldShowArrows}
              enginePersona={enginePersona}
              showGrid={showGrid}
              isCalibrating={isCalibrating}
              onCornersChange={setCorners}
              gateHeadline={suggestionGate.headline}
              gateSublabel={suggestionGate.sublabel}
              boardStyleLabel={appearance.style}
            />
          )}
        </div>

        {/* Primary AR Action Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520]">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleScanFrame()}
              disabled={isScanning}
              data-testid="ar-scan-now-btn"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {isScanning ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  Scanning Board...
                </>
              ) : (
                <>
                  <Scan className="w-3.5 h-3.5" aria-hidden="true" />
                  Scan Board Now
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setAutoWatch((v) => !v)}
              aria-pressed={autoWatch}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                autoWatch
                  ? 'border-emerald-500/60 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${autoWatch ? 'animate-spin' : ''}`} aria-hidden="true" />
              Auto-Watch: {autoWatch ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              onClick={() => setIsCalibrating((v) => !v)}
              aria-pressed={isCalibrating}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                isCalibrating
                  ? 'border-amber-500 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" aria-hidden="true" />
              {isCalibrating ? 'Lock 4 Corners' : 'Align 4 Corners'}
            </button>

            <button
              type="button"
              onClick={() => setShowGrid((v) => !v)}
              aria-pressed={showGrid}
              className={`inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                showGrid
                  ? 'border-slate-400 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Grid3x3 className="w-3.5 h-3.5" aria-hidden="true" />
              Grid
            </button>
          </div>

          <button
            type="button"
            onClick={handleSimulateNextMove}
            data-testid="ar-sim-move-btn"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <Play className="w-3 h-3" aria-hidden="true" />
            {activeTurn === playerSide ? 'Play My Move' : 'Opponent Moves'}
          </button>
        </div>

        {scanError && (
          <p className="text-xs text-rose-600 dark:text-rose-400" role="alert">
            {scanError}
          </p>
        )}
        {cameraError && (
          <p className="text-xs text-amber-600 dark:text-amber-400" role="alert">
            {cameraError}
          </p>
        )}
        {scanInfo && (
          <p className="text-xs text-emerald-700 dark:text-emerald-400">{scanInfo}</p>
        )}

        {/* Source-Specific Setup Strip (USB-C selector / QR Phone Pairing / Universal Board Styles) */}
        {source === 'usb_camera' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  USB-C Phone &amp; Camera Connection
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Zero-latency wired feed via Android 14+ USB Webcam, iPhone Continuity Camera,
                  Camo, DroidCam, or any USB webcam.
                </p>
              </div>
              {cameraActive ? (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300 whitespace-nowrap"
                >
                  <VideoOff className="w-3.5 h-3.5" aria-hidden="true" />
                  Stop Camera
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 whitespace-nowrap"
                >
                  <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                  Start Camera
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="usb-camera-select" className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Camera device:
              </label>
              <select
                id="usb-camera-select"
                value={selectedDeviceId}
                onChange={(e) => {
                  setSelectedDeviceId(e.target.value);
                  if (cameraActive) void startCamera(e.target.value);
                }}
                className="flex-1 min-w-[200px] px-2.5 py-1.5 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
              >
                {devices.length === 0 ? (
                  <option value="">Default camera / Plug in USB-C phone</option>
                ) : (
                  devices.map((d, i) => (
                    <option key={d.deviceId || i} value={d.deviceId}>
                      {d.label || `Camera ${i + 1} (Grant permission to reveal name)`}
                    </option>
                  ))
                )}
              </select>
              <button
                type="button"
                onClick={() => void refreshCameraDevices()}
                className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Refresh USB
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
              <div>
                <span className="font-semibold text-slate-900 dark:text-slate-200">1. Plug USB-C</span>
                <p className="mt-0.5">Connect your phone to laptop with a USB-C data cable.</p>
              </div>
              <div>
                <span className="font-semibold text-slate-900 dark:text-slate-200">2. Pick Webcam</span>
                <p className="mt-0.5">Android: tap USB notification → Webcam. iPhone: enable Continuity Camera.</p>
              </div>
              <div>
                <span className="font-semibold text-slate-900 dark:text-slate-200">3. Aim &amp; Lock</span>
                <p className="mt-0.5">Select your phone above, aim at any board, and turn Auto-Watch ON.</p>
              </div>
            </div>
          </div>
        )}

        {source === 'phone_link' && (
          <div
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520] p-4 flex flex-col sm:flex-row items-center gap-5"
            data-testid="phone-pairing-card"
          >
            {qrDataUrl ? (
              <div className="p-2 rounded-lg bg-white border border-slate-200 shrink-0">
                <img
                  src={qrDataUrl}
                  alt={`QR code for Phone AR pairing room ${roomCode}`}
                  className="w-36 h-36 block"
                />
              </div>
            ) : (
              <div className="w-40 h-40 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-center shrink-0">
                <Loader2 className="w-5 h-5 animate-spin text-slate-400" />
              </div>
            )}

            <div className="flex-1 min-w-0 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Live Phone-to-Laptop AR Link
                </h2>
                <span
                  className={`text-xs font-medium whitespace-nowrap ${
                    phoneConnected
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : wsConnected
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-slate-500'
                  }`}
                  data-testid="laptop-ws-status"
                >
                  {phoneConnected
                    ? 'Phone Connected'
                    : wsConnected
                      ? 'Room Live · Waiting for phone'
                      : 'Connecting relay...'}
                </span>
              </div>

              <p className="text-xs text-slate-600 dark:text-slate-400">
                Scan this QR code with your phone (over USB-C tethering or Wi-Fi) or open the room
                code below. Your phone streams its rear camera and renders live AR arrows right on
                its screen.
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="font-mono text-sm font-bold tracking-wider px-3 py-1.5 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                  data-testid="ar-room-code"
                >
                  {roomCode || '------'}
                </span>

                <button
                  type="button"
                  onClick={() => void handleCopyPhoneLink()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
                      Copied URL
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                      Copy Phone Link
                    </>
                  )}
                </button>

                {roomCode && (
                  <button
                    type="button"
                    onClick={() => onOpenPhoneCompanion(roomCode)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 whitespace-nowrap"
                  >
                    <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                    Open Phone View
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {source === 'rayban_meta' && (
          <RayBanMetaPanel
            roomCode={roomCode}
            customBackendUrl={customBackendUrl}
            isScreenCapturing={isScreenCapturing}
            screenCaptureError={screenCaptureError}
            onStartScreenCapture={() => void startScreenCapture()}
            onStopScreenCapture={stopScreenCapture}
            glassesAudioEnabled={glassesAudioEnabled}
            onToggleGlassesAudio={() => setGlassesAudioEnabled((v) => !v)}
            audioVerbosity={audioVerbosity}
            onChangeVerbosity={setAudioVerbosity}
            onSpeakText={speakGlassesCallout}
            fen={fen}
            enginePersona={enginePersona}
            playerSide={playerSide}
            triggerMode={triggerMode}
            topMove={
              topLine
                ? {
                    san: topLine.bestSan,
                    from: topLine.bestFrom,
                    to: topLine.bestTo,
                    scoreCp: topLine.scoreCp,
                    mate: topLine.mate,
                  }
                : null
            }
            magnusLine={dualEngines.magnus.emotion.thought}
            openingName={opening.name}
            glassesConnected={glassesConnected}
          />
        )}

        {source === 'board_studio' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Universal Board Appearance &amp; Photo Feed
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Test how AR locks onto wood, marble, club vinyl, or 2D digital boards — or upload
                  any real board photo.
                </p>
              </div>
              <button
                type="button"
                onClick={() => photoInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                Upload Board Photo
              </button>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handlePhotoUpload}
                className="hidden"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {AR_BOARD_STYLE_PRESETS.map((preset) => {
                const selected = !uploadedPhotoUrl && selectedPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectBoardPreset(preset.id)}
                    aria-pressed={selected}
                    className={`p-2.5 rounded-lg border text-left transition-colors ${
                      selected
                        ? 'border-emerald-500 bg-emerald-500/10'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center gap-1 mb-1.5" aria-hidden="true">
                      <span
                        className="w-3.5 h-3.5 rounded-xs border border-black/20"
                        style={{ backgroundColor: preset.lightSquare }}
                      />
                      <span
                        className="w-3.5 h-3.5 rounded-xs border border-black/20"
                        style={{ backgroundColor: preset.darkSquare }}
                      />
                    </div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                      {preset.appearance.style}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {preset.appearance.angle}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Right Column: Trigger Mode Toggle + Engine Selector + Board Identity + Live Recommendations */}
      <aside
        className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520] p-5 divide-y divide-slate-200 dark:divide-slate-800"
        aria-label="Live AR engine and trigger settings"
      >
        {/* 1. Prominent Suggestion Trigger Mode (Opponent Only vs Both Turns) */}
        <section className="pb-4 space-y-3" aria-label="When to show AR moves">
          <div>
            <span className="block text-xs font-semibold text-slate-900 dark:text-slate-100 mb-1">
              When to Show AR Moves
            </span>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2">
              Only show your best move right after your opponent moves, or switch on both turns.
            </p>
            <div
              className="grid grid-cols-2 p-0.5 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              role="group"
              aria-label="AR move suggestion trigger mode"
            >
              <button
                type="button"
                onClick={() => setTriggerMode('opponent_only')}
                aria-pressed={triggerMode === 'opponent_only'}
                data-testid="ar-trigger-opponent-only"
                className={`py-2 px-2 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  triggerMode === 'opponent_only'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                After Opponent Moves
              </button>
              <button
                type="button"
                onClick={() => setTriggerMode('both_turns')}
                aria-pressed={triggerMode === 'both_turns'}
                data-testid="ar-trigger-both-turns"
                className={`py-2 px-2 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  triggerMode === 'both_turns'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Both Turns
              </button>
            </div>
          </div>

          {/* Engine + Player Color + Magnus Toggle */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <div>
              <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                AR Engine
              </span>
              <div className="grid grid-cols-2 p-0.5 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEnginePersona('stockfish')}
                  aria-pressed={enginePersona === 'stockfish'}
                  className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    enginePersona === 'stockfish'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Stockfish
                </button>
                <button
                  type="button"
                  onClick={() => setEnginePersona('magnus')}
                  aria-pressed={enginePersona === 'magnus'}
                  className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    enginePersona === 'magnus'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Magnus
                </button>
              </div>
            </div>

            <div>
              <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                You play
              </span>
              <div className="grid grid-cols-2 p-0.5 rounded-md bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setPlayerSide('w');
                    setOrientation('w');
                  }}
                  aria-pressed={playerSide === 'w'}
                  className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    playerSide === 'w'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  White
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlayerSide('b');
                    setOrientation('b');
                  }}
                  aria-pressed={playerSide === 'b'}
                  className={`py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    playerSide === 'b'
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Black
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 text-xs">
            <span className="text-slate-600 dark:text-slate-400">Magnus Voice AI</span>
            <button
              type="button"
              onClick={onToggleMagnusEnabled}
              aria-pressed={magnusEnabled}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
                magnusEnabled
                  ? 'border-emerald-500/60 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
              }`}
            >
              <Power className="w-3 h-3" aria-hidden="true" />
              {magnusEnabled ? 'Magnus: ON' : 'Magnus: OFF'}
            </button>
          </div>
        </section>

        {/* 2. Live AR Best Move Output (strictly respects Opponent-Only vs Both-Turns!) */}
        <section className="py-4 space-y-3" aria-label="AR Move Recommendations">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              AR Best Move
            </h3>
            <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
              {opening.name}
            </span>
          </div>

          {!suggestionGate.shouldShowArrows ? (
            <div
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3.5 space-y-1.5"
              data-testid="ar-waiting-card"
            >
              <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {suggestionGate.headline}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {suggestionGate.sublabel}
              </p>
              {lastDetectedTransition && (
                <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 pt-1">
                  Last detected: {lastDetectedTransition}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-2" data-testid="ar-recommendations-list">
              {activeEngine.current.lines.slice(0, 3).map((line, idx) => {
                const isBest = idx === 0;
                const score = formatEvalScore(line.scoreCp, line.mate);
                const reason =
                  enginePersona === 'magnus' ? dualEngines.magnus.humanReasons[line.multipv] : null;
                return (
                  <div
                    key={`${line.bestFrom}-${line.bestTo}-${idx}`}
                    className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg border ${
                      isBest
                        ? enginePersona === 'magnus'
                          ? 'border-amber-500/50 bg-amber-500/10'
                          : 'border-emerald-500/50 bg-emerald-500/10'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-3">
                      <span className="font-mono text-xs font-semibold tabular-nums w-11 shrink-0 text-slate-900 dark:text-slate-100">
                        {score}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 font-mono">
                          <span className="text-sm font-bold text-slate-900 dark:text-white">
                            {line.bestSan}
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            {line.bestFrom} → {line.bestTo}
                          </span>
                        </div>
                        {reason && (
                          <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate mt-0.5">
                            {reason}
                          </p>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => playMoveOnArBoard(line.bestFrom, line.bestTo)}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      Apply
                    </button>
                  </div>
                );
              })}

              {magnusEnabled && enginePersona === 'magnus' && topLine && (
                <p className="text-xs text-slate-600 dark:text-slate-300 pt-1 italic">
                  &ldquo;{dualEngines.magnus.emotion.thought}&rdquo;
                </p>
              )}
            </div>
          )}
        </section>

        {/* 3. Universal Board Appearance Detection Card */}
        <section className="pt-4 space-y-2" aria-label="Detected Chessboard Appearance" data-testid="ar-board-appearance">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Detected Chessboard Look
            </h3>
            <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 capitalize">
              {appearance.boardType} board
            </span>
          </div>

          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs pt-1">
            <div>
              <dt className="text-[11px] text-slate-500 dark:text-slate-400">Board Style</dt>
              <dd className="font-medium text-slate-900 dark:text-slate-100 truncate">
                {appearance.style}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-slate-500 dark:text-slate-400">Colors</dt>
              <dd className="font-medium text-slate-900 dark:text-slate-100 truncate">
                {appearance.squarePalette}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-slate-500 dark:text-slate-400">Pieces</dt>
              <dd className="font-medium text-slate-900 dark:text-slate-100 truncate">
                {appearance.pieceStyle}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-slate-500 dark:text-slate-400">Angle &amp; Light</dt>
              <dd className="font-medium text-slate-900 dark:text-slate-100 truncate">
                {appearance.angle} · {appearance.lighting}
              </dd>
            </div>
          </dl>
        </section>
      </aside>
    </div>
  );
};
