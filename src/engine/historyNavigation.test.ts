import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeWithOpponentReply,
  applyHistoryNavigation,
  resolveHistoryKeyAction,
} from './historyNavigation';

test('resolveHistoryKeyAction maps Chess.com arrow keys and ignores editable or modified keys', () => {
  assert.equal(resolveHistoryKeyAction('ArrowLeft'), 'undo');
  assert.equal(resolveHistoryKeyAction('ArrowRight'), 'redo');
  assert.equal(resolveHistoryKeyAction('ArrowUp'), 'start');
  assert.equal(resolveHistoryKeyAction('ArrowDown'), 'end');
  assert.equal(resolveHistoryKeyAction('Enter'), null);
  assert.equal(resolveHistoryKeyAction('ArrowLeft', { isEditableTarget: true }), null);
  assert.equal(resolveHistoryKeyAction('ArrowRight', { hasModifier: true }), null);
});

test('applyHistoryNavigation steps undo/redo and jumps cleanly within bounds', () => {
  assert.equal(applyHistoryNavigation(3, 5, 'undo'), 2);
  assert.equal(applyHistoryNavigation(0, 5, 'undo'), 0);
  assert.equal(applyHistoryNavigation(2, 5, 'redo'), 3);
  assert.equal(applyHistoryNavigation(5, 5, 'redo'), 5);
  assert.equal(applyHistoryNavigation(4, 5, 'start'), 0);
  assert.equal(applyHistoryNavigation(1, 5, 'end'), 5);
});

test('analyzeWithOpponentReply returns best moves for active side and opponent expected reply', () => {
  const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const result = analyzeWithOpponentReply(startFen, { depth: 2, multiPv: 3 });

  assert.equal(result.current.turn, 'w');
  assert.ok(result.current.lines.length >= 1, 'Expected at least 1 recommended move for White');
  assert.ok(result.afterBestMoveFen, 'Expected resulting FEN after top White move');
  assert.ok(result.opponentReply, 'Expected Stockfish reply analysis for Black');
  assert.equal(result.opponentReply?.turn, 'b');
  assert.ok(
    (result.opponentReply?.lines.length ?? 0) >= 1,
    'Expected at least 1 recommended reply for Black'
  );
});

test('analyzeWithOpponentReply handles checkmate positions without crashing', () => {
  const mateInOneFen = '6k1/5ppp/8/8/8/8/8/4R1K1 w - - 0 1';
  const result = analyzeWithOpponentReply(mateInOneFen, { depth: 2, multiPv: 2 });

  assert.equal(result.current.lines[0]?.bestSan, 'Re8#');
  assert.equal(result.opponentReply?.status, 'checkmate');
  assert.equal(result.opponentReply?.lines.length, 0);
});
