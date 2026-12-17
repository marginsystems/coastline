import assert from 'node:assert/strict';
import { test } from 'node:test';
import { roadYaw, rollingTravel } from './road-motion.ts';

test('wheel motion is signed and ignores lateral corrections and teleports', () => {
  assert.equal(rollingTravel(0, -0.3, 0, 0, 6, 0.05), -0.3);
  assert.equal(rollingTravel(1, 0, 0, 0, 6, 0.05), 0);
  assert.equal(rollingTravel(0, 50, 0, 0, 6, 0.05), 0);
  assert.equal(rollingTravel(0, 0, 0, 0, 30, 0.05), 0);
  assert.ok(rollingTravel(0, -0.3, -3.14, 3.14, 6, 0.05) > 0);
  assert.equal(roadYaw(0, 0.5, 2.8), 0);
  assert.ok(roadYaw(-5, 0.5, 2.8) < 0);
});
