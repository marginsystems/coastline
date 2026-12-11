import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { collectCompileTargets, collectCompileTextures, compileMaterialKey } from './stage.ts';

test('collectCompileTargets deduplicates identical material variants while keeping distinct instanced and transparent meshes', () => {
  const root = new THREE.Group();
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const mapA = new THREE.Texture();
  const opaqueA = new THREE.MeshStandardMaterial({ color: 0x888888, map: mapA });
  const opaqueB = new THREE.MeshStandardMaterial({ color: 0x444444, map: mapA });
  const transparent = new THREE.MeshStandardMaterial({ color: 0x888888, transparent: true });
  const doubleSided = new THREE.MeshStandardMaterial({ color: 0x888888, map: mapA, side: THREE.DoubleSide });
  const emissive = new THREE.MeshStandardMaterial({ color: 0x888888, map: mapA, emissiveMap: mapA });
  const m1 = new THREE.Mesh(geo, opaqueA);
  const m2 = new THREE.Mesh(geo, opaqueB);
  const m3 = new THREE.Mesh(geo, transparent);
  const m4 = new THREE.Mesh(geo, doubleSided);
  const m5 = new THREE.Mesh(geo, emissive);
  const inst = new THREE.InstancedMesh(geo, opaqueA, 2);
  root.add(m1, m2, m3, m4, m5, inst);

  const targets = collectCompileTargets(root);
  assert.equal(targets.length, 5, 'duplicates collapse while transparent, double-sided, emissiveMap, and instanced meshes stay distinct');
  assert.equal(compileMaterialKey(opaqueA, m1), compileMaterialKey(opaqueB, m2));
  assert.notEqual(compileMaterialKey(opaqueA, m1), compileMaterialKey(opaqueA, inst));
  assert.notEqual(compileMaterialKey(opaqueA, m1), compileMaterialKey(transparent, m3));
  assert.notEqual(compileMaterialKey(opaqueA, m1), compileMaterialKey(doubleSided, m4));
  assert.notEqual(compileMaterialKey(opaqueA, m1), compileMaterialKey(emissive, m5));
  const textures = collectCompileTextures(root);
  assert.equal(textures.length, 1, 'shared textures deduplicate cleanly');
  assert.equal(textures[0], mapA);
});
