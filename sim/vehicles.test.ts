import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT } from './clock.ts';
import { findSafeExitSpot, nearestEnterableVehicle, spawnVehicles, stepVehicle, VEHICLE_SIM, type ExitWorldQuery } from './vehicles.ts';
import { VEHICLES } from './world/vehicle-contact.ts';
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

test('findSafeExitSpot avoids wall capsule clips, prefers dry ground over deep water, and exits onto the roof when boxed in', () => {
  const world = createWorld();
  const coupe = spawnVehicles(world.map.vehicleSpawns.slice(0, 1), world)[0];
  assert.ok(coupe);
  coupe.car.x = 0;
  coupe.car.z = 0;
  coupe.car.yaw = 0;
  coupe.air.y = 0;

  const wallOnDriverSide: ExitWorldQuery = {
    groundAt: () => 0,
    isDeepWater: () => false,
    blockedAt: () => null,
    pushCircleOut: (x) => (x > 1 ? { x: -0.3, z: 0, nx: -1, nz: 0, depth: 0.3 } : null),
  };
  const sideExit = findSafeExitSpot(coupe, wallOnDriverSide, 1.78);
  assert.ok(sideExit.x < -1, 'capsule wall overlap on driver side must fall back to passenger side');

  const waterOnDriverSide: ExitWorldQuery = {
    groundAt: () => 0,
    isDeepWater: (x) => x > 1,
    blockedAt: () => null,
    pushCircleOut: () => null,
  };
  const dryExit = findSafeExitSpot(coupe, waterOnDriverSide, 1.78);
  assert.ok(dryExit.x < -1, 'deep water on driver side must prefer dry passenger side');

  const submerged: ExitWorldQuery = {
    groundAt: () => -1,
    isDeepWater: () => true,
    blockedAt: () => null,
    pushCircleOut: () => null,
  };
  const swimExit = findSafeExitSpot(coupe, submerged, 1.78);
  assert.ok(swimExit.x > 1, 'fully submerged car still allows exiting beside driver door into water');

  const boxedIn: ExitWorldQuery = {
    groundAt: () => 0,
    isDeepWater: () => false,
    blockedAt: (_x, y) => (y < 1.2 ? { minX: -10, minY: 0, minZ: -10, maxX: 10, maxY: 1.2, maxZ: 10 } : null),
    pushCircleOut: () => null,
  };
  const roofExit = findSafeExitSpot(coupe, boxedIn, 1.78);
  assert.equal(roofExit.x, 0);
  assert.equal(roofExit.z, 0);
  assert.ok(
    Math.abs(roofExit.y - (VEHICLES[coupe.kind].height + VEHICLE_SIM.roofExitLift)) < 1e-6,
    `boxed-in roof fallback must place player on roof, got y=${roofExit.y}`,
  );
});
