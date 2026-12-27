import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import * as THREE from 'three';
import { loadCharacterAssetsFromDisk } from '../test/character-rig.ts';
import { CharacterRig } from './character/character-view.ts';
import { applyPatrolUniform } from './world/open-world/emergency.ts';
import { addCharacterSamples, addEncounterSamples } from './boot-samples.ts';
import { modelLoader } from './world/model-loader.ts';
import { collectCompileTargets, collectShadowTargets, shapeKey } from './render/stage-compile.ts';

const SHADING = ['type', 'side', 'vertexColors', 'transparent', 'depthWrite', 'flatShading', 'clearcoat', 'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'] as const;
const look = (material: THREE.Material, mesh: THREE.Mesh): string =>
  [shapeKey(mesh), ...SHADING.map((key) => { const value: unknown = Reflect.get(material, key); return value instanceof THREE.Texture ? 'texture' : String(value ?? ''); })].join();

test('warmup uses the same shader variants as the active player and patrol rigs', async (t) => {
  const assets = await loadCharacterAssetsFromDisk();
  const scene = new THREE.Scene(), samples = new THREE.Group();
  const owned = new Set<THREE.Material | THREE.Skeleton>();
  t.after(() => { for (const resource of owned) resource.dispose(); });
  addCharacterSamples(samples, assets, owned);
  assert.equal(samples.children.length, 2);
  const variants = (root: THREE.Object3D) => {
    const keys = new Set<string>();
    root.traverse((mesh) => {
      if (mesh instanceof THREE.SkinnedMesh && mesh.material instanceof THREE.MeshStandardMaterial) {
        keys.add(look(mesh.material, mesh) + mesh.material.customProgramCacheKey());
      }
    });
    assert.ok(keys.size > 0);
    return keys;
  };
  const rig = new CharacterRig(assets, scene);
  t.after(() => rig.dispose(scene));
  for (const [index, sample] of samples.children.entries()) {
    if (index === 1) applyPatrolUniform(rig.root);
    assert.deepEqual(variants(sample), variants(rig.root));
  }
});

test('boot covers the deferred supply chute material and morph layout', async (t) => {
  const bytes = await readFile(new URL('../public/models/supply_drop.glb', import.meta.url));
  const drop = await modelLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  const lines = drop.scene.getObjectByName('Chute_Lines');
  assert.ok(lines instanceof THREE.Mesh);
  lines.receiveShadow = true;
  const samples = new THREE.Group();
  t.after(addEncounterSamples(samples, { weapons: new Map() }));
  assert.ok(lines.material instanceof THREE.Material);
  const wanted = look(lines.material, lines);
  const sample = collectCompileTargets(samples).find((mesh) =>
    !Array.isArray(mesh.material) && look(mesh.material, mesh) === wanted);
  assert.ok(sample);
  assert.ok(collectShadowTargets(samples).some(({ mesh }) => mesh === sample));
  assert.equal(sample.geometry.morphAttributes.normal?.length, lines.geometry.morphAttributes.normal?.length);
});
