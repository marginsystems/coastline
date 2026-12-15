import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { loadCharacterAssetsFromDisk } from '../../test/character-rig.ts';
import { createCharacterSurface } from './character-surface.ts';

test('character surface adds micro-fabric normals and adapts clothing roughness and darkening smoothly in rain', async () => {
  const assets = await loadCharacterAssetsFromDisk();
  const owned = new Set<THREE.Material | THREE.Skeleton>();
  const model = assets.instance(owned);
  const surface = createCharacterSurface(model);

  const findMat = (name: string): THREE.MeshStandardMaterial => {
    let found: THREE.MeshStandardMaterial | null = null;
    model.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh && o.material instanceof THREE.MeshStandardMaterial && o.material.name === name) {
        found = o.material;
      }
    });
    assert.ok(found, 'missing material ' + name);
    return found;
  };

  const shirt = findMat('Shirting');
  const denim = findMat('Denim');
  const leather = findMat('Leather');
  const skin = findMat('Complexion');

  assert.ok(shirt.normalMap && denim.normalMap && leather.normalMap, 'clothing and boots should gain micro-normal detail');
  const dryRough = shirt.roughness;
  const dryLum = shirt.color.r + shirt.color.g + shirt.color.b;

  surface.update(1, 0, true);
  assert.ok(shirt.roughness < dryRough - 0.3, `expected wet shirt roughness < ${dryRough - 0.3}, got ${shirt.roughness}`);
  assert.ok(shirt.color.r + shirt.color.g + shirt.color.b < dryLum * 0.85, 'wet fabric should darken realistically');
  assert.ok(leather.roughness < 0.25, 'wet boots should be rain-slicked');
  assert.ok(skin.roughness < 0.4, 'wet skin should pick up rain specular');

  for (let i = 0; i < 180; i++) surface.update(0, 1 / 30);
  assert.ok(surface.wetness < 0.35, 'sheltered character should dry gradually');
  assert.ok(shirt.roughness > 0.6, 'drying shirt should return toward matte roughness');
});
