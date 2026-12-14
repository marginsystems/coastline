import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CROWD_SAMPLES } from './crowd-samples.ts';
import { crowdSampler } from './town-gait.ts';

test('the far crowd preserves captured left and right limb channels', () => {
  const sample = crowdSampler();
  for (const seated of [false, true]) {
    const row = (seated ? CROWD_SAMPLES.sitting_idle02_loop : CROWD_SAMPLES.walk_F)[0];
    const p = sample(0, 0, 1, seated, 0);
    const limbs = [p.rise, p.thighL, p.shinL, p.thighR, p.shinR, p.armL, p.elbowL, p.armR, p.elbowR];
    for (const [i, value] of limbs.entries()) assert.ok(Math.abs(value - (row[i] ?? Infinity)) < 1e-6);
  }
});
