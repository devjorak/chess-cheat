import test from 'node:test';
import assert from 'node:assert/strict';
import { getBattleOutcome, pickBattleMove } from './battleEngine';

test('pickBattleMove selects sound GM opening moves and lively Magnus commentary', () => {
  const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const magnusMove = pickBattleMove({
    fen: startFen,
    fighter: 'magnus',
    magnusColor: 'w',
    history: [],
    randomFn: () => 0.0,
  });

  assert.ok(magnusMove);
  assert.equal(magnusMove.fighter, 'magnus');
  assert.equal(magnusMove.san, 'e4');
  assert.ok(magnusMove.commentary.length > 15);
  assert.ok(magnusMove.mood.length > 2);
});

test('pickBattleMove finds forced mate in 1 for Stockfish and detects battle victory', () => {
  // White has Rd8# back-rank mate
  const mateInOneFen = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';
  const sfMove = pickBattleMove({
    fen: mateInOneFen,
    fighter: 'stockfish',
    magnusColor: 'b',
    history: [],
  });

  assert.ok(sfMove);
  assert.equal(sfMove.san, 'Rd8#');
  assert.equal(sfMove.from, 'd1');
  assert.equal(sfMove.to, 'd8');

  const checkmatedFen = '3R2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 1 1';
  const outcome = getBattleOutcome(checkmatedFen, 'b');
  assert.equal(outcome.finished, true);
  if (outcome.finished) {
    assert.equal(outcome.winner, 'stockfish');
    assert.ok(outcome.headline.includes('Stockfish'));
  }
});

test('getBattleOutcome detects threefold repetition draw', () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
  const outcome = getBattleOutcome(fen, 'w', [fen, fen, fen]);
  assert.equal(outcome.finished, true);
  if (outcome.finished) {
    assert.equal(outcome.winner, 'draw');
  }
});
