import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { addEncounterSamples } from './boot-samples.ts';
import { collectCompileTargets, collectShadowTargets, compileMaterialKey } from './render/stage-compile.ts';

test('boot covers the deferred supply chute material and morph layout', async (t) => {
  const bytes = await readFile(new URL('../public/models/supply_drop.glb', import.meta.url));
  const drop = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '');
  const lines = drop.scene.getObjectByName('Chute_Lines');
  assert.ok(lines instanceof THREE.Mesh);
  lines.receiveShadow = true;
  const samples = new THREE.Group();
  t.after(addEncounterSamples(samples, { weapons: new Map() }));
  const key = compileMaterialKey(lines.material, lines);
  const sample = collectCompileTargets(samples).find((mesh) =>
    !Array.isArray(mesh.material) && compileMaterialKey(mesh.material, mesh) === key);
  assert.ok(sample);
  assert.ok(collectShadowTargets(samples).some(({ mesh }) => mesh === sample));
  assert.equal(sample.geometry.morphAttributes.normal?.length, lines.geometry.morphAttributes.normal?.length);
});
