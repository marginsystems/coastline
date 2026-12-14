import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { loadCharacterAssetsFromDisk } from '../../test/character-rig.ts';
import { createMotionMatch, matchPose } from './motion-match.ts';

const standing = { speed: 0, vx: 0, vz: 0, yaw: 0, facing: 0, sprint: false, walk: false, crouch: false, wishing: false };
const dt = 1 / 60;

test('matching uses the approaching pose, sole velocity and contact history', async () => {
  const { motions } = await loadCharacterAssetsFromDisk();
  for (const key of ['startL', 'startR', 'startB', 'runStart']) {
    const source = motions.get(key);
    assert.ok(source);
    const pose = source.poses[8], prev = source.poses[7];
    assert.ok(pose && prev);
    const result = matchPose(motions, ['startL', 'startR', 'startB', 'runStart'], {
      ...pose, goal: pose.velocity, facing: 0,
      leftSpeed: pose.left.clone().sub(prev.left).multiplyScalar(source.take.fps),
      rightSpeed: pose.right.clone().sub(prev.right).multiplyScalar(source.take.fps),
    });
    assert.equal(result?.key, key);
  }
});

test('turn size selects a matching source and movement interrupts the turn immediately', async () => {
  const { motions } = await loadCharacterAssetsFromDisk();
  const match = createMotionMatch(motions);
  const root = new THREE.Group(), left = new THREE.Group(), right = new THREE.Group();
  left.position.x = 0.14;
  right.position.x = -0.14;
  root.add(left, right);
  for (const size of [45, 90, 180]) for (const side of [-1, 1]) {
    match.reset();
    match.remember(root, left, right, 3, dt);
    const result = match.advance(dt, { ...standing, yaw: side * size * Math.PI / 180 });
    assert.ok(result?.key.startsWith('turn' + size));
    const next = match.advance(dt, { ...standing, speed: 1, vz: 1, wishing: true });
    assert.ok(next && !next.key.startsWith('turn'));
  }
  match.reset();
  match.remember(root, left, right, 3, dt);
  assert.equal(match.advance(dt, { ...standing, crouch: true })?.key, 'crouch_enter');
  assert.equal(match.advance(dt, standing)?.key, 'crouch_exit');
});
