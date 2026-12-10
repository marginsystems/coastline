import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createCar, IDLE_INPUT } from '../car.ts';
import { createRapierPhysics } from '../physics.ts';
import { createWorld } from '../world.ts';
import { BENCH_FALL, CAFE_PATIO, stepBenchFalls, tippedBenchPart } from './cafe-patio.ts';
import { collideCar, createAir, stepFreeCar } from './drive.ts';
import { VEHICLES } from './vehicle-contact.ts';

test('the patio deck supports footsteps, shots and a coupe crossing its edge', async () => {
  await RAPIER.init();
  const world = createWorld();
  const { malibu } = world;
  const patio = malibu.scenery.cafePatios.find(({ index }) => index === 1);
  assert.ok(patio);
  const { deck } = patio;
  const x = (deck.minX + deck.maxX) / 2;
  const z = deck.maxZ - 0.35;
  const physics = createRapierPhysics(RAPIER, malibu);
  try {
    for (const phys of [null, physics]) {
      world.phys = phys;
      const grounded = world.groundBelow(x, 0.7, z);
      assert.ok(grounded !== null && Math.abs(grounded - deck.maxY) < 0.001);
      assert.ok(Math.abs(world.shotRayDist({ x, y: 0.7, z }, { x: 0, y: -1, z: 0 }, 1) - (0.7 - deck.maxY)) < 0.001);
      assert.ok(world.groundAt(x, deck.maxZ + 0.15) < deck.maxY);
    }
    const car = createCar(malibu.loopTrack), air = createAir();
    Object.assign(car, { x, z: deck.maxZ + 0.02, yaw: Math.PI, vx: 0, vz: -5, speed: 5 });
    stepFreeCar(car, air, IDLE_INPUT, malibu, 1 / 120);
    assert.ok(car.z < deck.maxZ);
    assert.equal(air.y, deck.maxY);
    assert.equal(air.vy, 0);
    assert.equal(air.airborne, false);
  } finally {
    physics.dispose();
  }
});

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
  assert.equal(malibu.benchFalls.size, 0);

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

test('a hard hit tears the Saltwater bench loose and moves the physical seat to its fallen position', async () => {
  await RAPIER.init();
  const world = createWorld(), malibu = world.malibu;
  const patio = malibu.scenery.cafePatios.find(({ index }) => index === 1);
  const seat = patio?.parts.find((part) => part.size === CAFE_PATIO.benchSeat && part.bench?.outward === 1);
  assert.ok(seat?.bench);
  const { bench } = seat;
  const car = createCar(malibu.loopTrack);
  const z = seat.z + seat.size[2] / 2 + VEHICLES.coupe.halfLength - 0.08;
  const speed = BENCH_FALL.breakSpeed + 2;
  Object.assign(car, { x: seat.x, z, yaw: Math.PI, vx: 0, vz: -speed });
  const physics = createRapierPhysics(RAPIER, malibu);
  try {
    collideCar(car, malibu, 0);
    const fall = malibu.benchFalls.get(bench);
    assert.ok(fall);
    assert.equal(malibu.benchFalls.size, 1);
    assert.equal(car.z, z);
    assert.ok(car.vz < -BENCH_FALL.breakSpeed * BENCH_FALL.retainedSpeed && car.vz > -speed);
    stepBenchFalls(malibu.benchFalls.values(), BENCH_FALL.seconds / 2);
    assert.ok(Math.abs(tippedBenchPart(seat, bench, fall).pitch) < Math.PI / 2);
    stepBenchFalls(malibu.benchFalls.values(), BENCH_FALL.seconds);
    const fallen = tippedBenchPart(seat, bench, fall);
    const acrossSeat = { x: 0, y: 0, z: -1 };
    const original = { x: seat.x, y: seat.y, z: bench.z + 0.3 };
    const aboveFallen = { x: fallen.x, y: CAFE_PATIO.deckHeight + 0.9, z: fallen.z };
    for (const phys of [null, physics]) {
      world.phys = phys;
      assert.equal(world.shotRayDist(original, acrossSeat, 0.42), 0.42);
      assert.ok(Math.abs(world.shotRayDist(aboveFallen, { x: 0, y: -1, z: 0 }, 0.9) - (aboveFallen.y - fallen.y - seat.size[2] / 2)) < 0.001);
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
