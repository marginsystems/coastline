import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { FleetVisibility, sectors } from './visibility.ts';

test('spatial grouping preserves owner identity and local order on both sides of town', () => {
  const a = { x: -1, z: -120 }, b = { x: 1, z: -120 }, c = { x: -5, z: -120 }, d = { x: -1, z: 25 };
  const result = sectors([a, b, c, d]);
  assert.deepEqual(result, [[a, c], [b], [d]]);
  assert.equal(result[0]?.[1], c);
});

test('fleet compaction retains reflection-only cars, offscreen casters and source slots after a camera cut', () => {
  const view = new FleetVisibility();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.3, 1600);
  camera.position.y = 40;
  camera.updateMatrixWorld();
  const cars = [{ x: 0, y: 0, z: 500 }, { x: 0, y: -40, z: -80 }, { x: 0, y: 0, z: -100 }, { x: 0, y: 0, z: -600 }];
  const slots = new Uint32Array(3);
  assert.equal(view.select(camera, cars, slots), 3);
  assert.deepEqual(Array.from(slots), [1, 2, 3]);
  camera.rotation.y = Math.PI;
  camera.updateMatrixWorld();
  assert.equal(view.select(camera, cars, slots), 1);
  assert.equal(slots[0], 0);
});

test('a full batch still admits nearby cars and a shadow projected into view', () => {
  const camera = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 100);
  camera.updateMatrixWorld();
  const view = new FleetVisibility();
  const cars = [90, 60, 3, 12].map(d => ({ x: 0, y: 0, z: -d }));
  const slots = new Uint32Array(2);
  assert.equal(view.select(camera, cars, slots), 2);
  assert.deepEqual(Array.from(slots), [2, 3]);
  assert.equal(view.select(camera, [{ x: -24, y: 0, z: -5 }, { x: 24, y: 0, z: -5 }], slots), 1);
  assert.equal(slots[0], 1);
  assert.equal(view.select(camera, cars, new Uint32Array()), 0);
});
