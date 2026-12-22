import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wrapAngle } from '../math.ts';
import { CITIZEN_TURN, faceMovement, keepsWalking, steerToward, trailingSpeed, type TurningBody } from './citizen-turn.ts';

const DT = 1 / 60;

test('a turn eases in, respects the rate cap and settles without overshoot', () => {
  const body: TurningBody = { yaw: 0 };
  let previous = 0, fastest = 0, furthest = 0;
  for (let i = 0; i < 240; i++) {
    steerToward(body, Math.PI / 2, CITIZEN_TURN.walkRate, DT);
    const rate = Math.abs(wrapAngle(body.yaw - previous)) / DT;
    if (i === 0) assert.ok(rate < CITIZEN_TURN.walkRate * 0.4, String(rate));
    fastest = Math.max(fastest, rate);
    furthest = Math.max(furthest, body.yaw);
    previous = body.yaw;
  }
  assert.ok(fastest <= CITIZEN_TURN.walkRate + 1e-9);
  assert.ok(furthest < Math.PI / 2 + 0.02, String(furthest));
  assert.ok(Math.abs(body.yaw - Math.PI / 2) < 0.01);
});

test('reaching the target clears the turn rate so the next step starts still', () => {
  const body: TurningBody = { yaw: 0, turn: { rate: 3, x: 0, z: 1, yaw: 0 } };
  steerToward(body, 0.01, CITIZEN_TURN.walkRate, DT);
  assert.ok(Math.abs(body.yaw - 0.01) < 1e-9, String(body.yaw));
  assert.equal(body.turn?.rate, 0);
  steerToward(body, 0.01, CITIZEN_TURN.walkRate, DT);
  assert.ok(Math.abs(body.yaw - 0.01) < 1e-9, String(body.yaw));
});

test('a body placed at a new heading forgets the turn it was making', () => {
  const body: TurningBody = { yaw: 0 };
  for (let i = 0; i < 20; i++) faceMovement(body, 1, 0, DT);
  body.yaw = -2;
  faceMovement(body, Math.sin(-2), Math.cos(-2), DT);
  assert.ok(Math.abs(wrapAngle(body.yaw + 2)) < 1e-9, String(body.yaw));
});

test('a walker nudged back and forth every frame keeps facing the way they travel', () => {
  const body: TurningBody = { yaw: 0 };
  let swing = 0, steadiness = 1;
  for (let i = 0; i < 180; i++) {
    const before = body.yaw;
    steadiness = faceMovement(body, i % 2 ? 0.03 : -0.022, 0.012, DT);
    if (i > 60) swing = Math.max(swing, Math.abs(wrapAngle(body.yaw - before)) / DT);
  }
  assert.ok(Math.abs(body.yaw) < 0.8, String(body.yaw));
  assert.ok(swing < 1, String(swing));
  assert.ok(steadiness < 0.6, String(steadiness));
});

test('a walker who is stopped and started every frame does not flicker between walking and standing', () => {
  const body = { yaw: 0, walking: true };
  let changes = 0;
  for (let i = 0; i < 240; i++) {
    const walking = keepsWalking(body, i % 2 ? 0 : 0.8, 1.5, DT);
    if (walking !== body.walking) changes++;
    body.walking = walking;
  }
  assert.equal(changes, 0);
  for (let i = 0; i < 60; i++) body.walking = keepsWalking(body, 0, 1.5, DT);
  assert.equal(body.walking, false);
  for (let i = 0; i < 20; i++) body.walking = keepsWalking(body, 1.4, 1.5, DT);
  assert.equal(body.walking, true);
});

test('a trailing walker matches the pace at the trail distance and eases to a stop', () => {
  assert.equal(trailingSpeed(CITIZEN_TURN.trailMetres, 1.5), 1.5);
  assert.equal(trailingSpeed(20, 1.5), 1.5 * CITIZEN_TURN.catchUp);
  assert.ok(trailingSpeed(0.2, 1.5) < 0.5);
  assert.equal(trailingSpeed(0, 1.5), 0);
  assert.ok(trailingSpeed(CITIZEN_TURN.trailMetres, 1.5, Math.PI) < 0.5);
});
