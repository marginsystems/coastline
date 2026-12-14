import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { createRestingGroup, freezeStaticTransforms } from './freeze-static.ts';

test('freezeStaticTransforms bakes matrices, skips per-frame traversal, and allows forced child updates', () => {
  const root = new THREE.Group();
  const child = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const grand = new THREE.Object3D();
  child.position.set(4, 2, -3);
  grand.position.set(1, 0, 0);
  child.add(grand);
  root.add(child);
  assert.equal(freezeStaticTransforms(root), 3);
  assert.equal(root.matrixAutoUpdate, false);
  assert.equal(child.matrixAutoUpdate, false);
  assert.equal(child.matrixWorld.elements[12], 4);
  assert.equal(grand.matrixWorld.elements[12], 5);

  child.position.set(9, 2, -3);
  child.updateMatrix();
  root.updateMatrixWorld();
  assert.equal(child.matrixWorld.elements[12], 4);

  child.updateMatrixWorld(true);
  assert.equal(child.matrixWorld.elements[12], 9);
  assert.equal(grand.matrixWorld.elements[12], 10);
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

test('street props push their own world matrix, since a frozen parent ignores a pending update flag', () => {
  const folder = new URL('../world/open-world/', import.meta.url);
  const waiting = readdirSync(folder)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .filter((name) => readFileSync(new URL(name, folder), 'utf8').includes('matrixWorldNeedsUpdate'));
  assert.deepEqual(waiting, []);
});
