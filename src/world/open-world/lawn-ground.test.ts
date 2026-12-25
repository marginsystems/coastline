import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shaderScalars } from '../../../test/shader-scalars.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { LAWN_GROUND, LAWN_SCALAR_GLSL, mowing } from './lawn-ground.ts';

const scalar = shaderScalars(LAWN_SCALAR_GLSL), lush = scalar('lawnLush'), stripe = scalar('lawnStripe');
const lots = buildWorld(MALIBU).houseLots;
const CLOSE = 0.01, FAR = 20;

const grid = (x: number, z: number, metres: number, steps: number): number[] =>
  Array.from({ length: steps * steps }, (_, i) => lush(x + (i % steps) * metres / steps, -z + Math.floor(i / steps) * metres / steps, CLOSE, 0.5));

test('nearly every lawn has greener and drier patches within a few steps', () => {
  const spans = lots.map((lot) => grid(lot.x, lot.z, 12, 12)).map((values) => Math.max(...values) - Math.min(...values));
  const varied = spans.filter((span) => span > 0.6).length / spans.length;
  assert.ok(varied > 0.9, `${(varied * 100).toFixed(0)}% of lawns vary`);
});

test('patches never repeat with the grass picture', () => {
  const here = grid(700, 400, 12, 20), next = grid(700 + LAWN_GROUND.metres, 400, 12, 20);
  const apart = here.reduce((sum, value, i) => sum + Math.abs(value - (next[i] ?? 0)), 0) / here.length;
  assert.ok(apart > 0.15, apart.toFixed(3));
});

test('patches average out, so lawns keep their overall brightness', () => {
  const values = lots.flatMap((lot) => grid(lot.x, lot.z, 12, 6)), mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  assert.ok(Math.abs(mean - 0.5) < 0.05, mean.toFixed(3));
  const weights = [0.2126, 0.7152, 0.0722], tone = weights.reduce((sum, weight, i) => sum + weight * ((LAWN_GROUND.dry[i] ?? 0) + (LAWN_GROUND.green[i] ?? 0)) / 2, 0);
  assert.ok(Math.abs(tone - 1) < 0.02, tone.toFixed(3));
});

test('detail smaller than a pixel fades to an even lawn instead of shimmering', () => {
  assert.equal(lush(3, 4, FAR, 0.5), lush(310, -41, FAR, 0.5));
  assert.equal(Math.abs(stripe(LAWN_GROUND.stripeMetres / 2, FAR)), 0);
  assert.ok(lush(3, 4, FAR, 1) < lush(3, 4, FAR, 0));
});

test('mowing lines alternate, follow the house, and appear on some lawns only', () => {
  const width = LAWN_GROUND.stripeMetres;
  assert.ok(stripe(width * 0.5, CLOSE) > 0.9 && stripe(width * 1.5, CLOSE) < -0.9 && stripe(width * 2.5, CLOSE) > 0.9);
  const share = lots.filter((lot) => mowing(lot)[2] === 1).length / lots.length;
  assert.ok(share > 0.25 && share < 0.65, share.toFixed(2));
  for (const lot of lots) {
    const [cos, sin] = mowing(lot);
    assert.ok(Math.abs(cos - Math.cos(lot.yaw)) < 1e-9 && Math.abs(sin - Math.sin(lot.yaw)) < 1e-9);
  }
});
