import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { cladParapets } from './town-tower-details.ts';
import { WALL_WETNESS } from './wall-wetness.ts';

test('tower roofs get wet from the same rain as every other roof', () => {
  const material = new THREE.MeshStandardMaterial();
  cladParapets(new THREE.InstancedMesh(new THREE.BoxGeometry(), material, 1), [], material);
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard, uniforms: Record<string, THREE.IUniform> = {};
  const shader = { vertexShader, fragmentShader, uniforms };
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  assert.equal(shader.uniforms.uWallWet, WALL_WETNESS);
  assert.match(shader.fragmentShader, /vDeckTop > 0\.5\) diffuseColor\.rgb = .*uWallWet/);
  assert.match(shader.fragmentShader, /vDeckTop > 0\.5\) roughnessFactor = .*uWallWet/);
});
