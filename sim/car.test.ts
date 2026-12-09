import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCar, driveCar, finishCarStep, IDLE_INPUT } from './car.ts';
import { DT } from './clock.ts';
import { buildWorld } from './world/world.ts';
import { MALIBU } from './world/malibu.ts';

test('car accelerates, drifts on handbrake turn, and stays finite', () => {
  const world = buildWorld(MALIBU);
  const car = createCar(world.loopTrack);
  for (let i = 0; i < 240; i++) {
    const input = { throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false };
    const d = driveCar(car, input, false, DT);
    finishCarStep(car, input, false, d, DT);
  }
  assert.ok(car.speed > 18, `expected speed > 18, got ${car.speed}`);

  let drifted = false;
  for (let i = 0; i < 120; i++) {
    const input = { throttle: 1, brake: 0, steer: 1, handbrake: i < 25, boost: false };
    const d = driveCar(car, input, false, DT);
    finishCarStep(car, input, false, d, DT);
    if (car.drifting) drifted = true;
  }
  assert.ok(drifted, 'expected car to enter drift on handbrake steer');

  for (let i = 0; i < 120; i++) {
    const d = driveCar(car, IDLE_INPUT, false, DT);
    finishCarStep(car, IDLE_INPUT, false, d, DT);
  }
  assert.ok(Number.isFinite(car.x) && Number.isFinite(car.z));
});
