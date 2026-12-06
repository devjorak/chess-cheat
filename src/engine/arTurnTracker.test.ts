import test from 'node:test';
import assert from 'node:assert/strict';
import { detectBoardTransition, evaluateArSuggestionGate } from './arTurnTracker';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const AFTER_E4_E5_DEFAULT_W = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';

test('detectBoardTransition identifies exact legal move and mover color between camera frames', () => {
  const t1 = detectBoardTransition(START_FEN, AFTER_E4);
  assert.equal(t1.changed, true);
  assert.equal(t1.detectedSan, 'e4');
  assert.equal(t1.moverColor, 'w');
  assert.equal(t1.inferredNextTurn, 'b');

  // Even when a physical board scan has no turn highlight, transition still finds Black played e5
  const t2 = detectBoardTransition(AFTER_E4, AFTER_E4_E5_DEFAULT_W);
  assert.equal(t2.changed, true);
  assert.equal(t2.detectedSan, 'e5');
  assert.equal(t2.moverColor, 'b');
  assert.equal(t2.inferredNextTurn, 'w');
});

test('evaluateArSuggestionGate hides arrows while waiting for opponent in opponent_only mode', () => {
  const waiting = evaluateArSuggestionGate({
    activeTurn: 'b',
    playerSide: 'w',
    triggerMode: 'opponent_only',
  });
  assert.equal(waiting.shouldShowArrows, false);
  assert.equal(waiting.state, 'waiting_for_opponent');

  const ready = evaluateArSuggestionGate({
    activeTurn: 'w',
    playerSide: 'w',
    triggerMode: 'opponent_only',
    lastOpponentMoveSan: 'e5',
  });
  assert.equal(ready.shouldShowArrows, true);
  assert.equal(ready.state, 'ready_your_turn');
  assert.match(ready.headline, /e5/);
});

test('evaluateArSuggestionGate always shows arrows when both_turns toggle is active', () => {
  const bothOppTurn = evaluateArSuggestionGate({
    activeTurn: 'b',
    playerSide: 'w',
    triggerMode: 'both_turns',
  });
  assert.equal(bothOppTurn.shouldShowArrows, true);
  assert.equal(bothOppTurn.state, 'ready_both_turns');
});
