import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { cloneGltfScene } from './gltf-cache.ts';

test('cloneGltfScene isolates materials and optional geometries while sharing textures', () => {
  const map = new THREE.Texture();
  const sharedMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map });
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const root = new THREE.Group();
  const a = new THREE.Mesh(geo, sharedMat);
  const b = new THREE.Mesh(geo, sharedMat);
  root.add(a, b);

  const mutableCopy = cloneGltfScene(root, true);
  const fleetCopy = cloneGltfScene(root, false);
  const mutableA = mutableCopy.children[0];
  const mutableB = mutableCopy.children[1];
  const fleetA = fleetCopy.children[0];
  assert.ok(mutableA instanceof THREE.Mesh && mutableB instanceof THREE.Mesh && fleetA instanceof THREE.Mesh);
  assert.notEqual(mutableA.material, sharedMat);
  assert.equal(mutableA.material, mutableB.material);
  assert.notEqual(mutableA.material, fleetA.material);
  assert.equal((mutableA.material as THREE.MeshStandardMaterial).map, map);
  assert.equal((fleetA.material as THREE.MeshStandardMaterial).map, map);
  assert.notEqual(mutableA.geometry, geo);
  assert.equal(mutableA.geometry, mutableB.geometry);
  assert.equal(fleetA.geometry, geo);
});
