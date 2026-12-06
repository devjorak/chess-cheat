import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { HistoryMove } from '../types/chess';
import { detectOpeningAndPhase } from './openingDetector';

function buildHistoryFromSans(sans: string[]): { fen: string; history: HistoryMove[] } {
  const chess = new Chess();
  const history: HistoryMove[] = [];
  sans.forEach((san, idx) => {
    const move = chess.move(san);
    assert.ok(move, `Expected legal move ${san}`);
    history.push({
      ply: idx + 1,
      moveNumber: Math.ceil((idx + 1) / 2),
      color: move.color,
      san: move.san,
      uci: `${move.from}${move.to}`,
      fenAfter: chess.fen(),
      from: move.from,
      to: move.to,
    });
  });
  return { fen: chess.fen(), history };
}

test('detects Italian Game and Fried Liver from move history', () => {
  const italian = buildHistoryFromSans(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']);
  const info1 = detectOpeningAndPhase(italian.fen, italian.history, italian.history.length);
  assert.equal(info1.name, 'Italian Game');
  assert.equal(info1.eco, 'C50');
  assert.equal(info1.phase, 'Opening');

  const friedLiver = buildHistoryFromSans(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5']);
  const info2 = detectOpeningAndPhase(
    friedLiver.fen,
    friedLiver.history,
    friedLiver.history.length
  );
  assert.equal(info2.name, 'Fried Liver / Two Knights Attack');
  assert.equal(info2.eco, 'C57');
});

test('detects Sicilian Najdorf and London System from move history', () => {
  const najdorf = buildHistoryFromSans([
    'e4',
    'c5',
    'Nf3',
    'd6',
    'd4',
    'cxd4',
    'Nxd4',
    'Nf6',
    'Nc3',
    'a6',
  ]);
  const infoNajdorf = detectOpeningAndPhase(najdorf.fen, najdorf.history, najdorf.history.length);
  assert.equal(infoNajdorf.name, 'Sicilian Defense (Najdorf)');
  assert.equal(infoNajdorf.eco, 'B90');

  const london = buildHistoryFromSans(['d4', 'd5', 'Bf4']);
  const infoLondon = detectOpeningAndPhase(london.fen, london.history, london.history.length);
  assert.equal(infoLondon.name, 'London System');
});

test('detects opening structure and rook endgame from screenshot FEN alone (no history)', () => {
  const italianFen = 'r1bqkb1r/ppp2ppp/2n2n2/3pp1N1/2B1P3/8/PPPP1PPP/RNBQK2R w KQkq - 0 1';
  const infoItalian = detectOpeningAndPhase(italianFen, [], 0);
  assert.match(infoItalian.name, /Fried Liver|Two Knights/i);

  const rookEndgameFen = '8/5pk1/6p1/8/3R4/6P1/5PK1/3r4 w - - 0 42';
  const infoEndgame = detectOpeningAndPhase(rookEndgameFen, [], 0);
  assert.equal(infoEndgame.name, 'Rook Endgame');
  assert.equal(infoEndgame.phase, 'Endgame');
});
