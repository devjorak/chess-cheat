import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  FlipVertical2,
  Moon,
  Pause,
  Pencil,
  RotateCcw,
  Sun,
  Swords,
  Upload,
} from 'lucide-react';
import { BoardEditorPiece, BoardScanResponse, HistoryMove, PieceColor } from './types/chess';
import { formatEvalScore, moveToUci, parseUserMove } from './engine/chessEngine';
import { normalizeAndValidateFen, setSquarePieceOnFen, toggleFenTurn } from './engine/fenParser';
import { ArTriggerMode } from './engine/arTurnTracker';
import {
  DualTurnAnalysis,
  applyHistoryNavigation,
  resolveHistoryKeyAction,
} from './engine/historyNavigation';
import {
  EnginePersona,
  MagnusDualAnalysis,
  analyzeBothEnginesFast,
} from './engine/magnusEngine';
import { getBattleOutcome, pickBattleMove } from './engine/battleEngine';
import { detectOpeningAndPhase } from './engine/openingDetector';
import { BoardEditTool, ChessBoard } from './components/ChessBoard';
import { EvalBar } from './components/EvalBar';
import { PictureUploadCard } from './components/PictureUploadCard';
import { RecommendationsPanel } from './components/RecommendationsPanel';
import { BattleReactionPayload, MagnusCoachPanel } from './components/MagnusCoachPanel';
import { PieceEditorBar } from './components/PieceEditorBar';
import { BattlePace, EngineBattlePanel } from './components/EngineBattlePanel';
import { ArInputSource, LiveArView } from './components/LiveArView';
import { PhoneArCompanion } from './components/PhoneArCompanion';
import { GitHubHostView } from './components/GitHubHostView';
import { QuickSetupBar } from './components/QuickSetupBar';
import { getSavedBackendUrl, validateBackendServerUrl } from './utils/runtimeEnv';
import {
  MagnusVoiceSettings,
  loadMagnusVoiceSettings,
  saveMagnusVoiceSettings,
} from './utils/magnusVoiceSynth';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const DARK_MODE_KEY = 'chesslens_dark_mode_v1';
const MAGNUS_ENABLED_KEY = 'chesslens_magnus_enabled_v1';

type AppView = 'board' | 'ar' | 'phone' | 'glasses' | 'github';

function readInitialView(): { view: AppView; room: string; backend: string } {
  let backend = getSavedBackendUrl();
  try {
    const params = new URLSearchParams(window.location.search);
    const mode = params.get('mode');
    const room = (params.get('room') ?? '').trim().toUpperCase();
    const queryBackend = params.get('backend') ?? '';
    if (queryBackend) {
      const checked = validateBackendServerUrl(queryBackend);
      if (checked.valid && checked.normalizedUrl) {
        backend = checked.normalizedUrl;
      }
    }
    if (mode === 'phone') return { view: 'phone', room, backend };
    if (mode === 'ar') return { view: 'ar', room, backend };
    if (mode === 'glasses') return { view: 'glasses', room, backend };
    if (mode === 'github') return { view: 'github', room, backend };
  } catch {
    // Ignore URL parsing issues
  }
  return { view: 'board', room: '', backend };
}

function readDarkMode(): boolean {
  try {
    const raw = window.localStorage.getItem(DARK_MODE_KEY);
    if (!raw) return true;
    return JSON.parse(raw) === true;
  } catch {
    return true;
  }
}

function readMagnusEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(MAGNUS_ENABLED_KEY);
    if (!raw) return true;
    return JSON.parse(raw) !== false;
  } catch {
    return true;
  }
}

