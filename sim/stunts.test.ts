import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStuntState, parseStuntBestMetres, serializeStuntBestMetres, stepStunts, STUNT_RULES } from './stunts.ts';

test('stunt tracker awards tiered air-time jump payouts, PB bonuses, and persists valid records', () => {
  const state = createStuntState();
  assert.equal(stepStunts(state, true, true, true, 0, 0.3, 0, 0, 20, 0.2), null);
  assert.equal(stepStunts(state, true, true, false, 4, 0, 0, 0, 20, 0.05), null, 'short bump pays nothing');

  assert.equal(stepStunts(state, true, true, true, 0, 0.4, 0, 0, 30, 0.1), null);
  assert.equal(stepStunts(state, true, true, true, 16, 4.2, 0, 0, 30, 0.7), null);
  assert.equal(stepStunts(state, true, true, true, 36, 2.5, 0, 0, 30, 0.7), null);
  const insane = stepStunts(state, true, true, false, 44, 0, 0, 0, 26, 0.1);
  assert.ok(insane);
  assert.equal(insane.tier, 'insane');
  assert.equal(insane.newBest, true);
  assert.equal(insane.reward, STUNT_RULES.insaneReward + STUNT_RULES.personalBestReward);
  assert.equal(insane.distanceMetres, 44);
  assert.equal(state.totalJumps, 1);
  assert.equal(state.bestDistanceMetres, 44);

  assert.equal(parseStuntBestMetres(serializeStuntBestMetres(state.bestDistanceMetres)), 44);
  assert.equal(parseStuntBestMetres('not-json'), 0);
  assert.equal(parseStuntBestMetres(JSON.stringify({ bestDistanceMetres: 9999 })), 0);

  assert.equal(stepStunts(state, true, true, true, 0, 2.0, 0, 0, 22, 0.9), null);
  assert.equal(stepStunts(state, true, true, false, 20, 0, 0, 0, 18, 0.1), null, 'cooldown prevents immediate re-trigger');

  stepStunts(state, true, true, false, 20, 0, 0, 0, 18, STUNT_RULES.cooldownSeconds + 0.1);
  assert.equal(stepStunts(state, true, true, true, 0, 2.0, 0, 0, 22, 0.8), null);
  const normal = stepStunts(state, true, true, false, 16, 0, 0, 0, 16, 0.1);
  assert.ok(normal);
  assert.equal(normal.tier, 'stunt');
  assert.equal(normal.newBest, false);
  assert.equal(normal.reward, STUNT_RULES.stuntReward);

  stepStunts(state, true, true, false, 20, 0, 0, 0, 18, STUNT_RULES.cooldownSeconds + 0.1);
  assert.equal(stepStunts(state, true, true, true, 0, 3.0, 0, 0, 26, 0.9), null);
  assert.equal(
    stepStunts(state, true, true, false, 28, 0, 0, 0, 18, 0.1, true, false),
    null,
    'splashing down into deep ocean water must not award a stunt jump',
  );

  assert.equal(stepStunts(state, true, true, true, 0, 3.0, 0, 0, 26, 0.9), null);
  assert.equal(
    stepStunts(state, true, true, false, 28, 0, 0, 0, 18, 0.1, false, true),
    null,
    'landing directly into a wall crash must not award a stunt jump',
  );
});
