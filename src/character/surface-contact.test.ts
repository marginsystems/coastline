import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { minSkinnedLocalY, packSkinSamples } from './surface-contact.ts';

test('minSkinnedLocalY matches SkinnedMesh.getVertexPosition under posed multi-bone skinning', () => {
  const geometry = new THREE.BoxGeometry(0.4, 0.6, 0.3, 2, 3, 2);
  const count = geometry.getAttribute('position').count;
  const indices = new Uint16Array(count * 4);
  const weights = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const t = i / Math.max(1, count - 1);
    indices[i * 4] = 0;
    indices[i * 4 + 1] = 1;
    weights[i * 4] = 1 - t;
    weights[i * 4 + 1] = t;
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));

  const root = new THREE.Group();
  const b0 = new THREE.Bone();
  const b1 = new THREE.Bone();
  b0.position.set(0, 0.2, 0);
  b1.position.set(0, 0.5, 0.1);
  b0.add(b1);

  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  mesh.add(b0);
  mesh.bind(new THREE.Skeleton([b0, b1]));
  root.add(mesh);

  root.position.set(4, 1.5, -3);
  root.rotation.set(0.12, 0.8, -0.05);
  root.scale.setScalar(0.96);
  b0.rotation.set(0.35, -0.2, 0.15);
  b1.rotation.set(-0.4, 0.25, 0.3);
  root.updateMatrixWorld(true);

  const sampleIndices = Array.from({ length: count }, (_, i) => i);
  const packed = packSkinSamples(geometry, sampleIndices);
  const point = new THREE.Vector3();
  let expected = Infinity;
  for (const i of sampleIndices) expected = Math.min(expected, mesh.getVertexPosition(i, point).y);
  const actual = minSkinnedLocalY(mesh, packed, point);
  assert.ok(Math.abs(actual - expected) < 1e-5, `expected ${expected}, got ${actual}`);
});
