import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDetuneCents,
  parseSanToMagnusTokens,
  pickBundledClipForCategory,
  planMagnusSpeechSequence,
} from './magnusVoiceEngine';
import { BUNDLED_CLIP_SET, BUNDLED_TOKEN_SET } from '../engine/magnusVoiceManifest';
import { MagnusVoiceCategory } from '../engine/magnusVoiceBank';

test('parseSanToMagnusTokens translates piece moves, captures, checks, promotions, and castling', () => {
  const knightMove = parseSanToMagnusTokens('Nf3', { includeOpener: false });
  assert.deepEqual(knightMove, ['knight', 'to', 'file_f', 'rank_3']);

  const captureCheck = parseSanToMagnusTokens('Bxc6+', { includeOpener: false });
  assert.deepEqual(captureCheck, ['bishop', 'takes', 'file_c', 'rank_6', 'check']);

  const pawnMove = parseSanToMagnusTokens('e4', { includeOpener: false });
  assert.deepEqual(pawnMove, ['pawn', 'to', 'file_e', 'rank_4']);

  const castlesShort = parseSanToMagnusTokens('O-O', { includeOpener: false });
  assert.deepEqual(castlesShort, ['castles_k']);

  const castlesLongCheck = parseSanToMagnusTokens('O-O-O+', { includeOpener: false });
  assert.deepEqual(castlesLongCheck, ['castles_q', 'check']);

  const promoMate = parseSanToMagnusTokens('e8=Q#', { includeOpener: false });
  assert.deepEqual(promoMate, ['pawn', 'to', 'file_e', 'rank_8', 'promotes', 'queen', 'checkmate']);
});

test('parseSanToMagnusTokens includes deterministic varied opener when includeOpener is true', () => {
  const tokens = parseSanToMagnusTokens('Nf3', { includeOpener: true, seed: 'ply-1' });
  assert.equal(tokens.length, 5);
  assert.ok(['play', 'go_with', 'best_move', 'try', 'lock_in'].includes(tokens[0]));
  assert.equal(tokens[1], 'knight');
});

test('pickBundledClipForCategory guarantees a real bundled Magnus clip for all 12 categories', () => {
  const allCategories: MagnusVoiceCategory[] = [
    'equal_tension',
    'opening_setup',
    'player_blunder',
    'player_mistake',
    'opponent_blunder',
    'opponent_mistake',
    'check_alert',
    'winning_edge',
    'defending_worse',
    'endgame_grind',
    'mate_attack',
    'mate_danger',
  ];

  for (const cat of allCategories) {
    const clip = pickBundledClipForCategory(cat, { seed: `seed-${cat}` });
    assert.ok(clip, `Expected a bundled real Magnus clip for category ${cat}`);
    assert.ok(BUNDLED_CLIP_SET.has(clip!.id), `Clip ${clip!.id} must be in BUNDLED_CLIP_SET`);
  }
});

test('pickBundledClipForCategory avoids repeating recently played clips when alternatives exist', () => {
  const first = pickBundledClipForCategory('equal_tension', { recentClipIds: [], seed: 's1' });
  assert.ok(first);
  const second = pickBundledClipForCategory('equal_tension', {
    recentClipIds: [first!.id],
    seed: 's1',
  });
  assert.ok(second);
  assert.notEqual(second!.id, first!.id);
});

test('planMagnusSpeechSequence builds relative GitHub Pages compatible MP3 URLs', () => {
  const plan = planMagnusSpeechSequence({
    san: 'Qd5+',
    category: 'winning_edge',
    baseUrl: '/chesslens/',
    seed: 'test',
  });

  assert.ok(plan.moveTokenIds.includes('queen'));
  assert.ok(plan.moveTokenIds.includes('file_d'));
  assert.ok(plan.moveTokenIds.includes('rank_5'));
  assert.ok(plan.moveTokenIds.includes('check'));
  assert.ok(plan.clipId && BUNDLED_CLIP_SET.has(plan.clipId));
  assert.ok(plan.segments.every((s) => s.url.startsWith('/chesslens/magnus-voice/')));
  assert.ok(BUNDLED_TOKEN_SET.size >= 35);
});

test('computeDetuneCents returns 0 at default Fenrir pitch and clamps extremes safely', () => {
  assert.equal(computeDetuneCents(0.84), 0);
  assert.ok(computeDetuneCents(0.70) < 0);
  assert.ok(computeDetuneCents(1.10) > 0);
  assert.ok(computeDetuneCents(0.5) >= -400);
  assert.ok(computeDetuneCents(2.0) <= 350);
});