export default function App() {
  const initialRoute = useMemo(() => readInitialView(), []);
  const [activeView, setActiveView] = useState<AppView>(initialRoute.view);
  const [phoneRoomCode, setPhoneRoomCode] = useState<string>(initialRoute.room);
  const [customBackendUrl, setCustomBackendUrl] = useState<string>(initialRoute.backend);
  const [arInitialSource, setArInitialSource] = useState<ArInputSource>(
    initialRoute.view === 'glasses' ? 'rayban_meta' : 'usb_camera'
  );

  const [baseFen, setBaseFen] = useState<string>(START_FEN);
  const [history, setHistory] = useState<HistoryMove[]>([]);
  const [currentPly, setCurrentPly] = useState<number>(0);
  const [orientation, setOrientation] = useState<PieceColor>('w');
  const [playerSide, setPlayerSide] = useState<PieceColor>('w');
  const [enginePersona, setEnginePersona] = useState<EnginePersona>('stockfish');
  const [hoveredEngineLine, setHoveredEngineLine] = useState<number | null>(null);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(readDarkMode);
  const [magnusEnabled, setMagnusEnabled] = useState<boolean>(readMagnusEnabled);
  const [boardTriggerMode, setBoardTriggerMode] = useState<ArTriggerMode>('both_turns');
  const [voiceSettings, setVoiceSettings] = useState<MagnusVoiceSettings>(() =>
    loadMagnusVoiceSettings()
  );

  // Mid-game Piece Editor state
  const [isEditMode, setIsEditMode] = useState<boolean>(false);
  const [editTool, setEditTool] = useState<BoardEditTool>({ color: 'w', type: 'q' });
  const [editError, setEditError] = useState<string | null>(null);

  // Live Talking Magnus trigger + Magnus vs Stockfish Battle state
  const [moveTriggerId, setMoveTriggerId] = useState<number>(0);
  const [isBattleRunning, setIsBattleRunning] = useState<boolean>(false);
  const [magnusColor, setMagnusColor] = useState<PieceColor>('w');
  const [battlePace, setBattlePace] = useState<BattlePace>('normal');
  const [battleMoveCount, setBattleMoveCount] = useState<number>(0);
  const [lastBattleNote, setLastBattleNote] = useState<string | null>(null);
  const [battleReaction, setBattleReaction] = useState<BattleReactionPayload | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const battlePanelRef = useRef<HTMLDivElement | null>(null);
  const recentClipIdsRef = useRef<string[]>([]);
  const fenEvalCacheRef = useRef<Map<string, { bestSan: string | null; scoreWhiteCp: number }>>(
    new Map()
  );

  const currentFen = useMemo(() => {
    if (currentPly === 0 || history.length === 0) return baseFen;
    return history[currentPly - 1]?.fenAfter ?? baseFen;
  }, [baseFen, history, currentPly]);

  const prevFen = useMemo(() => {
    if (currentPly <= 0 || history.length === 0) return null;
    if (currentPly === 1) return baseFen;
    return history[currentPly - 2]?.fenAfter ?? baseFen;
  }, [baseFen, history, currentPly]);

  const activeMoveEntry = useMemo(() => {
    if (currentPly === 0 || history.length === 0) return null;
    return history[currentPly - 1] ?? null;
  }, [history, currentPly]);

  const lastMove = useMemo(() => {
    if (!activeMoveEntry || activeMoveEntry.isEdit) return null;
    return { from: activeMoveEntry.from, to: activeMoveEntry.to };
  }, [activeMoveEntry]);

  const recentFens = useMemo(() => {
    const fens = [baseFen];
    for (let i = 0; i < currentPly; i++) {
      if (history[i]) fens.push(history[i].fenAfter);
    }
    return fens;
  }, [baseFen, history, currentPly]);

  const battleOutcome = useMemo(
    () => getBattleOutcome(currentFen, magnusColor, recentFens),
    [currentFen, magnusColor, recentFens]
  );

  const opening = useMemo(
    () => detectOpeningAndPhase(currentFen, history, currentPly),
    [currentFen, history, currentPly]
  );

  const [engineState, setEngineState] = useState<{
    stockfish: DualTurnAnalysis;
    magnus: MagnusDualAnalysis;
  }>(() =>
    analyzeBothEnginesFast({
      fen: START_FEN,
      prevFen: null,
      lastMove: null,
      playerSide: 'w',
    })
  );
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);

  const stockfishAnalysis = engineState.stockfish;
  const magnusAnalysis = engineState.magnus;

  // Sync dark/light class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDarkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem(DARK_MODE_KEY, JSON.stringify(isDarkMode));
    } catch {
      // Ignore storage quota issues
    }
  }, [isDarkMode]);

  // Persist Magnus master ON/OFF toggle
  useEffect(() => {
    try {
      window.localStorage.setItem(MAGNUS_ENABLED_KEY, JSON.stringify(magnusEnabled));
    } catch {
      // Ignore storage errors
    }
  }, [magnusEnabled]);

  // Compute Stockfish and Magnus Carlsen recommendations in a single fast pass
  useEffect(() => {
    setIsAnalyzing(true);
    const timer = window.setTimeout(() => {
      const cachedPrev = prevFen ? fenEvalCacheRef.current.get(prevFen) : undefined;
      const both = analyzeBothEnginesFast({
        fen: currentFen,
        prevFen: activeMoveEntry?.isEdit ? null : prevFen,
        lastMove: activeMoveEntry?.isEdit ? null : activeMoveEntry,
        playerSide,
        prevBestSan: cachedPrev?.bestSan ?? null,
        prevScoreWhiteCp: cachedPrev?.scoreWhiteCp ?? null,
        recentClipIds: recentClipIdsRef.current,
      });

      const pickedClipId = both.magnus.emotion.voiceClipId;
      if (pickedClipId) {
        recentClipIdsRef.current = [...recentClipIdsRef.current.filter((id) => id !== pickedClipId), pickedClipId].slice(-14);
      }

      const topSf = both.stockfish.current.lines[0];
      if (topSf) {
        fenEvalCacheRef.current.set(currentFen, {
          bestSan: topSf.bestSan,
          scoreWhiteCp: topSf.scoreCp,
        });
      }

      setEngineState(both);
      setIsAnalyzing(false);
    }, 12);
    return () => window.clearTimeout(timer);
  }, [currentFen, prevFen, activeMoveEntry, playerSide]);

  // Chess.com-style Arrow Key Undo / Redo / Start / Latest
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isEditableTarget =
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        Boolean(target?.isContentEditable);

      const action = resolveHistoryKeyAction(event.key, {
        isEditableTarget,
        hasModifier: event.altKey || event.ctrlKey || event.metaKey,
      });

      if (!action) return;

      event.preventDefault();
      setIsBattleRunning(false);
      setCurrentPly((prev) => applyHistoryNavigation(prev, history.length, action));
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [history.length]);

  const handleBoardMove = useCallback(
    (
      from: string,
      to: string,
      promotion?: 'q' | 'r' | 'b' | 'n',
      fighterTag?: 'magnus' | 'stockfish'
    ): string | null => {
      try {
        const chess = new Chess(currentFen);
        const move = chess.move({ from, to, promotion: promotion ?? 'q' });
        if (!move) return null;

        const nextFen = chess.fen();
        const truncated = history.slice(0, currentPly);
        const nextPly = truncated.length + 1;
        const moveNumber = Math.ceil(nextPly / 2);
        const entry: HistoryMove = {
          ply: nextPly,
          moveNumber,
          color: move.color,
          san: move.san,
          uci: moveToUci(move),
          fenAfter: nextFen,
          from: move.from,
          to: move.to,
          fighter: fighterTag,
        };

        setHistory([...truncated, entry]);
        setCurrentPly(nextPly);
        setHoveredEngineLine(null);
        setMoveTriggerId((n) => n + 1);
        if (!fighterTag) {
          setIsBattleRunning(false);
          setBattleReaction(null);
        }
        return nextFen;
      } catch {
        return null;
      }
    },
    [currentFen, history, currentPly]
  );

  const handlePlayMoveUci = useCallback(
    (uci: string) => {
      const parsed = parseUserMove(currentFen, uci);
      if (parsed.valid && parsed.from && parsed.to) {
        handleBoardMove(
          parsed.from,
          parsed.to,
          parsed.promotion as 'q' | 'r' | 'b' | 'n' | undefined
        );
      }
    },
    [currentFen, handleBoardMove]
  );

  const handleSubmitMoveOrFen = useCallback(
    (raw: string): { ok: boolean; error?: string } => {
      const trimmed = raw.trim();
      if (!trimmed) return { ok: false, error: 'Enter a move or FEN.' };

      // Check if it looks like a FEN string (contains slashes for ranks)
      if (trimmed.includes('/')) {
        const fenRes = normalizeAndValidateFen(trimmed);
        if (!fenRes.valid || !fenRes.fen) {
          return { ok: false, error: fenRes.error ?? 'Invalid FEN position.' };
        }
        setIsBattleRunning(false);
        setIsEditMode(false);
        setBaseFen(fenRes.fen);
        setHistory([]);
        setCurrentPly(0);
        setMoveTriggerId((n) => n + 1);
        return { ok: true };
      }

      // Otherwise parse as SAN or UCI chess move (e.g. e4, Nf3, O-O, e2e4)
      const parsed = parseUserMove(currentFen, trimmed);
      if (!parsed.valid || !parsed.from || !parsed.to) {
        return { ok: false, error: parsed.error ?? `Illegal move "${trimmed}" for current position.` };
      }
      const next = handleBoardMove(
        parsed.from,
        parsed.to,
        parsed.promotion as 'q' | 'r' | 'b' | 'n' | undefined
      );
      return next ? { ok: true } : { ok: false, error: 'Could not apply move.' };
    },
    [currentFen, handleBoardMove]
  );

  // Mid-game Add / Remove Piece Editor handler (preserves continuation & Undo!)
  const handleEditSquare = useCallback(
    (square: string, piece: BoardEditorPiece | null) => {
      const updated = setSquarePieceOnFen(currentFen, square, piece);
      if (!updated.valid || !updated.fen) {
        setEditError(updated.error ?? 'Could not edit that square.');
        return;
      }
      setEditError(null);
      setIsBattleRunning(false);

      const truncated = history.slice(0, currentPly);
      const nextPly = truncated.length + 1;
      const turn: PieceColor = updated.fen.split(' ')[1] === 'b' ? 'b' : 'w';
      const label = piece
        ? `+${piece.color === 'w' ? 'W' : 'B'}${piece.type.toUpperCase()}@${square}`
        : `-${square}`;

      const editEntry: HistoryMove = {
        ply: nextPly,
        moveNumber: Math.max(1, Math.ceil(nextPly / 2)),
        color: turn,
        san: label,
        uci: 'edit',
        fenAfter: updated.fen,
        from: square,
        to: square,
        isEdit: true,
      };

      setHistory([...truncated, editEntry]);
      setCurrentPly(nextPly);
      setHoveredEngineLine(null);
    },
    [currentFen, history, currentPly]
  );

  // Run one move in the Magnus Carlsen vs Stockfish showdown
  const executeBattleStep = useCallback(() => {
    const currentOutcome = getBattleOutcome(currentFen, magnusColor, recentFens);
    if (currentOutcome.finished) {
      setIsBattleRunning(false);
      return;
    }

    const turn: PieceColor = currentFen.split(' ')[1] === 'b' ? 'b' : 'w';
    const fighter = turn === magnusColor ? 'magnus' : 'stockfish';
    const choice = pickBattleMove({
      fen: currentFen,
      fighter,
      magnusColor,
      history: history.slice(0, currentPly),
      recentFens,
    });

    if (!choice) {
      setIsBattleRunning(false);
      return;
    }

    const nextFen = handleBoardMove(choice.from, choice.to, choice.promotion, fighter);
    if (!nextFen) {
      setIsBattleRunning(false);
      return;
    }

    const fighterName = fighter === 'magnus' ? 'Magnus Carlsen' : 'Stockfish';
    setBattleMoveCount((c) => c + 1);
    setLastBattleNote(`${fighterName} played ${choice.san}`);
    setBattleReaction({
      id: Date.now(),
      mood: choice.mood,
      commentary: choice.commentary,
      fen: nextFen,
    });

    const afterOutcome = getBattleOutcome(nextFen, magnusColor, [...recentFens, nextFen]);
    if (afterOutcome.finished) {
      setIsBattleRunning(false);
    }
  }, [currentFen, magnusColor, recentFens, history, currentPly, handleBoardMove]);

  // Auto-play loop when Magnus vs Stockfish fight is running
  useEffect(() => {
    if (!isBattleRunning) return;
    if (battleOutcome.finished) {
      setIsBattleRunning(false);
      return;
    }

    const delayMs =
      battlePace === 'fast' ? 850 : battlePace === 'normal' ? 1650 : 2850;
    const timer = window.setTimeout(() => {
      executeBattleStep();
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [isBattleRunning, battlePace, battleOutcome.finished, executeBattleStep]);

  const handleToggleBattle = useCallback(() => {
    if (battleOutcome.finished) return;
    setIsEditMode(false);
    setIsBattleRunning((running) => !running);
  }, [battleOutcome.finished]);

  const handleHeaderBattleClick = useCallback(() => {
    setIsEditMode(false);
    battlePanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    if (!battleOutcome.finished) {
      setIsBattleRunning((running) => !running);
    }
  }, [battleOutcome.finished]);

  const handleNewDuel = useCallback(() => {
    setIsBattleRunning(false);
    setIsEditMode(false);
    setEditError(null);
    setBaseFen(START_FEN);
    setHistory([]);
    setCurrentPly(0);
    setBattleMoveCount(0);
    setLastBattleNote(null);
    setBattleReaction(null);
    setHoveredEngineLine(null);
  }, []);

  const handleScanSuccess = useCallback((result: BoardScanResponse) => {
    setIsBattleRunning(false);
    setIsEditMode(false);
    setEditError(null);
    setBaseFen(result.fen);
    setHistory([]);
    setCurrentPly(0);
    setOrientation(result.orientation);
    setPlayerSide(result.orientation);
    setBattleMoveCount(0);
    setLastBattleNote(null);
    setBattleReaction(null);
    setHoveredEngineLine(null);
  }, []);

  const handlePlayerSideChange = useCallback((side: PieceColor) => {
    setPlayerSide(side);
    setOrientation(side);
  }, []);

  const handleTurnChange = useCallback(
    (nextTurn: PieceColor) => {
      const toggled = toggleFenTurn(currentFen, nextTurn);
      if (!toggled.valid || !toggled.fen) return;
      setIsBattleRunning(false);
      setBaseFen(toggled.fen);
      setHistory([]);
      setCurrentPly(0);
    },
    [currentFen]
  );

  const handleResetBoard = useCallback(() => {
    setIsBattleRunning(false);
    setIsEditMode(false);
    setEditError(null);
    setBaseFen(START_FEN);
    setHistory([]);
    setCurrentPly(0);
    setBattleMoveCount(0);
    setLastBattleNote(null);
    setBattleReaction(null);
    setHoveredEngineLine(null);
  }, []);

  const activeAnalysis = enginePersona === 'magnus' ? magnusAnalysis : stockfishAnalysis;
  const topLine = activeAnalysis.current.lines[0];
  const evalCp = topLine ? topLine.scoreCp : 0;
  const evalMate = topLine ? topLine.mate : null;
  const activeTurn = activeAnalysis.current.turn;
  const isYourTurn = activeTurn === playerSide;

  const handleSendFromArToBoard = useCallback((arFen: string, arOrientation: PieceColor) => {
    setIsBattleRunning(false);
    setIsEditMode(false);
    setEditError(null);
    setBaseFen(arFen);
    setHistory([]);
    setCurrentPly(0);
    setOrientation(arOrientation);
    setPlayerSide(arOrientation);
    setActiveView('board');
  }, []);

  if (activeView === 'phone') {
    return (
      <PhoneArCompanion
        initialRoomCode={phoneRoomCode}
        customBackendUrl={customBackendUrl}
        onExitToDesktop={() => {
          setActiveView('ar');
          try {
            window.history.replaceState({}, '', window.location.pathname);
          } catch {
            // Ignore history state restrictions
          }
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100">
      {/* Clean 3-Zone Top Bar (Brand — 5 Single-Line Nav Links — 1 Primary Action) */}
      <header className="sticky top-0 z-40 h-14 px-4 sm:px-6 flex items-center justify-between gap-4 sm:gap-8 border-b border-slate-200 dark:border-slate-800/90 bg-white/95 dark:bg-[#0E131D]/95 backdrop-blur-sm">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveView('board');
          }}
          className="text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
        >
          ChessLens
        </a>

        <nav
          className="flex items-center gap-4 sm:gap-6 text-xs sm:text-sm font-medium overflow-x-auto"
          aria-label="Workspace navigation"
        >
          <button
            type="button"
            onClick={() => setActiveView('board')}
            aria-current={activeView === 'board' ? 'page' : undefined}
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeView === 'board'
                ? 'border-emerald-500 text-slate-900 dark:text-white'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Analysis Board
          </button>
          <button
            type="button"
            onClick={() => {
              setIsBattleRunning(false);
              setArInitialSource('usb_camera');
              setActiveView('ar');
            }}
            aria-current={activeView === 'ar' ? 'page' : undefined}
            data-testid="nav-live-ar"
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeView === 'ar'
                ? 'border-emerald-500 text-slate-900 dark:text-white'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Live AR
          </button>
          <button
            type="button"
            onClick={() => {
              setIsBattleRunning(false);
              setActiveView('phone');
            }}
            data-testid="nav-phone-camera"
            className="py-1 border-b-2 border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            Phone AR
          </button>
          <button
            type="button"
            onClick={() => {
              setIsBattleRunning(false);
              setArInitialSource('rayban_meta');
              setActiveView('glasses');
            }}
            aria-current={activeView === 'glasses' ? 'page' : undefined}
            data-testid="nav-rayban-meta"
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeView === 'glasses'
                ? 'border-emerald-500 text-slate-900 dark:text-white'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Ray-Ban Meta
          </button>
          <button
            type="button"
            onClick={() => {
              setIsBattleRunning(false);
              setActiveView('github');
            }}
            aria-current={activeView === 'github' ? 'page' : undefined}
            data-testid="nav-github-host"
            className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
              activeView === 'github'
                ? 'border-emerald-500 text-slate-900 dark:text-white'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            GitHub Host
          </button>
        </nav>

        <div className="flex items-center shrink-0">
          {activeView === 'board' ? (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Upload Picture
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setActiveView('board')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0"
            >
              Analysis Board
            </button>
          )}
        </div>
      </header>

      {/* Main Workspace: Live AR / Ray-Ban Meta, GitHub Host, or Focused 2-Column Analysis Board */}
      <main id="top" className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 py-6">
        {activeView === 'ar' || activeView === 'glasses' ? (
          <LiveArView
            initialSource={activeView === 'glasses' ? 'rayban_meta' : arInitialSource}
            customBackendUrl={customBackendUrl}
            magnusEnabled={magnusEnabled}
            onToggleMagnusEnabled={() => setMagnusEnabled((v) => !v)}
            onSendToAnalysisBoard={handleSendFromArToBoard}
            onOpenPhoneCompanion={(code) => {
              setPhoneRoomCode(code);
              setActiveView('phone');
            }}
          />
        ) : activeView === 'github' ? (
          <GitHubHostView
            onOpenPhoneStandalone={() => setActiveView('phone')}
            onOpenRayBanMeta={() => {
              setArInitialSource('rayban_meta');
              setActiveView('glasses');
            }}
            onBackendUrlChanged={(url) => setCustomBackendUrl(url)}
          />
        ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_410px] gap-8 items-start">
          {/* Left Column: Board + Eval Bar + Mid-Game Piece Editor + Arrow-Key Navigation */}
          <section
            className="flex flex-col items-center lg:sticky lg:top-20"
            aria-label="Interactive chessboard"
          >
            {/* Compact Board Utility Row */}
            <div className="w-full max-w-[616px] flex items-center justify-between gap-3 mb-3">
              <div className="text-xs text-slate-600 dark:text-slate-400 truncate">
                {isEditMode ? (
                  <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                    Editing Pieces · Click any square to place or remove
                  </span>
                ) : isBattleRunning ? (
                  <>
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      Live Fight
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>
                      {activeTurn === magnusColor ? 'Magnus Carlsen' : 'Stockfish'} ({activeTurn === 'w' ? 'White' : 'Black'}) to move
                    </span>
                  </>
                ) : (
                  <>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {isYourTurn ? 'Your Turn' : "Opponent's Turn"}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>{activeTurn === 'w' ? 'White' : 'Black'} to move</span>
                    <span aria-hidden="true"> · </span>
                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                      {opening.name}
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleHeaderBattleClick}
                  aria-label="Toggle Magnus vs Stockfish battle"
                  className={`inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                    isBattleRunning
                      ? 'border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {isBattleRunning ? (
                    <>
                      <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                      Pause Fight
                    </>
                  ) : (
                    <>
                      <Swords className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                      Fight
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsBattleRunning(false);
                    setEditError(null);
                    setIsEditMode((v) => !v);
                  }}
                  aria-pressed={isEditMode}
                  aria-label="Edit pieces on board"
                  className={`inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                    isEditMode
                      ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                  Edit Pieces
                </button>
                <button
                  type="button"
                  onClick={() => setOrientation((o) => (o === 'w' ? 'b' : 'w'))}
                  aria-label="Flip board"
                  className="p-2 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <FlipVertical2 className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleResetBoard}
                  aria-label="Reset board"
                  className="p-2 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsDarkMode((d) => !d)}
                  aria-label={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                  className="p-2 rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  {isDarkMode ? (
                    <Sun className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Moon className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {/* Eval Bar + Interactive Chessboard */}
            <div className="w-full max-w-[616px] flex items-stretch gap-2.5">
              <EvalBar
                scoreCp={evalCp}
                mate={evalMate}
                orientation={orientation}
                isAnalyzing={isAnalyzing}
              />
              <ChessBoard
                fen={currentFen}
                orientation={orientation}
                lastMove={lastMove}
                engineLines={
                  boardTriggerMode === 'both_turns' || isYourTurn
                    ? activeAnalysis.current.lines
                    : []
                }
                hoveredEngineLine={hoveredEngineLine}
                onMove={handleBoardMove}
                isEditMode={isEditMode}
                editTool={editTool}
                onEditSquare={handleEditSquare}
              />
            </div>

            {/* Mid-Game Piece Editor Bar (Add/Remove pieces & continue immediately) */}
            {isEditMode && (
              <PieceEditorBar
                selectedTool={editTool}
                onSelectTool={setEditTool}
                onDone={() => {
                  setIsEditMode(false);
                  setEditError(null);
                }}
                error={editError}
              />
            )}

            {/* Chess.com-Style Undo / Redo Navigation Strip */}
            <div
              className="w-full max-w-[616px] mt-3 flex flex-wrap items-center justify-between gap-3 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50"
              aria-label="Move navigation controls"
            >
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsBattleRunning(false);
                    setCurrentPly(0);
                  }}
                  disabled={currentPly === 0}
                  aria-label="Jump to start (Up Arrow)"
                  title="Jump to start (↑)"
                  className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 transition-colors"
                >
                  <ChevronFirst className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsBattleRunning(false);
                    setCurrentPly((p) => applyHistoryNavigation(p, history.length, 'undo'));
                  }}
                  disabled={currentPly === 0}
                  aria-label="Undo move (Left Arrow)"
                  title="Undo move (←)"
                  className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center gap-1 px-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 text-xs font-medium transition-colors whitespace-nowrap"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  Undo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsBattleRunning(false);
                    setCurrentPly((p) => applyHistoryNavigation(p, history.length, 'redo'));
                  }}
                  disabled={currentPly >= history.length}
                  aria-label="Redo move (Right Arrow)"
                  title="Redo move (→)"
                  className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center gap-1 px-2.5 rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 text-xs font-medium transition-colors whitespace-nowrap"
                >
                  Redo
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsBattleRunning(false);
                    setCurrentPly(history.length);
                  }}
                  disabled={currentPly >= history.length}
                  aria-label="Jump to latest move (Down Arrow)"
                  title="Jump to latest (↓)"
                  className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 transition-colors"
                >
                  <ChevronLast className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>

              <div
                className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400"
                data-testid="ply-status"
              >
                {activeMoveEntry
                  ? activeMoveEntry.isEdit
                    ? `Board edit (${activeMoveEntry.san})`
                    : `Move ${activeMoveEntry.moveNumber}${activeMoveEntry.color === 'w' ? '.' : '...'} ${activeMoveEntry.san}`
                  : 'Starting position'}
                <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">
                  {' '}
                  ·{' '}
                </span>
                <span>← → keys</span>
              </div>
            </div>

            {/* Instant Move / FEN Input + Site Variables Bar (100% Standalone on GitHub Pages) */}
            <QuickSetupBar
              playerSide={playerSide}
              onPlayerSideChange={handlePlayerSideChange}
              enginePersona={enginePersona}
              onEnginePersonaChange={setEnginePersona}
              triggerMode={boardTriggerMode}
              onTriggerModeChange={setBoardTriggerMode}
              magnusEnabled={magnusEnabled}
              onToggleMagnusEnabled={() => setMagnusEnabled((v) => !v)}
              voiceSettings={voiceSettings}
              onVoiceSettingsChange={(next) => setVoiceSettings(saveMagnusVoiceSettings(next))}
              topMoveLabel={
                topLine
                  ? `${topLine.bestSan} (${formatEvalScore(topLine.scoreCp, topLine.mate)})`
                  : null
              }
              topMoveUci={topLine ? `${topLine.bestFrom}${topLine.bestTo}` : null}
              shouldShowBestMove={boardTriggerMode === 'both_turns' || isYourTurn}
              onPlayBestMove={() => {
                if (topLine) {
                  handlePlayMoveUci(`${topLine.bestFrom}${topLine.bestTo}`);
                }
              }}
              onSubmitMoveOrFen={handleSubmitMoveOrFen}
            />
          </section>

          {/* Right Column: Picture Scanner + Engines + Talking AI Magnus + Magnus vs Stockfish + Moves */}
          <aside
            className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520] px-5 pt-5 pb-2"
            aria-label="Picture scanner, engines, Magnus AI coach, and arena"
          >
            <PictureUploadCard
              onScanSuccess={handleScanSuccess}
              onOpenPieceEditor={() => {
                setIsBattleRunning(false);
                setEditError(null);
                setIsEditMode(true);
              }}
              fileInputRef={fileInputRef}
            />
            <RecommendationsPanel
              enginePersona={enginePersona}
              onEnginePersonaChange={setEnginePersona}
              dualAnalysis={stockfishAnalysis}
              magnusAnalysis={magnusAnalysis}
              opening={opening}
              isAnalyzing={isAnalyzing}
              playerSide={playerSide}
              onPlayerSideChange={handlePlayerSideChange}
              onTurnChange={handleTurnChange}
              hoveredLine={hoveredEngineLine}
              onHoverLine={setHoveredEngineLine}
              onPlayMove={handlePlayMoveUci}
              history={history}
              currentPly={currentPly}
              onJumpToPly={(ply) => {
                setIsBattleRunning(false);
                setCurrentPly(ply);
              }}
              coachSlot={
                <MagnusCoachPanel
                  fen={currentFen}
                  history={history}
                  currentPly={currentPly}
                  playerSide={playerSide}
                  opening={opening}
                  magnusAnalysis={magnusAnalysis}
                  recommendedMove={
                    topLine ? { san: topLine.bestSan, to: topLine.bestTo } : null
                  }
                  moveTriggerId={moveTriggerId}
                  battleReaction={battleReaction}
                  magnusEnabled={magnusEnabled}
                  onToggleMagnusEnabled={() => setMagnusEnabled((v) => !v)}
                  voiceSettings={voiceSettings}
                />
              }
              battleSlot={
                <div ref={battlePanelRef}>
                  <EngineBattlePanel
                    isBattleRunning={isBattleRunning}
                    magnusColor={magnusColor}
                    activeTurn={activeTurn}
                    pace={battlePace}
                    outcome={battleOutcome}
                    battleMoveCount={battleMoveCount}
                    lastBattleNote={lastBattleNote}
                    onToggleBattle={handleToggleBattle}
                    onStepMove={executeBattleStep}
                    onSwapSides={() => setMagnusColor((c) => (c === 'w' ? 'b' : 'w'))}
                    onPaceChange={setBattlePace}
                    onNewDuel={handleNewDuel}
                  />
                </div>
              }
            />
          </aside>
        </div>
        )}
      </main>
    </div>
  );
}
