import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNearMissState, NEAR_MISS_RULES, stepNearMiss } from './near-miss.ts';

test('near-miss tracker chains high-speed passes, blocks slow or colliding passes, and enforces per-car cooldown', () => {
  const state = createNearMissState();
  const traffic = [
    { x: 2.6, z: 10, yaw: 0, speed: 12 },
    { x: -2.7, z: 40, yaw: 0, speed: 12 },
  ];

  assert.equal(
    stepNearMiss(state, 0, 10, 0, 14, 0, true, true, false, traffic, 0.1),
    null,
    'slow pass below minimum speed must not award near miss',
  );

  const first = stepNearMiss(state, 0, 10, 0, 28, 0, true, true, false, traffic, 0.1);
  assert.ok(first && first.combo === 1 && first.reward === NEAR_MISS_RULES.baseReward);

  assert.equal(
    stepNearMiss(state, 0, 10.5, 0, 28, 0, true, true, false, traffic, 0.1),
    null,
    'same traffic car must stay on cooldown',
  );

  const second = stepNearMiss(state, 0, 40, 0, 32, 0, true, true, false, traffic, 0.5);
  assert.ok(second && second.combo === 2 && second.reward === NEAR_MISS_RULES.baseReward * 2);

  assert.equal(
    stepNearMiss(state, 0, 40, 0, 32, 1.4, true, true, false, traffic, 0.1),
    null,
    'collision resets near-miss combo and activates grace window',
  );
  assert.equal(state.combo, 0);
  assert.ok(state.graceTimer > 0);
});
