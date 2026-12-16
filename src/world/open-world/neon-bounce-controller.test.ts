import assert from 'node:assert/strict';
import { test } from 'node:test';
import { smoothstep } from '../../../sim/math.ts';
import type { ShopUnit } from '../../../sim/world/shopfronts.ts';
import type { Block } from '../../../sim/world/world.ts';
import { shouldPreloadNeon } from '../../render/atmosphere-control.ts';
import { neonBounceUniforms } from '../../render/neon-bounce.ts';
import {
  disposeNeonBounce,
  isNeonBounceActive,
  NEON_BOUNCE_ARRIVAL,
  neonBounceArrival,
  pendingNeonBounce,
  preloadNeonBounce,
  updateNeonBounce,
} from './neon-bounce-controller.ts';
import { NEON_STREET } from './neon-street.ts';

function sampleUnit(): { readonly blocks: readonly Block[]; readonly units: readonly ShopUnit[] } {
  const block: Block = { minX: -10, maxX: 0, minZ: -10, maxZ: 10, height: 10, kind: 'shop', tone: 0.5 };
  const unit: ShopUnit = {
    id: 0,
    face: { block, quarter: 0, yaw: Math.PI / 2, x: 0, z: 0, depth: 10, span: 20, floorHeight: 4, road: 'avenue-0', along: 0 },
    type: 'cafe',
    name: 'Test Cafe',
    signIndex: 0,
    u: 0,
    width: 8,
    bays: [],
    sill: 0.46,
    head: 3.2,
    sliding: false,
    entryDepth: 0,
    blade: 0,
    variant: 0,
  };
  return { blocks: [block], units: [unit] };
}

test('daytime never starts neon bounce baking', () => {
  disposeNeonBounce();
  const { blocks, units } = sampleUnit();
  try {
    updateNeonBounce(0, 0, blocks, units);
    assert.equal(isNeonBounceActive(), false);
    assert.equal(neonBounceUniforms.uNeonBounce.value, 0);
  } finally {
    disposeNeonBounce();
  }
});

test('bounce light stays dark while baking, then fades in instead of appearing in one frame', async () => {
  disposeNeonBounce();
  const { blocks, units } = sampleUnit();
  const glow = smoothstep(...NEON_STREET.fade, 0.65);
  try {
    updateNeonBounce(0.65, 1, blocks, units);
    assert.equal(isNeonBounceActive(), true);
    assert.equal(neonBounceUniforms.uNeonBounce.value, 0);
    const ready = await pendingNeonBounce();
    assert.ok(ready);
    assert.ok(neonBounceUniforms.uNeonPageGrid.value.z > 0);
    assert.equal(neonBounceUniforms.uNeonBounce.value, 0);

    updateNeonBounce(0.65, 4, blocks, units);
    assert.equal(neonBounceUniforms.uNeonBounce.value, 0);
    const steps = 6;
    let previous = 0;
    for (let i = 1; i <= steps; i++) {
      updateNeonBounce(0.65, 4 + (NEON_BOUNCE_ARRIVAL.seconds * i) / steps, blocks, units);
      const value = neonBounceUniforms.uNeonBounce.value;
      assert.ok(value > previous, `step ${i} should brighten: ${value} <= ${previous}`);
      assert.ok(value - previous < glow * 0.4, `step ${i} jumped by ${value - previous}`);
      previous = value;
    }
    assert.ok(Math.abs(previous - glow) < 1e-9);
  } finally {
    disposeNeonBounce();
  }
});

test('a bake that finishes during the day still eases in once the neon starts to glow', async () => {
  disposeNeonBounce();
  const { blocks, units } = sampleUnit();
  try {
    assert.ok(await preloadNeonBounce(blocks, units));
    for (let t = 0; t <= 5; t++) updateNeonBounce(0, t, blocks, units);
    assert.equal(neonBounceUniforms.uNeonBounce.value, 0);
    updateNeonBounce(1, 10, blocks, units);
    assert.equal(neonBounceUniforms.uNeonBounce.value, 0);
    updateNeonBounce(1, 10 + NEON_BOUNCE_ARRIVAL.seconds / 2, blocks, units);
    const halfway = neonBounceUniforms.uNeonBounce.value;
    assert.ok(halfway > 0.2 && halfway < 0.8, `expected a partial ramp, got ${halfway}`);
    updateNeonBounce(1, 10 + NEON_BOUNCE_ARRIVAL.seconds, blocks, units);
    assert.equal(neonBounceUniforms.uNeonBounce.value, 1);
  } finally {
    disposeNeonBounce();
  }
});

test('arrival curve eases from zero to one over the arrival time', () => {
  assert.equal(neonBounceArrival(-1), 0);
  assert.equal(neonBounceArrival(0), 0);
  assert.ok(neonBounceArrival(NEON_BOUNCE_ARRIVAL.seconds / 2) > 0.4);
  assert.equal(neonBounceArrival(NEON_BOUNCE_ARRIVAL.seconds), 1);
});

test('disposing cancels an in-flight sliced bake and restores placeholder uniforms', async () => {
  disposeNeonBounce();
  const { blocks, units } = sampleUnit();
  const task = preloadNeonBounce(blocks, units);
  disposeNeonBounce();
  const result = await task;
  assert.equal(result, null);
  assert.equal(isNeonBounceActive(), false);
  assert.equal(neonBounceUniforms.uNeonBounce.value, 0);
  assert.equal(neonBounceUniforms.uNeonPageGrid.value.z, 0);
});

test('shouldPreloadNeon respects explicit URL lighting overrides', () => {
  assert.equal(shouldPreloadNeon(new URLSearchParams('lighting=day')), false);
  assert.equal(shouldPreloadNeon(new URLSearchParams('lighting=sunset')), false);
  assert.equal(shouldPreloadNeon(new URLSearchParams('lighting=night')), true);
  assert.equal(shouldPreloadNeon(new URLSearchParams('lighting=neon')), true);
});
