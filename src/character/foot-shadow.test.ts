import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { loadCharacterAssetsFromDisk } from '../../test/character-rig.ts';
import { createFootPlanter } from './foot-plant.ts';
import { createFootShadow } from './foot-shadow.ts';

test('the contact shadows of the body and both boots turn with the character', async () => {
  const model = (await loadCharacterAssetsFromDisk()).instance();
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  root.add(model);
  const shadows = createFootShadow(scene, root, new THREE.Texture());
  const feet = createFootPlanter(model);
  assert.equal(scene.children.length, 3);
  for (const yaw of [1.26, -0.55]) {
    shadows.update(true, feet, yaw);
    for (const mesh of scene.children) assert.equal(mesh.rotation.y, yaw);
  }
  shadows.dispose();
  assert.equal(scene.children.length, 0);
});
