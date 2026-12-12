import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createLodFade, patchLodShader } from './lod-fade.ts';

test('only solid classified near detail opts into multisample coverage', () => {
  const fade = createLodFade(30, 140);
  const solid = new THREE.MeshStandardMaterial();
  fade.apply(solid, 'near', true);
  assert.equal(solid.alphaToCoverage, true);
  const transparent = new THREE.MeshStandardMaterial({ transparent: true });
  assert.equal(fade.apply(transparent, 'near', true).alphaToCoverage, false);
  assert.equal(fade.apply(new THREE.MeshStandardMaterial(), 'far', true).alphaToCoverage, false);
  assert.equal(fade.apply(new THREE.MeshStandardMaterial(), 'near').alphaToCoverage, false);
});

test('detail alpha follows sample coverage with a binary fallback and leaves paired fades intact', () => {
  const standard = THREE.ShaderLib.standard;
  const source = () => ({ uniforms: {}, vertexShader: standard.vertexShader, fragmentShader: standard.fragmentShader });
  const fade = createLodFade(30, 140);
  const near = source(), far = source();
  patchLodShader(near, 'near', fade, true, { value: 4 });
  patchLodShader(far, 'far', fade);
  assert.match(near.fragmentShader, /if \(uLodSamples > 1\.0\)/);
  assert.match(near.fragmentShader, /gl_FragColor\.a = lodCoverage/);
  assert.match(near.fragmentShader, /else if \(lodPattern >= vLodWeight\) discard/);
  assert.doesNotMatch(far.fragmentShader, /lodCoverage/);
  assert.match(far.fragmentShader, /!= \(uLodSide > 0\.5\)/);
});
