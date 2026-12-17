import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wrapAngle } from '../math.ts';
import { buildRoad } from './roads.ts';
import { driveRoadCar, laneTarget } from './road-driver.ts';
import { VEHICLES } from './vehicle-contact.ts';

test('patrol changes lanes at a dead end by turning through an arc', () => {
  const road = buildRoad({ id: 'test', name: 'test', closed: false, kind: 'street', halfWidth: 8, points: [[0, 0], [0, 50], [0, 100]] });
  const car = { x: -3.6, z: 65, yaw: 0, speed: 13, steer: 0, road, s: 65 };
  let dir: 1 | -1 = 1;
  for (let i = 0; i < 960; i++) {
    const target = laneTarget(car, dir, 0.45);
    dir = target.dir;
    const before = { ...car };
    driveRoadCar(car, VEHICLES.cruiser, target.x, target.z, Math.min(13, target.limit), 0, 9, 26, 1 / 120);
    assert.ok(Math.abs(wrapAngle(car.yaw - before.yaw)) < 0.025);
    assert.ok(Math.abs(car.steer - before.steer) < 0.03);
    assert.ok(Math.hypot(car.x - before.x, car.z - before.z) <= 13.01 / 120);
  }
  assert.equal(dir, -1);
  assert.ok(car.z < 65 && Math.abs(car.x - 3.6) < 1, JSON.stringify([car.x, car.z, car.yaw]));
});
