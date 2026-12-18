import assert from 'node:assert/strict';
import { test } from 'node:test';
import { alignContact, readDriver, remainingPush, sampleDriver, createContactPlayback, readContactVehicles, sampleContact } from './contact-playback.ts';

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

test('driver reconciliation preserves relative contact through turns and ignores teleports', () => {
  const driver = { x: 0, z: 0, yaw: 0 };
  const cop = { x: 0, z: -5, yaw: 0 };
  const hero = { x: 1, z: 12, yaw: 0.3 };
  const view = alignContact(cop, driver, hero);
  assert.ok(Math.abs(view.x - hero.x + 5 * Math.sin(hero.yaw)) < 1e-6);
  assert.ok(Math.abs(view.z - hero.z + 5 * Math.cos(hero.yaw)) < 1e-6);
  assert.ok(Math.abs(view.yaw - hero.yaw) < 1e-6);
  assert.equal(alignContact(cop, driver, { ...hero, z: 200 }), cop);
  assert.equal(alignContact(cop, driver, { ...hero, yaw: Math.PI }), cop);
  assert.equal(sampleDriver(driver, { ...hero, z: 200 }, 0.5), driver);
  assert.equal(readDriver([0, NaN, 1]), undefined);
  assert.equal(readDriver([0, 1]), undefined);
});

test('late rear-end corrections only supply missing velocity along the collision normal', () => {
  assert.equal(remainingPush(19, 2, 9, 0, [28, 0]), 9);
  assert.equal(remainingPush(28, 2, 22, 0, [22, 0]), 0);
  assert.equal(remainingPush(28, 2, 8, 0, [31, 0]), 3);
  assert.equal(remainingPush(28, 2, -6, 0, [12, 0]), 6);
  assert.equal(remainingPush(28, 2, 0, -3, [28, -1]), 3);
  assert.equal(remainingPush(28, 2, 0, 0, [28, 2]), 0);
  assert.equal(remainingPush(28, 2, 3, 4), 5);
});
