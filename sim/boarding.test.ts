import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOARDING, stepVehicleTransition } from './boarding.ts';
import type { SimEvent } from './combat.ts';
import { createPlayerState, MOVE } from './player.ts';
import { driverSeatWorld, spawnVehicles } from './vehicles.ts';
import { createWorld } from './world.ts';

test('exiting onto an elevated roof preserves m.exitY instead of dropping through the vehicle to ground', () => {
  const world = createWorld();
  const vehicles = spawnVehicles(world.map.vehicleSpawns, world);
  const car = vehicles[0];
  assert.ok(car);
  const ground = world.groundAt(car.car.x, car.car.z);
  const roofY = ground + 1.5;

  const p = createPlayerState(car.car.x, ground, car.car.z, car.car.yaw);
  p.mode = {
    kind: 'exiting-vehicle',
    vehicleId: car.id,
    progress: 0.98,
    duration: MOVE.exitSeconds,
    exitX: car.car.x,
    exitY: roofY,
    exitZ: car.car.z,
  };
  const events: SimEvent[] = [];
  stepVehicleTransition(1, p, vehicles, world, 0.1, events);
  assert.equal(p.mode.kind, 'on-foot');
  assert.ok(p.y >= roofY - 1e-4, `expected roof exit elevation ${roofY}, got ${p.y}`);
  assert.ok(events.some((e) => e.kind === 'exit-vehicle'));
});

test('entering a vehicle aborts cleanly to on-foot if another driver claims it mid-approach', () => {
  const world = createWorld();
  const vehicles = spawnVehicles(world.map.vehicleSpawns, world);
  const car = vehicles[0];
  assert.ok(car);
  car.driverId = 2;
  car.reservedBy = 1;

  const p = createPlayerState(car.car.x + 2, world.groundAt(car.car.x + 2, car.car.z), car.car.z, 0);
  p.mode = {
    kind: 'entering-vehicle',
    vehicleId: car.id,
    phase: 'approach',
    progress: 0.3,
    duration: 0.4,
    startX: p.x,
    startY: p.y,
    startZ: p.z,
    startYaw: 0,
    doorX: car.car.x + 1.5,
    doorY: p.y,
    doorZ: car.car.z,
  };
  const events: SimEvent[] = [];
  stepVehicleTransition(1, p, vehicles, world, 1 / 60, events);
  assert.equal(p.mode.kind, 'on-foot');
  assert.equal(car.driverId, 2);
  assert.equal(car.reservedBy, null);
  assert.equal(events.length, 0);
});

test('exiting a vehicle resets stale sky or ground pitch to horizon level', () => {
  const world = createWorld();
  const vehicles = spawnVehicles(world.map.vehicleSpawns, world);
  const car = vehicles[0];
  assert.ok(car);
  const ground = world.groundAt(car.car.x, car.car.z);

  const p = createPlayerState(car.car.x, ground, car.car.z, car.car.yaw);
  p.pitch = 1.2;
  p.mode = {
    kind: 'exiting-vehicle',
    vehicleId: car.id,
    progress: 0.95,
    duration: MOVE.exitSeconds,
    exitX: car.car.x + 1.6,
    exitY: ground,
    exitZ: car.car.z,
  };
  const events: SimEvent[] = [];
  stepVehicleTransition(1, p, vehicles, world, 0.1, events);
  assert.equal(p.mode.kind, 'on-foot');
  assert.equal(p.pitch, MOVE.exitPitch);
  assert.ok(events.some((e) => e.kind === 'exit-vehicle'));
});

test('driver-side exit waits for door swing before stepping out and arcs aft behind the open door blade', () => {
  const world = createWorld();
  const vehicles = spawnVehicles(world.map.vehicleSpawns, world);
  const car = vehicles[0];
  assert.ok(car);
  car.car.yaw = 0;
  const seat = driverSeatWorld(car);
  const ground = world.groundAt(car.car.x + 1.68, car.car.z - 0.1);
  const p = createPlayerState(seat.x, seat.y, seat.z, car.car.yaw);
  p.mode = {
    kind: 'exiting-vehicle',
    vehicleId: car.id,
    progress: 0,
    duration: MOVE.exitSeconds,
    exitX: car.car.x + 1.68,
    exitY: ground,
    exitZ: car.car.z - 0.1,
  };
  const events: SimEvent[] = [];
  stepVehicleTransition(1, p, vehicles, world, MOVE.exitSeconds * 0.2, events);
  assert.ok(Math.hypot(p.x - seat.x, p.z - seat.z) < 1e-4, 'driver stays inside cabin while door swings open');

  p.mode = {
    kind: 'exiting-vehicle',
    vehicleId: car.id,
    progress: BOARDING.exitSlideStart + (1 - BOARDING.exitSlideStart) * 0.5 - 0.01,
    duration: MOVE.exitSeconds,
    exitX: car.car.x + 1.68,
    exitY: ground,
    exitZ: car.car.z - 0.1,
  };
  stepVehicleTransition(1, p, vehicles, world, MOVE.exitSeconds * 0.01, events);
  const straightMidZ = (seat.z + (car.car.z - 0.1)) * 0.5;
  assert.ok(p.z < straightMidZ - 0.2, `expected aft door-clearance arc below ${straightMidZ}, got ${p.z}`);

  const pRoof = createPlayerState(seat.x, seat.y, seat.z, car.car.yaw);
  pRoof.mode = {
    kind: 'exiting-vehicle',
    vehicleId: car.id,
    progress: 0,
    duration: MOVE.exitSeconds,
    exitX: car.car.x,
    exitY: ground + 1.5,
    exitZ: car.car.z,
  };
  stepVehicleTransition(1, pRoof, vehicles, world, MOVE.exitSeconds * 0.18, events);
  assert.ok(pRoof.y > seat.y + 0.05, 'roof exit starts lifting immediately without waiting for driver door swing');
});
