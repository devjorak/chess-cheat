import test from 'node:test';
import assert from 'node:assert/strict';
import { detectTacticalPatterns } from './tactics';
import { analyzePosition } from './chessEngine';

test('detects forced mate in 1 when engine lines report mate', () => {
  const fen = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';
  const analysis = analyzePosition(fen, { depth: 2, multiPv: 1 });
  const patterns = detectTacticalPatterns(fen, analysis.lines);

  assert.ok(patterns.some((p) => p.type === 'mate' && p.title.includes('Mate in 1')));
});

test('detects knight fork opportunity attacking King and Queen', () => {
  const fen = '4k3/5ppp/q7/3N4/8/8/5PPP/4R1K1 w - - 0 1';
  const patterns = detectTacticalPatterns(fen);

  const fork = patterns.find((p) => p.type === 'fork');
  assert.ok(fork, 'Expected a fork pattern to be detected');
  assert.ok(fork?.summary.includes('c7'));
});

test('detects absolute pin along diagonal against the King', () => {
  const fen = '4k3/5ppp/2n5/8/B7/8/5PPP/4R1K1 w - - 0 1';
  const patterns = detectTacticalPatterns(fen);

  const pin = patterns.find((p) => p.type === 'pin');
  assert.ok(pin, 'Expected an absolute pin pattern to be detected');
  assert.ok(pin?.title.includes('Absolute Pin'));
  assert.ok(pin?.squares.includes('c6'));
});

test('detects undefended hanging piece under attack', () => {
  const fen = '4k3/8/8/3q4/8/8/3R4/4K3 w - - 0 1';
  const patterns = detectTacticalPatterns(fen);

  const hanging = patterns.find((p) => p.type === 'hanging');
  assert.ok(hanging, 'Expected a hanging piece pattern to be detected');
  assert.ok(hanging?.squares.includes('d5'));
});
