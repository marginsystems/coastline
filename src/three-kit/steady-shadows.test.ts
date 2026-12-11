import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createSteadyShadows, depthKey } from './steady-shadows.ts';

test('steady shadows shares one depth material across matching opaque casters and skips alpha-tested meshes', () => {
  const shadows = createSteadyShadows();
  const group = new THREE.Group();
  const a = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ color: 0xffffff }));
  const b = new THREE.Mesh(new THREE.SphereGeometry(), new THREE.MeshStandardMaterial({ color: 0x333333 }));
  const leaf = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshStandardMaterial({ alphaTest: 0.5 }));
  a.castShadow = true;
  b.castShadow = true;
  leaf.castShadow = true;
  group.add(a, b, leaf);
  shadows.steady(group);
  assert.ok(a.customDepthMaterial instanceof THREE.MeshDepthMaterial);
  assert.equal(a.customDepthMaterial, b.customDepthMaterial);
  assert.equal(leaf.customDepthMaterial, undefined);
  assert.equal(depthKey(leaf), null);
});
