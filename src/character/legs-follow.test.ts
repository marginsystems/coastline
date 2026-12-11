import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chestTwist, createLegsFollow, LEGS_FOLLOW, snapLegs, stepLegsFollow } from './legs-follow.ts';

const dt = 1 / 60;

test('standing still, a small mouse turn moves only the chest', () => {
  const legs = createLegsFollow(0);
  for (let i = 0; i < 120; i++) stepLegsFollow(legs, 0.5, false, dt);
  assert.equal(legs.yaw, 0);
  assert.equal(chestTwist(legs, 0.5), 0.5);
});

test('standing still, a turn past the hold angle brings the legs all the way round to the chest', () => {
  const legs = createLegsFollow(0);
  const turn = LEGS_FOLLOW.holdWhileChestTurnsRadians + 0.2;
  stepLegsFollow(legs, turn, false, dt);
  assert.ok(legs.catchingUp);
  for (let i = 0; i < 120; i++) stepLegsFollow(legs, turn, false, dt);
  assert.ok(Math.abs(chestTwist(legs, turn)) < 0.05);
  assert.equal(legs.catchingUp, false);
});

test('a fast turn around never leaves the legs trailing past their limit', () => {
  const legs = createLegsFollow(0);
  stepLegsFollow(legs, Math.PI * 0.95, false, dt);
  assert.ok(Math.abs(chestTwist(legs, Math.PI * 0.95)) <= LEGS_FOLLOW.trailChestAtMostRadians + 1e-9);
});

test('while moving the legs keep up with the chest', () => {
  const legs = createLegsFollow(0);
  for (let i = 0; i < 30; i++) stepLegsFollow(legs, 0.4, true, dt);
  assert.ok(Math.abs(chestTwist(legs, 0.4)) < 0.01);
});

test('while strafing the legs turn to the travel direction and the chest stays on the aim', () => {
  const legs = createLegsFollow(0);
  for (let i = 0; i < 30; i++) stepLegsFollow(legs, 0, true, dt, -Math.PI / 2);
  assert.ok(Math.abs(legs.yaw + Math.PI / 2) < 0.01);
  assert.ok(Math.abs(chestTwist(legs, 0) - Math.PI / 2) < 0.01);
});

test('reversing a strafe swings the legs through the aim side instead of pinning them behind', () => {
  const legs = createLegsFollow(1.6);
  for (let i = 0; i < 60; i++) stepLegsFollow(legs, 0, true, dt, -Math.PI / 2);
  assert.ok(Math.abs(legs.yaw + Math.PI / 2) < 0.02, `legs at ${legs.yaw}`);
  const wide = createLegsFollow(LEGS_FOLLOW.trailChestAtMostRadians);
  for (let i = 0; i < 60; i++) stepLegsFollow(wide, 0, true, dt, -1.8);
  assert.ok(Math.abs(wide.yaw + 1.8) < 0.02, `legs at ${wide.yaw}`);
});

test('the legs turn the short way across the back', () => {
  const legs = createLegsFollow(Math.PI - 0.1);
  for (let i = 0; i < 120; i++) stepLegsFollow(legs, -Math.PI + 0.1 - 1.2, false, dt);
  assert.ok(Math.abs(chestTwist(legs, -Math.PI + 0.1 - 1.2)) < 0.05);
});

test('snapping the legs ends any catch up', () => {
  const legs = createLegsFollow(0);
  stepLegsFollow(legs, 1.5, false, dt);
  snapLegs(legs, 2);
  assert.equal(legs.yaw, 2);
  assert.equal(legs.catchingUp, false);
});
