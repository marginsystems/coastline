import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from '../sim/world/malibu.ts';
import { buildWorld } from '../sim/world/world.ts';
import { CENSUS, compareFrames, createDriver, summarize, type CarFrame } from './car-census.ts';

const here = { x: 0, z: 0 };
const frame = (rows: readonly (readonly [number, number, number, number, string])[]): CarFrame =>
  new Map(rows.map(([id, x, z, speed, state]) => [id, { x, z, speed, state }]));

test('the census reports a near car that is gone a second later and forgives a far one', () => {
  const before = frame([[1, 40, 0, 0, 'parked'], [2, 200, 0, 0, 'parked'], [3, 0, 60, 12, 'driving-home']]);
  const breaks = compareFrames(before, frame([[3, 0, 72, 12, 'driving-home']]), here, here, 1);
  assert.deepEqual(breaks.map(({ kind, citizenId, before: was }) => [kind, citizenId, was]), [['vanished', 1, 'parked']]);
});

test('the census reports a jump beyond what the speed allows and lets a parked car drive off', () => {
  const before = frame([[1, 40, 0, 0, 'parked'], [2, 0, 50, 10, 'driving-home']]);
  const after = frame([[1, 43, 0, 3, 'leaving-work-parking'], [2, 0, 75, 10, 'driving-home']]);
  assert.deepEqual(compareFrames(before, after, here, here, 1).map(({ kind, citizenId, moved }) => [kind, citizenId, moved]), [['jumped', 2, 25]]);
});

test('the census reports a car that appears in sight and not one that comes in from far away', () => {
  const breaks = compareFrames(frame([]), frame([[7, 90, 0, 0, 'parked'], [8, 190, 0, 13, 'driving-home']]), here, here, 1);
  assert.deepEqual(breaks.map(({ kind, citizenId }) => [kind, citizenId]), [['appeared', 7]]);
  assert.deepEqual(summarize([{ spot: 'a', time: 'noon', mode: 'stand', cars: 2, breaks }]), { vanished: 0, jumped: 0, appeared: 1 });
});

test('the census driver keeps to its road at a steady speed', () => {
  const world = buildWorld(MALIBU);
  for (const { x, z } of CENSUS.spots) {
    const driver = createDriver(world, x, z);
    driver.step(0.1);
    let last = { ...driver.at };
    for (let i = 0; i < 100; i++) {
      driver.step(0.1);
      assert.ok(Math.hypot(driver.at.x - last.x, driver.at.z - last.z) < CENSUS.driveSpeed * 0.1 + 3);
      last = { ...driver.at };
    }
  }
});
