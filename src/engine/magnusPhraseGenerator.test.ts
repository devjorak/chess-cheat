import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAGNUS_TOTAL_COMBINATION_SPACE,
  generateMagnusMovePhrase,
} from './magnusPhraseGenerator';

test('MAGNUS_TOTAL_COMBINATION_SPACE exceeds one million unique move-aware lines', () => {
  assert.ok(MAGNUS_TOTAL_COMBINATION_SPACE > 1_000_000);
});

test('generateMagnusMovePhrase mentions the spoken best move and avoids repeating recent hashes', () => {
  const seenHashes: string[] = [];
  const seenTexts = new Set<string>();

  const sampleMoves = [
    { san: 'Nf3', from: 'g1', to: 'f3', expected: /Knight to F 3/i },
    { san: 'e4', from: 'e2', to: 'e4', expected: /Pawn to E 4/i },
    { san: 'Bb5+', from: 'f1', to: 'b5', expected: /Bishop to B 5, check/i },
    { san: 'O-O', from: 'e1', to: 'g1', expected: /Castle kingside/i },
    { san: 'Qxd5', from: 'd1', to: 'd5', expected: /Queen takes D 5/i },
    { san: 'Re1', from: 'f1', to: 'e1', expected: /Rook to E 1/i },
  ];

  for (let i = 0; i < sampleMoves.length; i++) {
    const m = sampleMoves[i];
    const generated = generateMagnusMovePhrase({
      category: i % 2 === 0 ? 'equal_tension' : 'opponent_mistake',
      bestMoveSan: m.san,
      bestMoveFrom: m.from,
      bestMoveTo: m.to,
      playerSide: 'w',
      openingName: 'Ruy Lopez',
      scoreCp: 35,
      mate: null,
      ply: i + 1,
      recentHashes: seenHashes,
    });

    assert.match(generated.text, m.expected);
    assert.ok(!/no fireworks/i.test(generated.text));
    assert.ok(!seenTexts.has(generated.text), 'Every move should yield a distinct spoken Magnus line');
    seenHashes.push(generated.hash);
    seenTexts.add(generated.text);
  }
});

test('generateMagnusMovePhrase produces distinct variants even on repeated calls for the same move', () => {
  const recent: string[] = [];
  const texts = new Set<string>();
  for (let i = 0; i < 8; i++) {
    const res = generateMagnusMovePhrase({
      category: 'winning_edge',
      bestMoveSan: 'Nf3',
      bestMoveFrom: 'g1',
      bestMoveTo: 'f3',
      playerSide: 'w',
      scoreCp: 220,
      mate: null,
      ply: 10,
      recentHashes: recent,
    });
    recent.push(res.hash);
    texts.add(res.text);
  }
  assert.equal(texts.size, 8);
});
