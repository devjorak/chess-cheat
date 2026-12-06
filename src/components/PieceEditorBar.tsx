import React from 'react';
import { Check, Eraser } from 'lucide-react';
import { BoardEditorPiece } from '../types/chess';
import { ChessPieceSvg } from './ChessPieceSvg';
import { BoardEditTool } from './ChessBoard';

interface PieceEditorBarProps {
  selectedTool: BoardEditTool;
  onSelectTool: (tool: BoardEditTool) => void;
  onDone: () => void;
  error: string | null;
}

const PIECE_ORDER: Array<BoardEditorPiece['type']> = ['q', 'r', 'b', 'n', 'p', 'k'];

const PIECE_NAMES: Record<BoardEditorPiece['type'], string> = {
  q: 'Queen',
  r: 'Rook',
  b: 'Bishop',
  n: 'Knight',
  p: 'Pawn',
  k: 'King',
};

export const PieceEditorBar: React.FC<PieceEditorBarProps> = ({
  selectedTool,
  onSelectTool,
  onDone,
  error,
}) => {
  const isSelected = (color: 'w' | 'b', type: BoardEditorPiece['type']) =>
    selectedTool !== 'erase' && selectedTool.color === color && selectedTool.type === type;

  return (
    <div
      className="w-full max-w-[616px] mt-3 rounded-lg border border-emerald-500/50 bg-white dark:bg-slate-900/80 p-3 space-y-2.5"
      role="region"
      aria-label="Mid-game piece editor"
      data-testid="piece-editor-bar"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Edit Pieces Mid-Game
          </span>
          <span className="ml-2 text-[11px] text-slate-500 dark:text-slate-400">
            Click squares to place or right-click to remove
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSelectTool('erase')}
            aria-pressed={selectedTool === 'erase'}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
              selectedTool === 'erase'
                ? 'border-rose-500 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Eraser className="w-3.5 h-3.5" aria-hidden="true" />
            Remove
          </button>

          <button
            type="button"
            onClick={onDone}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold rounded-md bg-emerald-600 text-white hover:bg-emerald-500 transition-colors whitespace-nowrap"
          >
            <Check className="w-3.5 h-3.5" aria-hidden="true" />
            Done &amp; Continue
          </button>
        </div>
      </div>

      {/* White & Black Piece Palette */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {(['w', 'b'] as const).map((color) => (
          <div
            key={color}
            className="flex items-center gap-1 p-1 rounded-md bg-slate-100/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800"
            role="group"
            aria-label={color === 'w' ? 'White pieces' : 'Black pieces'}
          >
            <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 px-1.5 shrink-0">
              {color === 'w' ? 'White' : 'Black'}
            </span>
            {PIECE_ORDER.map((type) => {
              const active = isSelected(color, type);
              return (
                <button
                  key={`${color}-${type}`}
                  type="button"
                  onClick={() => onSelectTool({ color, type })}
                  aria-pressed={active}
                  aria-label={`Add ${color === 'w' ? 'White' : 'Black'} ${PIECE_NAMES[type]}`}
                  className={`flex-1 h-9 p-1 rounded flex items-center justify-center transition-colors ${
                    active
                      ? 'bg-emerald-500/20 ring-2 ring-emerald-500'
                      : 'hover:bg-slate-200/80 dark:hover:bg-slate-800'
                  }`}
                >
                  <ChessPieceSvg type={type} color={color} />
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {error && (
        <p className="text-xs text-rose-600 dark:text-rose-400" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};
