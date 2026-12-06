import React, { useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import { BoardEditorPiece, EngineLine, PieceColor } from '../types/chess';
import { ChessPieceSvg } from './ChessPieceSvg';

export type BoardEditTool = BoardEditorPiece | 'erase';

interface ChessBoardProps {
  fen: string;
  orientation: PieceColor;
  lastMove?: { from: string; to: string } | null;
  engineLines: EngineLine[];
  hoveredEngineLine: number | null;
  onMove: (from: string, to: string, promotion?: 'q' | 'r' | 'b' | 'n') => void;
  isEditMode?: boolean;
  editTool?: BoardEditTool;
  onEditSquare?: (square: string, piece: BoardEditorPiece | null) => void;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['8', '7', '6', '5', '4', '3', '2', '1'];

const BOARD_COLORS = {
  lightSquare: '#EEEED2',
  darkSquare: '#769656',
  lastMoveLight: '#F6F669',
  lastMoveDark: '#BACA2B',
  coordLight: '#769656',
  coordDark: '#EEEED2',
  boardBorder: '#4B5F39',
  bestArrow: '#10B981',
  altArrow: '#F59E0B',
};

const PIECE_LABELS: Record<string, string> = {
  p: 'Pawn',
  n: 'Knight',
  b: 'Bishop',
  r: 'Rook',
  q: 'Queen',
  k: 'King',
};

function squareToCoords(square: string, orientation: PieceColor): { x: number; y: number } {
  const fileIdx = FILES.indexOf(square[0]);
  const rankIdx = 8 - Number(square[1]);
  const col = orientation === 'w' ? fileIdx : 7 - fileIdx;
  const row = orientation === 'w' ? rankIdx : 7 - rankIdx;
  return {
    x: col * 100 + 50,
    y: row * 100 + 50,
  };
}

export const ChessBoard: React.FC<ChessBoardProps> = ({
  fen,
  orientation,
  lastMove,
  engineLines,
  hoveredEngineLine,
  onMove,
  isEditMode = false,
  editTool = 'erase',
  onEditSquare,
}) => {
  const [selectedSquare, setSelectedSquare] = useState<string | null>(null);
  const [dragFrom, setDragFrom] = useState<string | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<{ from: string; to: string } | null>(
    null
  );

  const chess = useMemo(() => {
    try {
      return new Chess(fen);
    } catch {
      return new Chess();
    }
  }, [fen]);

  const legalTargets = useMemo(() => {
    if (isEditMode || !selectedSquare) return new Map<string, boolean>();
    const moves = chess.moves({ square: selectedSquare as never, verbose: true });
    const map = new Map<string, boolean>();
    for (const m of moves) {
      map.set(m.to, Boolean(m.captured));
    }
    return map;
  }, [chess, selectedSquare, isEditMode]);

  const boardMatrix = chess.board();
  const displayRows = orientation === 'w' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];
  const displayCols = orientation === 'w' ? [0, 1, 2, 3, 4, 5, 6, 7] : [7, 6, 5, 4, 3, 2, 1, 0];

  const kingInCheckSquare = useMemo(() => {
    if (!chess.inCheck()) return null;
    const turn = chess.turn();
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = boardMatrix[r][c];
        if (piece && piece.type === 'k' && piece.color === turn) {
          return `${FILES[c]}${8 - r}`;
        }
      }
    }
    return null;
  }, [boardMatrix, chess]);

  const arrows = useMemo(() => {
    if (isEditMode) return [];
    return engineLines.slice(0, 3).map((line, idx) => {
      const isHovered = hoveredEngineLine === line.multipv;
      const isPrimary = idx === 0;
      return {
        id: `eng-${line.multipv}-${line.bestFrom}-${line.bestTo}`,
        from: line.bestFrom,
        to: line.bestTo,
        color: isPrimary ? BOARD_COLORS.bestArrow : BOARD_COLORS.altArrow,
        strokeWidth: isHovered ? 20 : isPrimary ? 18 : 12,
        opacity: isHovered ? 0.96 : isPrimary ? 0.86 : 0.48,
        badgeText: isPrimary ? '1' : `${line.multipv}`,
      };
    });
  }, [engineLines, hoveredEngineLine, isEditMode]);

  const attemptMove = (from: string, to: string) => {
    const piece = chess.get(from as never);
    if (
      piece &&
      piece.type === 'p' &&
      ((piece.color === 'w' && to[1] === '8') || (piece.color === 'b' && to[1] === '1'))
    ) {
      const legal = chess.moves({ square: from as never, verbose: true }).some((m) => m.to === to);
      if (legal) {
        setPendingPromotion({ from, to });
        setSelectedSquare(null);
        return;
      }
    }
    onMove(from, to);
    setSelectedSquare(null);
  };

  const handleSquareClick = (square: string) => {
    if (isEditMode && onEditSquare) {
      const existing = chess.get(square as never);
      if (editTool === 'erase') {
        onEditSquare(square, null);
      } else if (
        existing &&
        existing.type === editTool.type &&
        existing.color === editTool.color &&
        existing.type !== 'k'
      ) {
        // Clicking the same non-king piece toggles it off cleanly
        onEditSquare(square, null);
      } else {
        onEditSquare(square, editTool);
      }
      setSelectedSquare(null);
      return;
    }

    if (pendingPromotion) {
      setPendingPromotion(null);
      return;
    }

    if (selectedSquare && legalTargets.has(square)) {
      attemptMove(selectedSquare, square);
      return;
    }

    const piece = chess.get(square as never);
    if (piece && piece.color === chess.turn()) {
      setSelectedSquare(selectedSquare === square ? null : square);
    } else {
      setSelectedSquare(null);
    }
  };

  const handlePromotionChoice = (promo: 'q' | 'r' | 'b' | 'n') => {
    if (!pendingPromotion) return;
    onMove(pendingPromotion.from, pendingPromotion.to, promo);
    setPendingPromotion(null);
  };

  return (
    <div
      className={`relative aspect-square w-full max-w-[580px] select-none rounded-md overflow-hidden shadow-sm ${
        isEditMode ? 'ring-2 ring-emerald-500 ring-offset-2 ring-offset-slate-50 dark:ring-offset-[#0B0F17]' : ''
      }`}
      style={{ border: `1px solid ${BOARD_COLORS.boardBorder}` }}
      data-testid="chessboard"
      data-fen={fen}
      data-edit-mode={isEditMode ? 'true' : 'false'}
    >
      {/* 8x8 Square Grid */}
      <div className="grid grid-cols-8 grid-rows-8 w-full h-full">
        {displayRows.map((rowIdx, visualRow) =>
          displayCols.map((colIdx, visualCol) => {
            const square = `${FILES[colIdx]}${RANKS[rowIdx]}`;
            const isLight = (rowIdx + colIdx) % 2 === 0;
            const piece = boardMatrix[rowIdx][colIdx];
            const isSelected = !isEditMode && selectedSquare === square;
            const isLastMove = !isEditMode && (lastMove?.from === square || lastMove?.to === square);
            const isLegalTarget = legalTargets.has(square);
            const isCaptureTarget = legalTargets.get(square) === true;
            const isCheckSquare = kingInCheckSquare === square;

            let bgColor = isLight ? BOARD_COLORS.lightSquare : BOARD_COLORS.darkSquare;
            if (isLastMove) {
              bgColor = isLight ? BOARD_COLORS.lastMoveLight : BOARD_COLORS.lastMoveDark;
            }

            const pieceDesc = piece
              ? `${piece.color === 'w' ? 'White' : 'Black'} ${PIECE_LABELS[piece.type]}`
              : 'empty';

            return (
              <button
                key={square}
                type="button"
                data-square={square}
                aria-label={`Square ${square}, ${pieceDesc}`}
                onClick={() => handleSquareClick(square)}
                onContextMenu={(e) => {
                  if (isEditMode && onEditSquare) {
                    e.preventDefault();
                    onEditSquare(square, null);
                  }
                }}
                draggable={!isEditMode && Boolean(piece && piece.color === chess.turn())}
                onDragStart={() => {
                  if (!isEditMode && piece && piece.color === chess.turn()) {
                    setDragFrom(square);
                    setSelectedSquare(square);
                  }
                }}
                onDragOver={(e) => {
                  if (!isEditMode && dragFrom) e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (!isEditMode && dragFrom && dragFrom !== square) {
                    const legal = chess
                      .moves({ square: dragFrom as never, verbose: true })
                      .some((m) => m.to === square);
                    if (legal) {
                      attemptMove(dragFrom, square);
                    }
                  }
                  setDragFrom(null);
                }}
                className={`relative w-full h-full flex items-center justify-center p-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-400 transition-colors duration-100 ${
                  isEditMode ? 'cursor-crosshair hover:brightness-95' : ''
                }`}
                style={{ backgroundColor: bgColor }}
              >
                {isSelected && (
                  <span
                    className="pointer-events-none absolute inset-0 bg-emerald-400/35 ring-2 ring-inset ring-emerald-500"
                    aria-hidden="true"
                  />
                )}

                {isCheckSquare && (
                  <span
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background:
                        'radial-gradient(circle, rgba(239,68,68,0.68) 0%, rgba(220,38,38,0.35) 62%, transparent 80%)',
                    }}
                    aria-hidden="true"
                  />
                )}

                {visualCol === 0 && (
                  <span
                    className="pointer-events-none absolute top-0.5 left-1 font-mono text-[10px] font-semibold leading-none"
                    style={{ color: isLight ? BOARD_COLORS.coordLight : BOARD_COLORS.coordDark }}
                    aria-hidden="true"
                  >
                    {RANKS[rowIdx]}
                  </span>
                )}
                {visualRow === 7 && (
                  <span
                    className="pointer-events-none absolute bottom-0.5 right-1 font-mono text-[10px] font-semibold leading-none"
                    style={{ color: isLight ? BOARD_COLORS.coordLight : BOARD_COLORS.coordDark }}
                    aria-hidden="true"
                  >
                    {FILES[colIdx]}
                  </span>
                )}

                {piece && (
                  <span className="relative z-10 w-[84%] h-[84%] flex items-center justify-center pointer-events-none">
                    <ChessPieceSvg type={piece.type} color={piece.color} />
                  </span>
                )}

                {isLegalTarget && !isCaptureTarget && (
                  <span
                    className="pointer-events-none relative z-20 w-[26%] h-[26%] rounded-full bg-slate-900/30 dark:bg-slate-950/40"
                    aria-hidden="true"
                  />
                )}
                {isLegalTarget && isCaptureTarget && (
                  <span
                    className="pointer-events-none absolute inset-[6%] z-20 rounded-full border-[5px] border-slate-900/30 dark:border-slate-950/45"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })
        )}
      </div>

      {/* SVG Stockfish Recommendation Arrows */}
      <svg
        viewBox="0 0 800 800"
        className="pointer-events-none absolute inset-0 w-full h-full z-20"
        aria-hidden="true"
      >
        {arrows.map((arrow) => {
          const start = squareToCoords(arrow.from, orientation);
          const end = squareToCoords(arrow.to, orientation);
          const dx = end.x - start.x;
          const dy = end.y - start.y;
          const len = Math.hypot(dx, dy);
          if (len < 1) return null;

          const ux = dx / len;
          const uy = dy / len;
          const headLen = Math.max(24, arrow.strokeWidth * 1.9);
          const headWidth = Math.max(26, arrow.strokeWidth * 2.15);
          const startOffset = 22;
          const endOffset = 14;

          const sx = start.x + ux * startOffset;
          const sy = start.y + uy * startOffset;
          const ex = end.x - ux * (endOffset + headLen * 0.72);
          const ey = end.y - uy * (endOffset + headLen * 0.72);
          const tipX = end.x - ux * endOffset;
          const tipY = end.y - uy * endOffset;

          const px = -uy;
          const py = ux;
          const leftX = tipX - ux * headLen + px * (headWidth / 2);
          const leftY = tipY - uy * headLen + py * (headWidth / 2);
          const rightX = tipX - ux * headLen - px * (headWidth / 2);
          const rightY = tipY - uy * headLen - py * (headWidth / 2);

          const badgeX = Math.max(24, Math.min(776, end.x + 28));
          const badgeY = Math.max(24, Math.min(776, end.y - 28));

          return (
            <g key={arrow.id} opacity={arrow.opacity}>
              <line
                x1={sx}
                y1={sy}
                x2={ex}
                y2={ey}
                stroke={arrow.color}
                strokeWidth={arrow.strokeWidth}
                strokeLinecap="round"
              />
              <polygon
                points={`${tipX},${tipY} ${leftX},${leftY} ${rightX},${rightY}`}
                fill={arrow.color}
              />
              <g transform={`translate(${badgeX}, ${badgeY})`}>
                <circle r="16" fill={arrow.color} stroke="#0B0F17" strokeWidth="2.5" />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fill="#FFFFFF"
                  fontSize="14"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {arrow.badgeText}
                </text>
              </g>
            </g>
          );
        })}
      </svg>

      {/* Pawn Promotion Chooser Modal */}
      {pendingPromotion && (
        <div
          className="absolute inset-0 z-30 bg-slate-950/60 flex items-center justify-center p-4"
          role="dialog"
          aria-label="Choose promotion piece"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-3 shadow-lg flex items-center gap-2">
            {(['q', 'r', 'b', 'n'] as const).map((promo) => (
              <button
                key={promo}
                type="button"
                onClick={() => handlePromotionChoice(promo)}
                aria-label={`Promote to ${PIECE_LABELS[promo]}`}
                className="w-12 h-12 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-emerald-500/15 hover:border-emerald-500 p-1.5 transition-colors"
              >
                <ChessPieceSvg type={promo} color={chess.turn()} />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
