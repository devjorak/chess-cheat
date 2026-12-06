import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMetaDatBridgeSample,
  formatGlassesCallout,
  sanToSpokenMove,
} from './glassesAudio';

test('sanToSpokenMove converts knights, captures, castling, promotions, and checkmate', () => {
  assert.equal(sanToSpokenMove('Nf3'), 'Knight to F 3');
  assert.equal(sanToSpokenMove('Qxd5+'), 'Queen takes D 5, check');
  assert.equal(sanToSpokenMove('O-O'), 'Castle kingside');
  assert.equal(sanToSpokenMove('O-O-O#'), 'Castle queenside, checkmate');
  assert.equal(sanToSpokenMove('e8=Q#'), 'Pawn to E 8, promote to Queen, checkmate');
  assert.equal(sanToSpokenMove('Rbd1'), 'Rook from B to D 1');
});

test('formatGlassesCallout adapts across short, tactical, and magnus verbosity modes', () => {
  const shortText = formatGlassesCallout({
    san: 'Nf3',
    from: 'g1',
    to: 'f3',
    scoreCp: 45,
    mate: null,
    enginePersona: 'stockfish',
    verbosity: 'short',
  });
  assert.equal(shortText, 'Knight to F 3.');

  const tacticalText = formatGlassesCallout({
    san: 'Bb5+',
    from: 'f1',
    to: 'b5',
    scoreCp: 120,
    mate: null,
    enginePersona: 'magnus',
    verbosity: 'tactical',
  });
  assert.match(tacticalText, /Magnus suggests Bishop to B 5, check/);
  assert.match(tacticalText, /plus 1\.2/);

  const magnusText = formatGlassesCallout({
    san: 'd4',
    from: 'd2',
    to: 'd4',
    scoreCp: 20,
    mate: null,
    enginePersona: 'magnus',
    verbosity: 'magnus',
    magnusLine: 'Take the center and make him prove it.',
  });
  assert.equal(magnusText, 'Pawn to D 4. Take the center and make him prove it.');
});

test('buildMetaDatBridgeSample formats https->wss endpoints and sanitizes room code', () => {
  const sample = buildMetaDatBridgeSample('https://chesslens.example.com/', 'RAY99A');
  assert.equal(sample.ingestEndpoint, 'https://chesslens.example.com/api/glasses/frame');
  assert.equal(sample.pollEndpoint, 'https://chesslens.example.com/api/glasses/latest/RAY99A');
  assert.equal(sample.wsEndpoint, 'wss://chesslens.example.com/ws/ar');
  assert.match(sample.sampleRequestJson, /"roomCode": "RAY99A"/);
});
