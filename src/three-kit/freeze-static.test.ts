import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createRestingGroup, freezeStaticTransforms } from './freeze-static.ts';

test('freezeStaticTransforms bakes matrices and disables per-frame matrix updates', () => {
  const root = new THREE.Group();
  const child = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  child.position.set(4, 2, -3);
  root.add(child);
  assert.equal(freezeStaticTransforms(root), 2);
  assert.equal(root.matrixAutoUpdate, false);
  assert.equal(child.matrixAutoUpdate, false);
  assert.equal(child.matrixWorldAutoUpdate, false);
  assert.equal(child.matrixWorld.elements[12], 4);
});

test('createRestingGroup skips matrix updates while hidden', () => {
  const group = createRestingGroup('hidden-rig');
  const child = new THREE.Object3D();
  child.position.set(7, 0, 0);
  group.add(child);
  group.visible = false;
  group.updateMatrixWorld();
  assert.equal(child.matrixWorld.elements[12], 0);
  group.visible = true;
  group.updateMatrixWorld();
  assert.equal(child.matrixWorld.elements[12], 7);
});
