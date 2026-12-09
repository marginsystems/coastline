import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT } from './clock.ts';
import { findSafeExitSpot, nearestEnterableVehicle, spawnVehicles, stepVehicle } from './vehicles.ts';
import { createWorld } from './world.ts';

test('vehicles spawn on real Malibu roads, drive smoothly, and find safe exit spots', () => {
  const world = createWorld();
  const vehicles = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(vehicles.length >= 6);

  const coupe = vehicles[0];
  assert.ok(coupe);
  const found = nearestEnterableVehicle(vehicles, coupe.car.x + 1.5, coupe.air.y, coupe.car.z);
  assert.equal(found?.id, coupe.id);

  coupe.driverId = 1;
  const startX = coupe.car.x;
  const startZ = coupe.car.z;
  for (let i = 0; i < 180; i++) {
    stepVehicle(coupe, { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false }, world, DT);
  }
  assert.ok(Math.hypot(coupe.car.x - startX, coupe.car.z - startZ) > 10);

  const exit = findSafeExitSpot(coupe, world, 1.78);
  assert.equal(world.blockedAt(exit.x, exit.y + 0.08, exit.z, 1.78), null);
});
