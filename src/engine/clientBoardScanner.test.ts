import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { SquareCellStats, classifyBoardGridStats } from './clientBoardScanner';

function makeEmptyCell(isLight: boolean): SquareCellStats {
  const luma = isLight ? 225 : 115;
  return {
    borderLuma: luma,
    centerLuma: luma,
    edgeEnergy: 3,
    colorDelta: 2,
    brightFraction: isLight ? 0.9 : 0.0,
    darkFraction: 0.0,
    fillRatio: 0.01,
    meanR: isLight ? 235 : 110,
    meanG: isLight ? 235 : 148,
    meanB: isLight ? 210 : 88,
  };
}

function makePieceCell(isLight: boolean, pieceColor: 'w' | 'b', fillRatio = 0.32): SquareCellStats {
  const base = makeEmptyCell(isLight);
  return {
    ...base,
    centerLuma: pieceColor === 'w' ? 238 : 34,
    edgeEnergy: 38,
    colorDelta: pieceColor === 'w' ? (isLight ? 26 : 115) : (isLight ? 185 : 78),
    brightFraction: pieceColor === 'w' ? 0.72 : 0.05,
    darkFraction: pieceColor === 'w' ? 0.08 : 0.74,
    fillRatio,
  };
}

test('classifyBoardGridStats reconstructs starting ranks, detects green board, and returns legal FEN', () => {
  const cells: SquareCellStats[][] = [];
  for (let r = 0; r < 8; r++) {
    const row: SquareCellStats[] = [];
    for (let c = 0; c < 8; c++) {
      const isLight = (r + c) % 2 === 0;
      if (r <= 1) row.push(makePieceCell(isLight, 'b', r === 0 ? 0.35 : 0.22));
      else if (r >= 6) row.push(makePieceCell(isLight, 'w', r === 7 ? 0.35 : 0.22));
      else row.push(makeEmptyCell(isLight));
    }
    cells.push(row);
  }

  const result = classifyBoardGridStats(cells, 'auto', 'w');
  assert.equal(result.orientation, 'w');
  assert.equal(result.pieceCount, 32);
  assert.equal(result.boardAppearance.style, 'Tournament Green Chessboard');

  // Resulting FEN must load cleanly in chess.js
  const chess = new Chess(result.fen);
  assert.equal(chess.turn(), 'w');
  assert.equal(chess.get('e1')?.type, 'k');
  assert.equal(chess.get('e1')?.color, 'w');
  assert.equal(chess.get('e8')?.type, 'k');
  assert.equal(chess.get('e8')?.color, 'b');
});
