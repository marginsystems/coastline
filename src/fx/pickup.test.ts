import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createFieldCase, setOnGround } from './pickup.ts';

test('a pickup rests on its base after being tipped and rotated on a raised sidewalk', () => {
  const root = new THREE.Group(), load = new THREE.Group();
  load.add(createFieldCase());
  load.rotation.z = Math.PI / 2;
  setOnGround(load, 91);
  root.add(load);
  root.position.set(-6.73, 0.17, 221);
  const box = new THREE.Box3().setFromObject(root, true);
  assert.ok(box.min.y > 0.17 && box.min.y < 0.175);
});
