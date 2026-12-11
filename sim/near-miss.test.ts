import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createNearMissState, NEAR_MISS_RULES, stepNearMiss } from './near-miss.ts';

test('near-miss tracker requires pass transition and relative speed, skips wrecks, chains combos, and resets on impact', () => {
  const state = createNearMissState();
  const traffic = [
    { x: 2.6, z: 12, yaw: 0, speed: 12, wrecked: false },
    { x: -2.7, z: 42, yaw: 0, speed: 12, wrecked: false },
    { x: 2.5, z: 72, yaw: 0, speed: 0, wrecked: true },
    { x: 2.6, z: 102, yaw: 0, speed: 24, wrecked: false },
  ];

  assert.equal(
    stepNearMiss(state, 0, 10, 0, 14, 0, true, true, false, traffic, 0.1),
    null,
    'approaching slowly below minimum speed must not award near miss',
  );
  assert.equal(
    stepNearMiss(state, 0, 13, 0, 14, 0, true, true, false, traffic, 0.1),
    null,
    'passing below minimum speed must not award near miss',
  );

  const fresh = createNearMissState();
  assert.equal(stepNearMiss(fresh, 0, 9, 0, 28, 0, true, true, false, traffic, 0.1), null);
  const first = stepNearMiss(fresh, 0, 13, 0, 28, 0, true, true, false, traffic, 0.1);
  assert.ok(first && first.combo === 1 && first.reward === NEAR_MISS_RULES.baseReward);

  assert.equal(
    stepNearMiss(fresh, 0, 14, 0, 28, 0, true, true, false, traffic, 0.1),
    null,
    'staying near an already-passed car must not re-award',
  );

  assert.equal(stepNearMiss(fresh, 0, 39, 0, 32, 0, true, true, false, traffic, 0.2), null);
  const second = stepNearMiss(fresh, 0, 43, 0, 32, 0, true, true, false, traffic, 0.2);
  assert.ok(second && second.combo === 2 && second.reward === NEAR_MISS_RULES.baseReward * 2);

  assert.equal(stepNearMiss(fresh, 0, 69, 0, 32, 0, true, true, false, traffic, 0.2), null);
  assert.equal(
    stepNearMiss(fresh, 0, 73, 0, 32, 0, true, true, false, traffic, 0.2),
    null,
    'passing a stationary wrecked car must not award near miss',
  );

  assert.equal(stepNearMiss(fresh, 0, 101, 0, 26, 0, true, true, false, traffic, 0.2), null);
  assert.equal(
    stepNearMiss(fresh, 0, 103, 0, 26, 0, true, true, false, traffic, 0.2),
    null,
    'matched-speed drift past an adjacent car below min relative speed must not award',
  );

  assert.equal(
    stepNearMiss(fresh, 0, 104, 0, 32, 1.4, true, true, false, traffic, 0.1),
    null,
    'collision resets near-miss combo and activates grace window',
  );
  assert.equal(fresh.combo, 0);
  assert.ok(fresh.graceTimer > 0);

  const split = createNearMissState();
  const twinCars = [
    { x: -2.4, z: 20, yaw: 0, speed: 10, wrecked: false },
    { x: 2.4, z: 20, yaw: 0, speed: 10, wrecked: false },
  ];
  assert.equal(stepNearMiss(split, 0, 18, 0, 32, 0, true, true, false, twinCars, 0.05), null);
  const doublePass = stepNearMiss(split, 0, 22, 0, 32, 0, true, true, false, twinCars, 0.05);
  assert.ok(doublePass);
  assert.equal(doublePass.combo, 2, 'threading between two cars on the same tick credits both');
  assert.equal(doublePass.reward, NEAR_MISS_RULES.baseReward + NEAR_MISS_RULES.baseReward * 2);
  assert.equal(split.totalCount, 2);
});
