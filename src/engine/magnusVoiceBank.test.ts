import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAGNUS_VOICE_CLIPS,
  getMagnusClipById,
  inferMagnusVoiceCategory,
  pickMagnusVoiceClip,
} from './magnusVoiceBank';

test('MAGNUS_VOICE_CLIPS has a rich library of unique non-repeating clips without "no fireworks"', () => {
  assert.ok(MAGNUS_VOICE_CLIPS.length >= 40, 'Should include at least 40 pre-made Magnus voice clips');
  const ids = new Set(MAGNUS_VOICE_CLIPS.map((c) => c.id));
  assert.equal(ids.size, MAGNUS_VOICE_CLIPS.length, 'Every clip ID must be unique');

  for (const clip of MAGNUS_VOICE_CLIPS) {
    assert.ok(
      !/no fireworks/i.test(clip.text),
      `Clip ${clip.id} should not contain the repetitive "no fireworks" phrase`
    );
    assert.ok(clip.text.length >= 25, `Clip ${clip.id} should be a full spoken sentence`);
  }
});

test('pickMagnusVoiceClip never repeats recently played clips across consecutive calls', () => {
  const recent: string[] = [];
  for (let i = 0; i < 6; i++) {
    const picked = pickMagnusVoiceClip('equal_tension', recent, `move-${i}`);
    assert.equal(recent.includes(picked.id), false, `Clip ${picked.id} repeated too soon`);
    recent.push(picked.id);
  }
  assert.equal(new Set(recent).size, 6);
});

test('getMagnusClipById validates allowlist and rejects path traversal attempts', () => {
  assert.ok(getMagnusClipById('eq_01'));
  assert.equal(getMagnusClipById('../server.ts'), null);
  assert.equal(getMagnusClipById('nonexistent_clip'), null);
});

test('inferMagnusVoiceCategory maps blunders, opponent slips, endgames, and mates accurately', () => {
  assert.equal(
    inferMagnusVoiceCategory({
      evalWhiteCp: 10,
      mate: null,
      playerSide: 'w',
      phase: 'Middlegame',
      inCheck: false,
      mistakeVerdict: 'blunder',
      moverColor: 'w',
    }),
    'player_blunder'
  );

  assert.equal(
    inferMagnusVoiceCategory({
      evalWhiteCp: 10,
      mate: null,
      playerSide: 'w',
      phase: 'Middlegame',
      inCheck: false,
      mistakeVerdict: 'blunder',
      moverColor: 'b',
    }),
    'opponent_blunder'
  );

  assert.equal(
    inferMagnusVoiceCategory({
      evalWhiteCp: 80,
      mate: null,
      playerSide: 'w',
      phase: 'Endgame',
      inCheck: false,
    }),
    'endgame_grind'
  );

  assert.equal(
    inferMagnusVoiceCategory({
      evalWhiteCp: 1000,
      mate: 2,
      playerSide: 'w',
      phase: 'Middlegame',
      inCheck: false,
    }),
    'mate_attack'
  );
});
