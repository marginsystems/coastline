import assert from 'node:assert/strict';
import { test } from 'node:test';
import { interpolateStreetPose } from './emergency.ts';

test('interpolateStreetPose blends position, pitch, roll, and shortest-arc yaw smoothly across alpha', () => {
  const prev = { x: 10, y: 0.2, z: -20, yaw: Math.PI - 0.1, pitch: -0.04, roll: 0.08 };
  const curr = { x: 14, y: 0.4, z: -12, yaw: -Math.PI + 0.1, pitch: 0.04, roll: -0.08 };
  const mid = interpolateStreetPose(prev, curr, 0.5);
  assert.ok(Math.abs(mid.x - 12) < 1e-6);
  assert.ok(Math.abs(mid.y - 0.3) < 1e-6);
  assert.ok(Math.abs(mid.z - -16) < 1e-6);
  assert.ok(Math.abs(Math.abs(mid.yaw) - Math.PI) < 1e-6);
  assert.ok(Math.abs(mid.pitch) < 1e-6);
  assert.ok(Math.abs(mid.roll) < 1e-6);
  const start = interpolateStreetPose(prev, curr, -0.5);
  assert.equal(start.x, prev.x);
  const end = interpolateStreetPose(prev, curr, 1.5);
  assert.equal(end.x, curr.x);
});
