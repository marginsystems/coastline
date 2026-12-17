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

test('steady shadows updates pooled depth material when an instanced mesh gains instanceColor', () => {
  const shadows = createSteadyShadows();
  const group = new THREE.Group();
  const plain = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ color: 0xffffff }), 2);
  const coloured = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ color: 0xffffff }), 2);
  plain.castShadow = true;
  coloured.castShadow = true;
  group.add(plain, coloured);
  shadows.steady(group);
  assert.equal(plain.customDepthMaterial, coloured.customDepthMaterial);
  coloured.setColorAt(0, new THREE.Color(0xff0000));
  shadows.sweep(group);
  assert.ok(coloured.customDepthMaterial instanceof THREE.MeshDepthMaterial);
  assert.notEqual(plain.customDepthMaterial, coloured.customDepthMaterial);
});

test('depth warm-up uses the shadow side that Three renders on the first frame', () => {
  const shadows = createSteadyShadows();
  const geometry = new THREE.BoxGeometry();
  const boots = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial());
  const shirt = new THREE.SkinnedMesh(geometry, new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }));
  assert.equal(shadows.depthFor(boots)?.side, THREE.BackSide);
  assert.equal(shadows.depthFor(shirt)?.side, THREE.DoubleSide);
  boots.material.shadowSide = THREE.FrontSide;
  assert.equal(shadows.depthFor(boots)?.side, THREE.FrontSide);
});
