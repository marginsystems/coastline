import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { nextPoseTick, poseOncePerTick } from './pose-once.ts';

test('poseOncePerTick limits skeleton updates to once per frame tick', () => {
  const bone = new THREE.Bone();
  const skeleton = new THREE.Skeleton([bone]);
  let calls = 0;
  skeleton.update = () => { calls += 1; };
  const mesh = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  mesh.bind(skeleton);
  assert.equal(poseOncePerTick(mesh), 1);
  nextPoseTick();
  skeleton.update();
  skeleton.update();
  assert.equal(calls, 1);
  nextPoseTick();
  skeleton.update();
  assert.equal(calls, 2);
});
