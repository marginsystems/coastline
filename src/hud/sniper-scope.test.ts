import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SNIPER_SCOPE,
  createScopeState,
  formatScopeRange,
  formatScopeZoom,
  stepScopeState,
} from './sniper-scope.ts';

test('stepScopeState drains and recovers hold-breath stamina with exhaustion hysteresis', () => {
  let state = createScopeState();
  assert.equal(state.breath, 1);
  assert.equal(state.steady, false);

  state = stepScopeState(state, { active: true, holdingBreath: true, crouched: false, speed: 0, dt: 0.2 });
  assert.equal(state.steady, true);
  assert.ok(state.breath < 1 && state.breath > 0.9);
  assert.equal(state.bracketPx, SNIPER_SCOPE.bracketSteadyPx);

  for (let i = 0; i < 19; i++) {
    state = stepScopeState(state, { active: true, holdingBreath: true, crouched: false, speed: 0, dt: 0.2 });
  }
  assert.equal(state.breath, 0);
  assert.equal(state.exhausted, true);
  assert.equal(state.steady, false);

  state = stepScopeState(state, { active: true, holdingBreath: true, crouched: false, speed: 0, dt: 0.2 });
  assert.equal(state.exhausted, true, 'stays exhausted while Shift remains held');
  assert.equal(state.steady, false);

  for (let i = 0; i < 4; i++) {
    state = stepScopeState(state, { active: true, holdingBreath: false, crouched: false, speed: 0, dt: 0.2 });
  }
  assert.equal(state.exhausted, false, 'clears exhaustion once released above recovery threshold');
});

test('stepScopeState reduces sway when crouched or steady and resets cleanly when unscoped', () => {
  const standing = stepScopeState(createScopeState(), { active: true, holdingBreath: false, crouched: false, speed: 4, dt: 0.15 });
  const crouched = stepScopeState(createScopeState(), { active: true, holdingBreath: false, crouched: true, speed: 0, dt: 0.15 });
  const steady = stepScopeState(createScopeState(), { active: true, holdingBreath: true, crouched: false, speed: 0, dt: 0.15 });
  assert.ok(Math.hypot(steady.swayX, steady.swayY) < Math.hypot(crouched.swayX, crouched.swayY));
  assert.ok(Math.hypot(crouched.swayX, crouched.swayY) < Math.hypot(standing.swayX, standing.swayY));
  assert.ok(steady.bracketPx < crouched.bracketPx && crouched.bracketPx < standing.bracketPx);

  const closed = stepScopeState(standing, { active: false, holdingBreath: false, crouched: false, speed: 0, dt: 0.1 });
  assert.equal(closed.swayX, 0);
  assert.equal(closed.swayY, 0);
  assert.equal(closed.steady, false);
});

test('formatScopeRange and formatScopeZoom clamp sky hits and extreme FOVs cleanly', () => {
  assert.equal(formatScopeRange(null), '--- M');
  assert.equal(formatScopeRange(0), '--- M');
  assert.equal(formatScopeRange(SNIPER_SCOPE.maxRangeMetres), '--- M');
  assert.equal(formatScopeRange(94.4), '94 M');
  assert.equal(formatScopeZoom(64 / 3.8), '3.8×');
  assert.equal(formatScopeZoom(64), '1.0×');
  assert.equal(formatScopeZoom(2), '8.0×');
});
