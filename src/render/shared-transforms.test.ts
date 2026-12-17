import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { withSharedTransforms } from './shared-transforms.ts';

test('mirror and main draws share current transforms and restore updates even on failure', () => {
  const scene = new THREE.Scene();
  scene.matrixAutoUpdate = false;
  const car = new THREE.Object3D();
  scene.add(car);
  let updates = 0;
  const update = car.updateMatrixWorld.bind(car);
  car.updateMatrixWorld = (force) => { updates++; update(force); };
  const draw = () => {
    if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld();
    assert.equal(car.matrixWorld.elements[12], car.position.x);
  };
  for (const x of [1, 5]) {
    car.position.x = x;
    withSharedTransforms(scene, () => { draw(); draw(); });
  }
  assert.equal(updates, 2);
  assert.throws(() => withSharedTransforms(scene, () => { throw new Error('draw'); }), /draw/);
  assert.equal(scene.matrixWorldAutoUpdate, true);
  scene.matrixWorldAutoUpdate = false;
  withSharedTransforms(scene, draw);
  assert.equal(scene.matrixWorldAutoUpdate, false);
  assert.equal(updates, 3);
});
