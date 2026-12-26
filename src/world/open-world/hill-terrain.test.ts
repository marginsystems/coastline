import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { groundShineGlsl } from '../ground-shine.ts';
import { patchHillShader } from './hill-terrain.ts';

test('dry hills dim the low sun like loose ground, once', () => {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard, shader = { uniforms: {}, vertexShader, fragmentShader };
  patchHillShader(shader, new THREE.Texture());
  assert.equal(shader.fragmentShader.split(groundShineGlsl(undefined, 'loose')).length, 2);
  assert.ok(shader.fragmentShader.includes('hillSurface'));
});
