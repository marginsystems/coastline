import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPlayerState } from '../../sim/player.ts';
import { createFootFrame } from './foot-frame.ts';

test('the camera and rig share one interpolated position with current aim and no simulation feedback', () => {
  const frame = createFootFrame(), p = createPlayerState(0, 0, 1);
  frame.capture(p);
  p.x = 0.04;
  p.yaw = 1.7;
  assert.equal(frame.sample(p, 0.25).x, 0.01);
  const pose = frame.sample(p, 0.75);
  assert.equal(pose.x, 0.03);
  assert.equal(pose.yaw, p.yaw);
  assert.equal(p.x, 0.04);
  p.jumpEvent = true;
  assert.equal(frame.sample(p, 0.5), p);
  p.jumpEvent = false;
  p.landSpeed = 7;
  assert.equal(frame.sample(p, 0.5), p);
  p.landSpeed = 0;
  p.y += 0.17;
  assert.equal(frame.sample(p, 0.5), p);
  frame.capture(p);
  p.x += 20;
  assert.equal(frame.sample(p, 0.5), p);
});
