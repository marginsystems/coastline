import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT } from '../clock.ts';
import { MALIBU } from './malibu.ts';
import { buildWorld } from './world.ts';
import { obbOverlap, VEHICLES } from './vehicle-contact.ts';
import { createTownTraffic, signalAt, stepTownTraffic, townCrossings, TOWN, type TownCar } from './town.ts';

const ROUTE = {
  origin: [-2.7, 220],
  original: [['harbor', 188, 382, 610], ['avenue-0', 118, 414, 830], ['coast-loop', 580, 2860, 3810]],
  seconds: 60, idleSeconds: 95, lane: 2.83, change: 3, pace: 8.42,
} as const;

test('additional sedans preserve fleet indices and ambulance assignments across loads', () => {
  const world = buildWorld(MALIBU);
  const cars = createTownTraffic(world);
  const ids = ROUTE.original.flatMap(([id, ...s]) => s.map(position => [id, position]));
  assert.deepEqual(cars.slice(0, ids.length).map(c => [c.road.id, c.s]), ids);
  assert.deepEqual(cars.flatMap((c, i) => c.ambulance ? [i] : []), [2, 5]);
  assert.equal(cars.length, ids.length + 2);
  assert.ok(cars.slice(ids.length).every(car => car.road.id === 'avenue-0'));
  assert.deepEqual(createTownTraffic(world), cars);
});

test('Main Street keeps spawn clear and respects the crossing in the opening minute', () => {
  const world = buildWorld(MALIBU);
  const crossings = townCrossings(world);
  const crossing = crossings.find(c => c.road.id === 'avenue-0');
  assert.ok(crossing);
  for (const stopped of [true, false]) {
    const cars: TownCar[] = createTownTraffic(world).filter(c => c.road === crossing.road);
    const [x, z] = ROUTE.origin;
    const size = VEHICLES.sedan;
    let passed = false, waiting = false;
    for (let tick = 0; tick < (stopped ? ROUTE.idleSeconds : ROUTE.seconds) / DT; tick++) {
      const t = tick * DT;
      const player = stopped ? { x, z } : {
        x: x + (ROUTE.lane - x) * Math.min(1, t / ROUTE.change),
        z: z - ROUTE.pace * t,
      };
      const signals = crossings.map(c => signalAt(t, c.offset));
      stepTownTraffic(cars, crossings, signals, DT, player, world);
      for (const [i, car] of cars.entries()) {
        const box = car.ambulance ? VEHICLES.ambulance : size;
        const hit = (px: number, pz: number, yaw: number, other: typeof size | typeof VEHICLES.ambulance): ReturnType<typeof obbOverlap> =>
          obbOverlap(car.x, car.z, car.yaw, box.halfWidth, box.halfLength, px, pz, yaw, other.halfWidth, other.halfLength);
        assert.equal(hit(player.x, player.z, Math.PI, size), null);
        for (const next of cars.slice(i + 1)) {
          assert.equal(hit(next.x, next.z, next.yaw, next.ambulance ? VEHICLES.ambulance : size), null);
        }
        if (car.direction === -1 && car.z > crossing.z) passed = true;
        if (signalAt(t, crossing.offset).phase === 'walk') {
          assert.ok(Math.abs(car.s - crossing.s) > TOWN.crossWidth / 2 + box.halfLength, JSON.stringify({ i, t, stopped, at: car.s }));
          if (car.braking && Math.abs(car.s - crossing.s) < TOWN.carApproach) waiting = true;
        }
      }
    }
    assert.ok(passed && waiting);
  }
});

test('a driver past the stop line clears the crossing when the signal changes', () => {
  const world = buildWorld(MALIBU);
  const car = createTownTraffic(world).find(c => c.road.id === 'avenue-0' && c.direction === 1);
  assert.ok(car);
  const crossing = townCrossings(world).find(c => c.road === car.road);
  assert.ok(crossing);
  const stopLine = crossing.s - TOWN.stopOffset - TOWN.vehicleHalfLength;
  const cars = [car];
  for (let tick = 0; tick < 3600 && car.s < stopLine + 0.5; tick++) {
    stepTownTraffic(cars, [crossing], [{ phase: 'green', remaining: 1 }], DT);
  }
  assert.ok(car.s > stopLine && car.s < stopLine + 1);
  for (let tick = 0; tick < 120; tick++) {
    stepTownTraffic(cars, [crossing], [{ phase: 'all-red', remaining: 1 }], DT);
    assert.equal(car.braking, false);
  }
  assert.ok(car.s > crossing.s);
});
