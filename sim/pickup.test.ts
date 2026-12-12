import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IDLE_INPUT } from './car.ts';
import { createPickup } from './pickup.ts';
import { nearestEnterableVehicle, spawnVehicles, stepVehicle } from './vehicles.ts';
import { createWorld } from './world.ts';

test('a phone pickup spawns out of view, drives in and releases the car for boarding', () => {
  const world = createWorld(), vehicles = spawnVehicles(world.map.vehicleSpawns, world);
  const pickup = createPickup(world, vehicles);
  const player = { x: -4.38, z: 217 };
  const count = vehicles.length;
  assert.equal(pickup.request(player, () => true, vehicles), false);
  assert.equal(vehicles.length, count);
  assert.ok(pickup.request(player, (_x, _y, z) => z < player.z, vehicles));
  const order = pickup.active;
  assert.ok(order);
  const v = order.car;
  assert.ok(v.car.z >= player.z && Math.hypot(v.car.x - player.x, v.car.z - player.z) > 10);
  assert.equal(nearestEnterableVehicle([v], v.car.x, v.air.y, v.car.z), null);
  assert.equal(pickup.request(player, () => false, vehicles), false);
  let result, peak = 0;
  for (let i = 0; i < 1200; i++) {
    result = pickup.step(1 / 60, [player], vehicles);
    stepVehicle(v, IDLE_INPUT, world, 1 / 60);
    peak = Math.max(peak, v.car.speed);
    if (!pickup.active) break;
  }
  assert.equal(result, 'arrived', JSON.stringify([v.car.x, v.car.z, order.stop, v.car.speed, peak]));
  assert.ok(peak > 3);
  assert.equal(v.delivery, undefined);
  assert.equal(nearestEnterableVehicle([v], v.car.x + 2, v.air.y, v.car.z), v);
});

test('a pickup waits for the pedestrian ahead and cancellation leaves a parked vehicle', () => {
  const world = createWorld(), vehicles = spawnVehicles(world.map.vehicleSpawns, world);
  const pickup = createPickup(world, vehicles);
  assert.ok(pickup.request({ x: -4.38, z: 217 }, () => false, vehicles));
  const v = pickup.active?.car;
  assert.ok(v);
  const obstacle = { x: v.car.x + Math.sin(v.car.yaw) * 2, z: v.car.z + Math.cos(v.car.yaw) * 2 };
  assert.equal(pickup.step(1 / 60, [obstacle], vehicles), 'waiting');
  assert.equal(v.delivery?.throttle, 0);
  const start = { x: v.car.x, z: v.car.z };
  for (let tick = 0; tick < 120; tick++) {
    assert.equal(pickup.step(1 / 60, [obstacle], vehicles), 'waiting');
    stepVehicle(v, IDLE_INPUT, world, 1 / 60);
  }
  assert.ok(Math.hypot(v.car.x - start.x, v.car.z - start.z) < 0.01);
  pickup.cancel();
  assert.equal(pickup.step(1 / 60, [], vehicles), 'cancelled');
  assert.equal(v.delivery, undefined);
});
