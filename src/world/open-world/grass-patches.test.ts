import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { GrassPatches } from './grass-patches.ts';

test('grass patches keep roots on negative cell seams, survive camera cuts and reject empty masks', () => {
  const halfData = new Uint16Array(9 * 9 * 4);
  const patches = new GrassPatches({ halfData, width: 9, height: 9, minX: -40, minZ: -40, spanX: 80, spanZ: 80 }, 40, 500);
  const camera = new THREE.PerspectiveCamera(70, 1, 0.2, 200);
  camera.position.set(0, 1, 0);
  camera.updateMatrixWorld();
  assert.equal(patches.collect(camera, 0, 0), 0);
  halfData[(4 * 9 + 3) * 4 + 1] = THREE.DataUtils.toHalfFloat(1);
  const cells = (z: number) => {
    const count = patches.collect(camera, 0, z);
    return Array.from({ length: count }, (_, i) => patches.origins.slice(i * 4, i * 4 + 2).join(','));
  };
  const north = cells(0);
  assert.ok(north.includes('-1,-2'));
  assert.ok(!north.includes('-1,2'));
  assert.ok(cells(-0.01).includes('-1,-2'));
  camera.rotation.y = Math.PI;
  camera.updateMatrixWorld();
  const south = cells(0);
  assert.ok(south.includes('-1,2'));
  assert.ok(!south.includes('-1,-2'));
  assert.equal(new Set(south).size, south.length);
  patches.table.dispose();
});
