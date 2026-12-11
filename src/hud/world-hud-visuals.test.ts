import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrestVisual, clampMinimapObjective, starVisual } from './world-hud-visuals.ts';

test('clampMinimapObjective keeps in-range targets exact and pins distant objectives to the radar rim along bearing', () => {
  const inside = clampMinimapObjective(10, 20, 80, 90, 240);
  assert.equal(inside.clamped, false);
  assert.equal(inside.x, 80);
  assert.equal(inside.z, 90);

  const far = clampMinimapObjective(0, 0, 300, 400, 240);
  assert.equal(far.clamped, true);
  assert.ok(Math.abs(Math.hypot(far.x, far.z) - 240) < 1e-6);
  assert.ok(Math.abs(far.x - 144) < 1e-6);
  assert.ok(Math.abs(far.z - 192) < 1e-6);

  const nonFinite = clampMinimapObjective(5, 6, Number.NaN, 10, 240);
  assert.equal(nonFinite.clamped, false);
  assert.equal(nonFinite.x, 5);
  assert.equal(nonFinite.z, 6);

  assert.equal(starVisual(0).opacity, '0.180');
  assert.equal(starVisual(1).opacity, '1.000');
  assert.equal(arrestVisual(0).opacity, '0.000');
});
