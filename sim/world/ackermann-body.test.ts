import assert from 'node:assert/strict';
import { test } from 'node:test';
import { integrateAckermannBody, type AckermannBody, type DriveCommand } from './ackermann-body.ts';
import { stepAckermannBody } from './citizen-drive.ts';

const STEP = 1 / 60;
const body = (shoveTimer = 0): AckermannBody => ({
  x: 4, z: -9, yaw: 0.4, vx: 3, vz: 7, speed: 7.6, yawRate: 0.1, steer: 0,
  longAccel: 0, latAccel: 0, shoveTimer, braking: false,
});
const command = (patch: Partial<DriveCommand> = {}): DriveCommand => ({ throttle: 0.8, brake: 0, steer: 0.2, gear: 1, ...patch });

test('integration matches the citizen step when no world is supplied', () => {
  for (const shove of [0, 0.4, 1.45]) {
    for (const cmd of [command(), command({ gear: -1 }), command({ brake: 0.7, throttle: 0 })]) {
      for (const emergency of [false, true]) {
        const pure = body(shove), stepped = body(shove);
        for (let tick = 0; tick < 180; tick++) {
          integrateAckermannBody(pure, cmd, 4.2, 8.5, 14, STEP, emergency);
          stepAckermannBody(stepped, cmd, 4.2, 8.5, 14, STEP, undefined, emergency);
        }
        assert.deepEqual(pure, stepped);
      }
    }
  }
});

test('a zero length step leaves the body untouched', () => {
  const still = body();
  integrateAckermannBody(still, command(), 4.2, 8.5, 14, 0);
  assert.deepEqual(still, body());
});

test('steering turns the body and braking stops it', () => {
  const car = body();
  for (let tick = 0; tick < 60; tick++) integrateAckermannBody(car, command(), 4.2, 8.5, 14, STEP);
  assert.ok(car.yaw > 0.4);
  for (let tick = 0; tick < 240; tick++) integrateAckermannBody(car, command({ throttle: 0, brake: 1, steer: 0 }), 4.2, 8.5, 14, STEP);
  assert.ok(car.speed < 0.05);
});
