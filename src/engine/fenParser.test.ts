import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeAndValidateFen,
  setSquarePieceOnFen,
  toggleFenTurn,
  validateBoardScanPayload,
} from './fenParser';

test('normalizeAndValidateFen accepts full and partial FEN strings', () => {
  const full = normalizeAndValidateFen(
    'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'
  );
  assert.equal(full.valid, true);
  assert.equal(full.pieceCount, 32);

  // Partial placement-only FEN gets normalized cleanly
  const partial = normalizeAndValidateFen('6k1/5ppp/8/8/8/8/5PPP/3R2K1', 'w');
  assert.equal(partial.valid, true);
  assert.equal(partial.fen, '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1');
});

test('normalizeAndValidateFen rejects malformed ranks or missing kings', () => {
  const badRankSum = normalizeAndValidateFen('7k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1');
  assert.equal(badRankSum.valid, false);

  const missingKing = normalizeAndValidateFen('8/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1');
  assert.equal(missingKing.valid, false);
  assert.ok(missingKing.error?.includes('King'));
});

test('validateBoardScanPayload enforces MIME allowlist and base64 integrity', () => {
  const badMime = validateBoardScanPayload({
    mimeType: 'image/svg+xml',
    imageBase64: 'PHN2Zz48L3N2Zz4=',
  });
  assert.equal(badMime.valid, false);

  const emptyImg = validateBoardScanPayload({
    mimeType: 'image/png',
    imageBase64: '',
  });
  assert.equal(emptyImg.valid, false);

  const good = validateBoardScanPayload({
    mimeType: 'image/png',
    imageBase64: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    turnHint: 'b',
    orientationHint: 'w',
  });
  assert.equal(good.valid, true);
  assert.equal(good.turnHint, 'b');
  assert.equal(good.orientationHint, 'w');
});

test('setSquarePieceOnFen edits pieces, relocates kings safely, and blocks deleting kings', () => {
  const baseFen = '4k3/8/8/8/8/8/8/4K3 w - - 0 1';

  const placedQueen = setSquarePieceOnFen(baseFen, 'd4', { type: 'q', color: 'w' });
  assert.equal(placedQueen.valid, true);
  assert.ok(placedQueen.fen?.includes('3Q4'));

  const movedKing = setSquarePieceOnFen(placedQueen.fen!, 'g1', { type: 'k', color: 'w' });
  assert.equal(movedKing.valid, true);
  assert.ok(movedKing.fen?.includes('6K1'));

  const eraseKing = setSquarePieceOnFen(movedKing.fen!, 'g1', null);
  assert.equal(eraseKing.valid, false);

  const flippedTurn = toggleFenTurn(movedKing.fen!, 'b');
  assert.equal(flippedTurn.valid, true);
  assert.ok(flippedTurn.fen?.includes(' b '));
});
