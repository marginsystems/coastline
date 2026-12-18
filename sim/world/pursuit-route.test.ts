import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCar } from '../car.ts';
import { MALIBU } from './malibu.ts';
import { createPolice, reportCrime, stepPolice } from './police.ts';
import { interceptRoute } from './pursuit-route.ts';
import { buildWorld, nearestRoadTo } from './world.ts';

const world = buildWorld(MALIBU);
const goal = { x: 420, z: 523 };

test('dispatch rejects a long detour despite a short straight line', () => {
  assert.equal(interceptRoute(world, { x: 711, z: 349 }, goal, 650), null);
});

test('avenue patrol turns onto the coast road without cutting across buildings', () => {
  const police = createPolice(world);
  const cop = police.cops.find((c) => c.id === 6);
  assert.ok(cop);
  police.cops.splice(0, police.cops.length, cop);
  cop.mode = 'chase';
  const car = createCar(world.loopTrack);
  Object.assign(car, goal, { yaw: Math.PI / 2, speed: 0, vx: 0, vz: 0 });
  reportCrime(police, 'speeding', true);
  for (let i = 0; i < 120 * 25; i++) {
    police.heat.evadeSeconds = 0;
    stepPolice(police, world, car, 1 / 120, () => 0.5);
    const road = nearestRoadTo(world, cop.x, cop.z);
    assert.ok(road && road.distance < road.road.halfWidth + 1);
    if (Math.hypot(cop.x - car.x, cop.z - car.z) < 12) return;
  }
  assert.fail('cruiser failed to reach the target');
});

test('dispatch waits before repeating an unsuccessful route search', () => {
  const police = createPolice(world);
  police.cops.length = 0;
  const car = createCar(world.loopTrack);
  Object.assign(car, { x: 10000, z: 10000 });
  reportCrime(police, 'speeding', true);
  let calls = 0;
  const random = () => { calls++; return 0.5; };
  stepPolice(police, world, car, 1 / 120, random);
  const first = calls;
  assert.ok(first > 0);
  for (let i = 0; i < 20; i++) stepPolice(police, world, car, 1 / 120, random);
  assert.equal(calls, first);
  for (let i = 0; i < 15; i++) stepPolice(police, world, car, 1 / 120, random);
  assert.ok(calls > first);
});
