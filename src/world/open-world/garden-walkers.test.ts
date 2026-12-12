import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCar } from '../../../sim/car.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { bumpPedestrian, TOWN } from '../../../sim/world/town.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { strollingWeather } from './coastal-people.ts';
import { onGardenPath } from './garden-path.ts';
import { gardenPeriod, gardenPose, gardenVisitors, gardenWalkers, stepGardenWalker } from './garden-walkers.ts';

const world = buildWorld(MALIBU);

test('pedestrians complete both turns at walking speed with separate lanes and continuous headings', () => {
  assert.equal(strollingWeather(0.88, 0.12), true);
  assert.equal(strollingWeather(0.1, 0.12), false);
  assert.equal(strollingWeather(0.88, 1), false);
  const count = Math.ceil(gardenPeriod * 10), dt = gardenPeriod / count;
  const frame = (t: number) => Array.from({ length: gardenVisitors }, (_, i) => gardenPose(i, t));
  let last = frame(0);
  for (let i = 1; i <= count; i++) {
    const next = frame(dt * i);
    for (const [j, p] of next.entries()) {
      const q = last[j];
      assert.ok(q);
      const dx = p.x - q.x, dz = p.z - q.z, length = Math.hypot(dx, dz);
      assert.ok(length / dt > 1.13 && length / dt < 1.4);
      assert.ok(dx * Math.sin(q.yaw) + dz * Math.cos(q.yaw) > 0.98 * length);
      assert.ok(onGardenPath(world, p.x, p.z, -0.5));
      for (const other of next.slice(0, j)) assert.ok(Math.hypot(p.x - other.x, p.z - other.z) > 1);
    }
    last = next;
  }
  for (const [i, start] of frame(0).entries()) {
    const finish = last[i];
    assert.ok(finish && Math.hypot(finish.x - start.x, finish.z - start.z) < 0.001);
  }
});

test('the garden uses swept town contacts, fall damping and a continuous walk back after repeated impacts', () => {
  const walker = gardenWalkers(world)[0];
  assert.ok(walker);
  const car = createCar(world.loopTrack), dt = 1 / 60;
  let time = 0;
  for (const speed of [1.8, 39, -11, 17]) {
    car.yaw = 0;
    car.x = walker.x + (speed === 17 ? 0.86 : 0);
    car.z = walker.z + speed * dt;
    car.vx = 0;
    car.vz = speed;
    const from: number = walker.z - speed * dt;
    assert.equal(bumpPedestrian(walker, car, car.x, from, 3), false);
    assert.equal(bumpPedestrian(walker, car, car.x, from, 0), true);
    assert.equal(walker.down, TOWN.fallSeconds);
    assert.equal(Math.sign(walker.vz), Math.sign(speed));
    assert.equal(bumpPedestrian(walker, car, car.x, from, 0), false);
    for (let i = 0; i < 15 * 60; i++) {
      const { x, z } = walker;
      stepGardenWalker(walker, time += dt, dt);
      assert.ok(Math.hypot(walker.x - x, walker.z - z) <= TOWN.maxImpulse * dt);
    }
    assert.ok(walker.walking && !walker.returning && !walker.grace);
    assert.equal(walker.x, gardenPose(0, time).x);
  }
});
