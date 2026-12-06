import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import {
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  FlipVertical2,
  Moon,
  RotateCcw,
  Sun,
  Upload,
} from 'lucide-react';
import { BoardScanResponse, HistoryMove, PieceColor } from './types/chess';
import { moveToUci, parseUserMove } from './engine/chessEngine';
import { toggleFenTurn } from './engine/fenParser';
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
import { detectOpeningAndPhase } from './engine/openingDetector';
import { ChessBoard } from './components/ChessBoard';
import { EvalBar } from './components/EvalBar';
import { PictureUploadCard } from './components/PictureUploadCard';
import { RecommendationsPanel } from './components/RecommendationsPanel';
import { MagnusCoachPanel } from './components/MagnusCoachPanel';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const DARK_MODE_KEY = 'chesslens_dark_mode_v1';

function readDarkMode(): boolean {
  try {
    const raw = window.localStorage.getItem(DARK_MODE_KEY);
    if (!raw) return true;
    return JSON.parse(raw) === true;
  } catch {
    return true;
  }
}

export default function App() {
  const [baseFen, setBaseFen] = useState<string>(START_FEN);
  const [history, setHistory] = useState<HistoryMove[]>([]);
  const [currentPly, setCurrentPly] = useState<number>(0);
  const [orientation, setOrientation] = useState<PieceColor>('w');
  const [playerSide, setPlayerSide] = useState<PieceColor>('w');
  const [enginePersona, setEnginePersona] = useState<EnginePersona>('stockfish');
  const [hoveredEngineLine, setHoveredEngineLine] = useState<number | null>(null);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(readDarkMode);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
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
    if (!activeMoveEntry) return null;
    return { from: activeMoveEntry.from, to: activeMoveEntry.to };
  }, [activeMoveEntry]);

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

  // Compute Stockfish and Magnus Carlsen recommendations in a single fast pass (<100ms)
  useEffect(() => {
    setIsAnalyzing(true);
    const timer = window.setTimeout(() => {
      const cachedPrev = prevFen ? fenEvalCacheRef.current.get(prevFen) : undefined;
      const both = analyzeBothEnginesFast({
        fen: currentFen,
        prevFen,
        lastMove: activeMoveEntry,
        playerSide,
        prevBestSan: cachedPrev?.bestSan ?? null,
        prevScoreWhiteCp: cachedPrev?.scoreWhiteCp ?? null,
      });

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
      setCurrentPly((prev) => applyHistoryNavigation(prev, history.length, action));
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [history.length]);

  const handleBoardMove = useCallback(
    (from: string, to: string, promotion?: 'q' | 'r' | 'b' | 'n') => {
      try {
        const chess = new Chess(currentFen);
        const move = chess.move({ from, to, promotion: promotion ?? 'q' });
        if (!move) return;

        const truncated = history.slice(0, currentPly);
        const nextPly = truncated.length + 1;
        const moveNumber = Math.ceil(nextPly / 2);
        const entry: HistoryMove = {
          ply: nextPly,
          moveNumber,
          color: move.color,
          san: move.san,
          uci: moveToUci(move),
          fenAfter: chess.fen(),
          from: move.from,
          to: move.to,
        };

        setHistory([...truncated, entry]);
        setCurrentPly(nextPly);
        setHoveredEngineLine(null);
      } catch {
        // Ignore illegal moves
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

  const handleScanSuccess = useCallback((result: BoardScanResponse) => {
    setBaseFen(result.fen);
    setHistory([]);
    setCurrentPly(0);
    setOrientation(result.orientation);
    setPlayerSide(result.orientation);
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
      setBaseFen(toggled.fen);
      setHistory([]);
      setCurrentPly(0);
    },
    [currentFen]
  );

  const handleResetBoard = useCallback(() => {
    setBaseFen(START_FEN);
    setHistory([]);
    setCurrentPly(0);
    setHoveredEngineLine(null);
  }, []);

  const activeAnalysis = enginePersona === 'magnus' ? magnusAnalysis : stockfishAnalysis;
  const topLine = activeAnalysis.current.lines[0];
  const evalCp = topLine ? topLine.scoreCp : 0;
  const evalMate = topLine ? topLine.mate : null;
  const activeTurn = activeAnalysis.current.turn;
  const isYourTurn = activeTurn === playerSide;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-[#0B0F17] dark:text-slate-100">
      {/* Minimalist Top Bar */}
      <header className="sticky top-0 z-40 h-14 px-4 sm:px-6 flex items-center justify-between gap-8 border-b border-slate-200 dark:border-slate-800/90 bg-white/95 dark:bg-[#0E131D]/95 backdrop-blur-sm">
        <a
          href="#top"
          className="text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
        >
          ChessLens
        </a>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0"
        >
          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
          Upload Picture
        </button>
      </header>

      {/* Focused 2-Column Workspace */}
      <main id="top" className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_410px] gap-8 items-start">
          {/* Left Column: Board + Eval Bar + Chess.com Arrow-Key Navigation */}
          <section
            className="flex flex-col items-center lg:sticky lg:top-20"
            aria-label="Interactive chessboard"
          >
            {/* Compact Board Utility Row */}
            <div className="w-full max-w-[616px] flex items-center justify-between gap-3 mb-3">
              <div className="text-xs text-slate-600 dark:text-slate-400 truncate">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {isYourTurn ? 'Your Turn' : "Opponent's Turn"}
                </span>
                <span aria-hidden="true"> · </span>
                <span>{activeTurn === 'w' ? 'White' : 'Black'} to move</span>
                <span aria-hidden="true"> · </span>
                <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                  {opening.name}
                </span>
              </div>

              <div className="flex items-center gap-1 shrink-0">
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
                engineLines={activeAnalysis.current.lines}
                hoveredEngineLine={hoveredEngineLine}
                onMove={handleBoardMove}
              />
            </div>

            {/* Chess.com-Style Undo / Redo Navigation Strip */}
            <div
              className="w-full max-w-[616px] mt-3 flex flex-wrap items-center justify-between gap-3 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50"
              aria-label="Move navigation controls"
            >
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setCurrentPly(0)}
                  disabled={currentPly === 0}
                  aria-label="Jump to start (Up Arrow)"
                  title="Jump to start (↑)"
                  className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 transition-colors"
                >
                  <ChevronFirst className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setCurrentPly((p) => applyHistoryNavigation(p, history.length, 'undo'))
                  }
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
                  onClick={() =>
                    setCurrentPly((p) => applyHistoryNavigation(p, history.length, 'redo'))
                  }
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
                  onClick={() => setCurrentPly(history.length)}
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
                  ? `Move ${activeMoveEntry.moveNumber}${activeMoveEntry.color === 'w' ? '.' : '...'} ${activeMoveEntry.san}`
                  : 'Starting position'}
                <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">
                  {' '}
                  ·{' '}
                </span>
                <span>← → keys</span>
              </div>
            </div>
          </section>

          {/* Right Column: Picture Upload + Stockfish / Magnus Carlsen Engine + Talking AI Coach + Moves */}
          <aside
            className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1520] px-5 pt-5 pb-2"
            aria-label="Picture scanner, engines, and Magnus Carlsen AI coach"
          >
            <PictureUploadCard onScanSuccess={handleScanSuccess} fileInputRef={fileInputRef} />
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
              onJumpToPly={setCurrentPly}
              coachSlot={
                <MagnusCoachPanel
                  fen={currentFen}
                  history={history}
                  currentPly={currentPly}
                  playerSide={playerSide}
                  opening={opening}
                  magnusAnalysis={magnusAnalysis}
                />
              }
            />
          </aside>
        </div>
      </main>
    </div>
  );
}
