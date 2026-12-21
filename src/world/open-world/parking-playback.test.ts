import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ParkingPose } from '../../../net/citizen-wire.ts';
import { createWorldPlayback } from '../../../net/world-playback.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { drivewayColliderId } from './citizen-activity-queries.ts';
import { stepParkingPlayback } from './parking-playback.ts';

test('first buffered motion uses the stationary stall and driveway, leaving hidden lots alone', () => {
  const world = buildWorld(MALIBU);
  const index = world.houseLots.findIndex(l => l.car);
  const car = world.houseLots[index]?.car;
  assert.ok(car);
  const id = drivewayColliderId(index);
  const parked = [{ citizenId: 42, stallId: 3, x: 10, z: 0, yaw: 0, paint: 0 }];
  const moved = new Map<number, ParkingPose>();
  const city = createWorldPlayback();
  city.push({ minute: 120, tick: 0, list: [], displaced: [] }, 0);
  city.push({ minute: 120, tick: 1, list: [], displaced: [
    [id, car.x + 1, car.z, car.yaw, 12, 0], [42, 11, 0, 0, 12, 0],
  ] }, 50);
  city.advance(142, () => {});
  assert.equal(stepParkingPlayback(city.pose, moved, parked, world, () => false), false);
  assert.ok(!moved.has(id));
  assert.equal(stepParkingPlayback(city.pose, moved, parked, world, () => true), true);
  for (const t of [143, 150]) {
    city.advance(t, () => {});
    assert.equal(stepParkingPlayback(city.pose, moved, parked, world, () => true), false);
    assert.ok(city.fraction > 0 && city.fraction < 1);
    assert.equal(moved.get(id)?.[1], car.x + city.fraction);
    assert.equal(moved.get(42)?.[1], 10 + city.fraction);
  }
});
