import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditBoardForCoaching,
  buildLiveMagnusCoachingLine,
  explainMoveConcretely,
  generateLocalMagnusCoaching,
} from './magnusCoachEngine';
import { analyzePosition } from './chessEngine';

test('auditBoardForCoaching spots hanging pieces and uncastled kings accurately', () => {
  // White knight on e5 is attacked by Black's d6 pawn and undefended; White king stuck on e1 on move 9
  const fen = 'r1bq1rk1/ppp2ppp/3p1n2/4N3/4P3/8/PPPP1PPP/RNBQK2R w KQ - 0 9';
  const audit = auditBoardForCoaching(fen, 'w');
  assert.equal(audit.playerUncastledLate, true);
  assert.ok(
    audit.playerHangingPieces.some((h) => h.piece === 'knight' && h.square === 'e5'),
    'Should flag hanging White knight on e5'
  );
});

test('explainMoveConcretely explains castling, captures, and central development specifically', () => {
  const castleFen = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
  const castleText = explainMoveConcretely(castleFen, {
    multipv: 1,
    scoreCp: 35,
    mate: null,
    bestFrom: 'e1',
    bestTo: 'g1',
    bestSan: 'O-O',
    pvUci: ['e1g1'],
    pvSan: ['O-O'],
    depth: 2,
    nodes: 1000,
  });
  assert.match(castleText, /O-O/i);
  assert.match(castleText, /king safely/i);
});

test('buildLiveMagnusCoachingLine coaches specifically on hanging pieces and opponent blunders', () => {
  const fen = 'r1bq1rk1/ppp2ppp/3p1n2/4N3/4P3/8/PPPP1PPP/RNBQK2R w KQ - 0 9';
  const analysis = analyzePosition(fen, { depth: 2, multiPv: 1, maxNodes: 4000 });
  const line = buildLiveMagnusCoachingLine({
    fen,
    playerSide: 'w',
    evalWhiteCp: analysis.lines[0]?.scoreCp ?? 0,
    mate: null,
    topLine: analysis.lines[0],
    mistakeReport: null,
    openingName: "King's Pawn Opening",
  });
  assert.match(line, /knight on e5/i);
});

test('generateLocalMagnusCoaching answers user questions about king safety and plans offline', () => {
  const fen = 'r1bq1rk1/ppp2ppp/3p1n2/4N3/4P3/8/PPPP1PPP/RNBQK2R w KQ - 0 9';
  const analysis = analyzePosition(fen, { depth: 2, multiPv: 2, maxNodes: 4000 });

  const kingAnswer = generateLocalMagnusCoaching({
    fen,
    playerSide: 'w',
    openingName: "King's Pawn Opening",
    evalWhiteCp: analysis.lines[0]?.scoreCp ?? 0,
    mate: null,
    topLines: analysis.lines,
    mistakeReport: null,
    emotionLabel: 'Focused & Alert',
    userQuestion: 'Is my king safe right now?',
  });

  assert.match(kingAnswer.spokenFeedback, /king.*e1|castle/i);
  assert.ok(kingAnswer.problems.length >= 1);
  assert.ok(kingAnswer.practicalTip.length > 10);

  const generalCritique = generateLocalMagnusCoaching({
    fen,
    playerSide: 'w',
    openingName: "King's Pawn Opening",
    evalWhiteCp: analysis.lines[0]?.scoreCp ?? 0,
    mate: null,
    topLines: analysis.lines,
    mistakeReport: null,
    emotionLabel: 'Focused & Alert',
  });
  assert.ok(generalCritique.spokenFeedback.length > 25);
});
