import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { batchChest, prepareChest, prepareDrop } from './world-fx-instancing.ts';

test('a chest is prepared as the instanced body and lid that are drawn later', async () => {
  const scene = new THREE.Group(), lid = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial(), brass = new THREE.MeshStandardMaterial();
  lid.name = 'lid';
  lid.add(new THREE.Mesh(new THREE.BoxGeometry(), brass));
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(), wood), lid);
  const batch = batchChest(scene), seen: THREE.Object3D[] = [];
  await prepareChest(batch, async (object) => { seen.push(...object.children); });
  assert.deepEqual(seen.map((mesh) => mesh instanceof THREE.InstancedMesh && mesh.castShadow && mesh.receiveShadow && mesh.material), [wood, brass]);
  assert.equal(batch.body.capacity, 0);
  assert.equal(batch.body.meshes.length, 0);
});

test('a supply drop has its shadows set before it is prepared', async () => {
  const mesh = new THREE.Mesh(), model = new THREE.Group().add(mesh);
  let ready = false;
  await prepareDrop(model, async (object) => { ready = object === model && mesh.castShadow && mesh.receiveShadow; });
  assert.ok(ready);
});

test('a failed preparation still lets the model through', async (context) => {
  const logged = context.mock.method(console, 'error', () => {});
  const fail = async (): Promise<void> => { throw new Error('no shader'); };
  await prepareDrop(new THREE.Group(), fail);
  await prepareChest(batchChest(new THREE.Group()), fail);
  assert.equal(logged.mock.callCount(), 2);
});
