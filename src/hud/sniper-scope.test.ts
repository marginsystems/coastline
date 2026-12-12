import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  SNIPER_SCOPE,
  createScopeState,
  formatScopeRange,
  formatScopeZoom,
  resolveScopeRange,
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

test('resolveScopeRange occludes TARGET lock behind player-built walls', () => {
  const target = { alive: true, x: 0, y: 0, z: 60 };
  const clear = resolveScopeRange({
    ox: 0, oy: 1.5, oz: 0,
    dx: 0, dy: 0, dz: 1,
    worldDist: 200,
    builds: [],
    targets: [target],
  });
  assert.equal(clear.onTarget, true);
  assert.ok(clear.metres !== null && Math.abs(clear.metres - 60) < 1);

  const blocked = resolveScopeRange({
    ox: 0, oy: 1.5, oz: 0,
    dx: 0, dy: 0, dz: 1,
    worldDist: 200,
    builds: [{ id: 1, kind: 'wall', x: 0, y: 0, z: 25, yaw: 0, hp: 150, maxHp: 150, ownerId: 1 }],
    targets: [target],
  });
  assert.equal(blocked.onTarget, false, 'player wall blocks TARGET lock on bot behind it');
  assert.ok(blocked.metres !== null && blocked.metres > 24 && blocked.metres < 28);

  const carBlocked = resolveScopeRange({
    ox: 0, oy: 1.0, oz: 0,
    dx: 0, dy: 0, dz: 1,
    worldDist: 200,
    builds: [],
    vehicles: [{ x: 0, y: 0, z: 32, yaw: 0, halfWidth: 1.0, halfHeight: 0.8, halfLength: 2.3 }],
    targets: [target],
  });
  assert.equal(carBlocked.onTarget, false, 'vehicle OBB blocks TARGET lock on bot behind it');
  assert.ok(carBlocked.metres !== null && carBlocked.metres > 29 && carBlocked.metres < 31);
});
