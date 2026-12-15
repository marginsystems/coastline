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

test('daytime never starts neon bounce baking and night smoothly drives the uniform', async () => {
  disposeNeonBounce();
  const { blocks, units } = sampleUnit();
  try {
    updateNeonBounce(0, blocks, units);
    assert.equal(isNeonBounceActive(), false);
    assert.equal(neonBounceUniforms.uNeonBounce.value, 0);

    updateNeonBounce(0.65, blocks, units);
    assert.equal(isNeonBounceActive(), true);
    assert.equal(neonBounceUniforms.uNeonBounce.value, smoothstep(...NEON_STREET.fade, 0.65));
    const ready = await pendingNeonBounce();
    assert.ok(ready);
    assert.ok(neonBounceUniforms.uNeonPageGrid.value.z > 0);
  } finally {
    disposeNeonBounce();
  }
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
