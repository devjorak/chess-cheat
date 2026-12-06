import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzePosition,
  evalToWhitePercentage,
  executeUciCommand,
  formatEvalScore,
  parseExternalUciInfoLine,
  parseUserMove,
} from './chessEngine';
import { UciConfig } from '../types/chess';

const DEFAULT_CONFIG: UciConfig = {
  source: 'builtin',
  depth: 2,
  multiPv: 3,
  skillLevel: 20,
  threads: 2,
  hashMb: 64,
  wsUrl: 'ws://localhost:8080',
  workerUrl: '',
};

test('engine finds immediate back-rank mate in 1', () => {
  const fen = '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1';
  const result = analyzePosition(fen, { depth: 2, multiPv: 3 });

  assert.equal(result.status, 'ready');
  assert.ok(result.lines.length >= 1);
  assert.equal(result.lines[0].bestSan, 'Rd8#');
  assert.equal(result.lines[0].mate, 1);
  assert.equal(formatEvalScore(result.lines[0].scoreCp, result.lines[0].mate), '+M1');
  assert.ok(evalToWhitePercentage(result.lines[0].scoreCp, result.lines[0].mate) > 90);
});

test('engine returns multiple distinct legal Multi-PV lines from starting position', () => {
  const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const result = analyzePosition(fen, { depth: 2, multiPv: 3 });

  assert.equal(result.lines.length, 3);
  const uniqueFirstMoves = new Set(result.lines.map((l) => l.pvUci[0]));
  assert.equal(uniqueFirstMoves.size, 3);
});

test('parseUserMove accepts SAN and UCI and rejects illegal moves', () => {
  const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  const sanRes = parseUserMove(startFen, 'Nf3');
  assert.equal(sanRes.valid, true);
  assert.equal(sanRes.uci, 'g1f3');
  assert.equal(sanRes.san, 'Nf3');

  const uciRes = parseUserMove(startFen, 'e2e4');
  assert.equal(uciRes.valid, true);
  assert.equal(uciRes.san, 'e4');
  assert.equal(uciRes.from, 'e2');
  assert.equal(uciRes.to, 'e4');

  const invalidRes = parseUserMove(startFen, 'Zz9');
  assert.equal(invalidRes.valid, false);
  assert.ok(invalidRes.error && invalidRes.error.includes('not a legal move'));
});

test('executeUciCommand handles uci, isready, position, setoption, and go depth', () => {
  const uciRes = executeUciCommand('uci', {
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    config: DEFAULT_CONFIG,
  });
  assert.ok(uciRes.responses.includes('uciok'));

  const readyRes = executeUciCommand('isready', {
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    config: DEFAULT_CONFIG,
  });
  assert.deepEqual(readyRes.responses, ['readyok']);

  const posRes = executeUciCommand('position startpos moves e2e4 e7e5', {
    fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    config: DEFAULT_CONFIG,
  });
  assert.ok(posRes.updatedFen && posRes.updatedFen.includes('4p3/4P3'));

  const goRes = executeUciCommand('go depth 2', {
    fen: posRes.updatedFen!,
    config: DEFAULT_CONFIG,
  });
  assert.ok(goRes.responses.some((line) => line.startsWith('info depth 2 multipv 1')));
  assert.ok(goRes.responses.some((line) => line.startsWith('bestmove ')));
});

test('parseExternalUciInfoLine parses Stockfish info string cleanly', () => {
  const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const raw = 'info depth 18 multipv 1 score cp 34 nodes 412000 pv e2e4 e7e5 g1f3';
  const parsed = parseExternalUciInfoLine(raw, startFen);

  assert.ok(parsed);
  assert.equal(parsed?.depth, 18);
  assert.equal(parsed?.scoreCp, 34);
  assert.equal(parsed?.bestSan, 'e4');
  assert.deepEqual(parsed?.pvSan, ['e4', 'e5', 'Nf3']);
});
