import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import * as THREE from 'three';
import { addEncounterSamples } from './boot-samples.ts';
import { modelLoader } from './world/model-loader.ts';
import { collectCompileTargets, collectShadowTargets, shapeKey } from './render/stage-compile.ts';

const SHADING = ['type', 'side', 'vertexColors', 'transparent', 'depthWrite', 'flatShading', 'clearcoat', 'map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'] as const;
const look = (material: THREE.Material, mesh: THREE.Mesh): string =>
  [shapeKey(mesh), ...SHADING.map((key) => { const value: unknown = Reflect.get(material, key); return value instanceof THREE.Texture ? 'texture' : String(value ?? ''); })].join();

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
