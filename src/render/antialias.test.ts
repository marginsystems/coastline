import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ShaderMaterial } from 'three';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { SMAABlendShader } from 'three/examples/jsm/shaders/SMAAShader.js';
import { configureMorphologyPass, guardSmaaBlendShader, morphologyInsertIndex, supportedSamples } from './antialias.ts';

test('morphologyInsertIndex always places SMAA strictly after OutputPass so it receives sRGB input', () => {
  const scene = new Pass();
  const lens = new Pass();
  const output = new Pass();
  const fxaa = new Pass();
  const passes = [scene, lens, output, fxaa];
  const insertAt = morphologyInsertIndex(passes, output);
  assert.equal(insertAt, 3);
  assert.ok(insertAt > passes.indexOf(output));
  assert.throws(() => morphologyInsertIndex([scene, lens], output), /OutputPass/);
});

test('guardSmaaBlendShader clamps every gamma power base and configureMorphologyPass enables clear', () => {
  const patched = guardSmaaBlendShader(SMAABlendShader.fragmentShader);
  assert.equal(guardSmaaBlendShader(patched), patched);
  assert.match(patched, /pow\(max\(C\.xyz, vec3\(0\.000001\)\), vec3\(2\.2\)\)/);
  assert.match(patched, /pow\(max\(Cop\.xyz, vec3\(0\.000001\)\), vec3\(2\.2\)\)/);
  assert.match(patched, /pow\(max\(mixed\.xyz, vec3\(0\.000001\)\), vec3\(1\.0 \/ 2\.2\)\)/);
  assert.equal(new RegExp('po' + 'w\\(\\s*(?!max\\()').test(patched), false);
  assert.throws(() => guardSmaaBlendShader('void main() {}'), /smaa blend/);

  const blend = new ShaderMaterial({ fragmentShader: SMAABlendShader.fragmentShader });
  const fakePass = { clear: false, _materialBlend: blend };
  configureMorphologyPass(fakePass);
  assert.equal(fakePass.clear, true);
  assert.equal(blend.fragmentShader, patched);
  blend.dispose();
});

test('supportedSamples selects the highest count up to requested', () => {
  assert.equal(supportedSamples(4, [0, 2, 4, 8]), 4);
  assert.equal(supportedSamples(4, [0, 2]), 2);
  assert.equal(supportedSamples(4, []), 0);
});
