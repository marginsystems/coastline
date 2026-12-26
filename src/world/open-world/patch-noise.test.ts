import assert from 'node:assert/strict';
import test from 'node:test';
import { patchNoise } from './patch-noise.ts';

test('patch noise is smooth, repeatable and spreads over its whole range', () => {
  let low = 1, high = 0, jump = 0;
  for (let i = 0; i < 4000; i++) {
    const x = i * 0.37 - 700, z = i * 0.11 - 200, value = patchNoise(x, z);
    assert.equal(value, patchNoise(x, z));
    low = Math.min(low, value);
    high = Math.max(high, value);
    jump = Math.max(jump, Math.abs(patchNoise(x + 0.01, z) - value));
  }
  assert.ok(low < 0.05 && high > 0.95);
  assert.ok(jump < 0.03);
});
