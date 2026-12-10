import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createCar } from '../car.ts';
import { createRapierPhysics } from '../physics.ts';
import { createWorld } from '../world.ts';
import { CAFE_PATIO } from './cafe-patio.ts';
import { collideCar } from './drive.ts';
import { VEHICLES } from './vehicle-contact.ts';

test('the Saltwater Grill bench stops the coupe and leaves its under-seat gap open', async () => {
  await RAPIER.init();
  const world = createWorld(), malibu = world.malibu;
  const cafe = malibu.scenery.cafePatios.find(({ index }) => index === 1);
  const bench = cafe?.parts.find((part) => part.size === CAFE_PATIO.benchSeat && part.z > cafe.cafe.maxZ + CAFE_PATIO.tableAt);
  assert.ok(bench);
  const edge = bench.z + bench.size[2] / 2;
  const car = createCar(malibu.loopTrack);
  const z = edge + VEHICLES.coupe.halfLength - 0.1;
  Object.assign(car, { x: bench.x, z, yaw: Math.PI, vx: 0, vz: -5 });
  collideCar(car, malibu, 0);
  assert.ok(car.wallContact && car.z >= edge + VEHICLES.coupe.halfLength - 0.001 && car.vz >= 0);

  const from = { x: bench.x, y: bench.y, z: edge + 0.3 };
  const inward = { x: 0, y: 0, z: -1 };
  const physics = createRapierPhysics(RAPIER, malibu);
  try {
    for (const phys of [null, physics]) {
      world.phys = phys;
      assert.ok(Math.abs(world.shotRayDist(from, inward, 0.65) - 0.3) < 0.001);
      assert.equal(world.shotRayDist({ ...from, y: CAFE_PATIO.deckHeight + 0.2 }, inward, 0.65), 0.65);
    }
  } finally {
    physics.dispose();
  }
});

test('the Saltwater Grill table and planter keep the car outside their visible surfaces', () => {
  const { malibu } = createWorld();
  const parts = malibu.scenery.cafePatios.find(({ index }) => index === 1)?.parts;
  assert.ok(parts);
  const table = parts.find((part) => part.size === CAFE_PATIO.tabletop);
  const planter = parts.find((part) => part.material === 'planter');
  assert.ok(table && planter);
  const car = createCar(malibu.loopTrack);
  for (const part of [table, planter]) {
    const edge = part.x - part.size[0] / 2;
    Object.assign(car, { x: edge - VEHICLES.coupe.halfLength + 0.1, z: part.z, yaw: Math.PI / 2, vx: 5, vz: 0, wallContact: false });
    collideCar(car, malibu, 0);
    assert.ok(car.wallContact && car.x <= edge - VEHICLES.coupe.halfLength + 0.001 && car.vx <= 0);
  }
});
