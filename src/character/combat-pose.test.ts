import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlayerState } from '../../sim/player.ts';
import { selectDeathClip, selectHitFlinchClip, selectLandingSpec } from './combat-pose.ts';

const ALL = new Set([
  'death_front', 'death_back', 'death_right', 'death_headshot', 'death_headshot_back',
  'death_crouch_head', 'death_flying_back', 'death_run_fall', 'Death01',
  'hit_front', 'hit_back', 'hit_left', 'hit_right', 'rifle_hit_front', 'rifle_hit_left', 'rifle_hit_crouch',
  'land_roll', 'land_hard', 'land_run', 'land_soft', 'rifle_jump_land', 'jump_land',
]);
const hasAll = (n: string) => ALL.has(n);
const hasNone = () => false;

test('selectDeathClip chooses directional, headshot, heavy blast, and running deaths with MIT fallback', () => {
  const p = createPlayerState(0, 0, 0);
  p.lastHit = { dir: 'front', headshot: true, seq: 1, running: false, crouched: true, heavy: true };
  assert.equal(selectDeathClip(p, hasAll), 'death_crouch_head');

  p.lastHit = { dir: 'back', headshot: true, seq: 2, running: false, crouched: false, heavy: true };
  assert.equal(selectDeathClip(p, hasAll), 'death_headshot_back');

  p.lastHit = { dir: 'front', headshot: false, seq: 3, running: false, crouched: false, heavy: true };
  assert.equal(selectDeathClip(p, hasAll), 'death_flying_back');

  p.lastHit = { dir: 'front', headshot: false, seq: 4, running: true, crouched: false, heavy: false };
  assert.equal(selectDeathClip(p, hasAll), 'death_run_fall');

  p.lastHit = { dir: 'back', headshot: false, seq: 5, running: false, crouched: false, heavy: false };
  assert.equal(selectDeathClip(p, hasAll), 'death_back');

  assert.equal(selectDeathClip(p, hasNone), 'Death01');
});

test('selectHitFlinchClip routes directional unarmed and armed flinches with shoulder fallback', () => {
  assert.equal(selectHitFlinchClip('back', false, false, hasAll), 'hit_back_torso');
  assert.equal(selectHitFlinchClip('left', false, false, hasAll), 'hit_left_torso');
  assert.equal(selectHitFlinchClip('left', true, false, hasAll), 'rifle_hit_left_torso');
  assert.equal(selectHitFlinchClip('front', true, true, hasAll), 'rifle_hit_crouch_torso');
  assert.equal(selectHitFlinchClip('right', false, false, hasNone), 'hit_shoulder_r_torso');
});

test('selectLandingSpec scales from soft and running landings up to hard brace and drop roll', () => {
  const roll = selectLandingSpec(11, 4.5, false, hasAll);
  assert.equal(roll.clip, 'land_roll');
  assert.equal(roll.fullBody, true);

  const hard = selectLandingSpec(10.5, 0.3, false, hasAll);
  assert.equal(hard.clip, 'land_hard');
  assert.equal(hard.fullBody, true);

  const run = selectLandingSpec(6.0, 4.0, false, hasAll);
  assert.equal(run.clip, 'land_run');
  assert.equal(run.fullBody, false);

  const soft = selectLandingSpec(5.0, 0.2, false, hasAll);
  assert.equal(soft.clip, 'land_soft');

  const fallback = selectLandingSpec(11, 4.5, false, hasNone);
  assert.equal(fallback.clip, 'jump_land');
});
