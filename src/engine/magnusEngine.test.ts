import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { analyzeMagnusDualTurn, scanBoardProblems } from './magnusEngine';

test('analyzeMagnusDualTurn returns human-style moves, reasons, emotion, and opponent reply', () => {
  const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const result = analyzeMagnusDualTurn({
    fen: startFen,
    prevFen: null,
    lastMove: null,
    playerSide: 'w',
    depth: 2,
  });

  assert.equal(result.current.engineName, 'Magnus Carlsen (Human GM Style)');
  assert.ok(result.current.lines.length >= 1, 'Expected Magnus recommended moves');
  assert.ok(result.humanReasons[1], 'Expected human rationale for top move');
  assert.ok(result.emotion.label.length > 0, 'Expected human emotion label');
  assert.ok(result.emotion.thought.length > 0, 'Expected human inner thought');
  assert.ok(result.opponentReply && result.opponentReply.lines.length >= 1, 'Expected opponent reply');
});

test('analyzeMagnusDualTurn detects a blatant queen blunder and shifts emotion to frustrated', () => {
  // White has a clean position, then hangs the Queen on h5 where Black's knight on f6 takes it
  const prevFen = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/2N5/PPPP1PPP/R1BQK1NR w KQkq - 4 4';
  const chess = new Chess(prevFen);
  const blunder = chess.move('Qh5'); // Drops the queen to Nxh5!
  assert.ok(blunder);

  const result = analyzeMagnusDualTurn({
    fen: chess.fen(),
    prevFen,
    lastMove: {
      ply: 7,
      moveNumber: 4,
      color: 'w',
      san: blunder.san,
      uci: 'd1h5',
      fenAfter: chess.fen(),
      from: 'd1',
      to: 'h5',
    },
    playerSide: 'w',
    depth: 2,
  });

  assert.ok(result.mistakeReport, 'Expected mistake report');
  assert.equal(result.mistakeReport?.verdict, 'blunder');
  assert.equal(result.emotion.tone, 'frustrated');
  assert.ok(result.mistakeReport!.problems.length >= 1, 'Expected at least 1 concrete problem');
});

test('scanBoardProblems flags an undefended hanging queen under attack', () => {
  const hangingQueenFen = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/5N2/PPPP1PPP/RNB1K2R b KQkq - 5 4';
  const problems = scanBoardProblems(hangingQueenFen, 'w');
  assert.ok(
    problems.some((p) => p.toLowerCase().includes('queen') && p.includes('h5')),
    `Expected hanging queen problem on h5, got: ${JSON.stringify(problems)}`
  );
});
