import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createContactPlayback, readContactVehicles, sampleContact } from './contact-playback.ts';

const start = { x: 0, z: 0, yaw: 3.12, speed: 20, steer: 0.2 };
const end = { x: 0, z: -1, yaw: -3.12, speed: 0, steer: 0 };

test('a collision stops at the last known pose under stalls, late packets and burst delivery', () => {
  const playback = createContactPlayback<{ sequence: number; pose: typeof start }>();
  playback.push({ sequence: 4, pose: start });
  playback.push({ sequence: 5, pose: end });
  playback.push({ sequence: 4, pose: start });
  const positions = [];
  for (let i = 0; i < 30; i++) {
    const pair = playback.step(1 / 60);
    assert.ok(pair);
    const pose = sampleContact(pair.left.pose, pair.right.pose, pair.t);
    assert.ok(Math.abs(pose.yaw) > 3);
    positions.push(pose.z);
  }
  assert.ok(positions.some((z) => z < 0 && z > -1));
  assert.equal(positions.at(-1), -1);
  assert.ok(positions.every((z) => z >= -1 && z <= 0));
  playback.push({ sequence: 20, pose: start });
  assert.equal(playback.step(0)?.left.sequence, 20);
  playback.clear();
  assert.equal(playback.step(0), undefined);
});

test('rejects bad peer rows and never interpolates across a respawn', () => {
  assert.equal(readContactVehicles([['a', 0, 0, 1, 2, 3, NaN], ['b', 1, 2, 3, 4, 5, 6]]).size, 1);
  assert.equal(sampleContact(start, { ...end, x: 100 }, 0.5), start);
});
