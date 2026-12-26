import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { SEA_LIFT_GLSL } from '../ocean.ts';
import { buildWakes, wakeMaterial, wakeMesh, WAKE } from './boat-wake.ts';

test('the wake rides the same waves as the sea and takes the light of the scene', () => {
  const material = wakeMaterial({ value: 0 }), { vertexShader, fragmentShader } = THREE.ShaderLib.lambert, uniforms: Record<string, THREE.IUniform> = {}, shader = { uniforms, vertexShader, fragmentShader };
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  assert.ok(shader.vertexShader.includes(SEA_LIFT_GLSL));
  assert.ok(shader.vertexShader.includes('+ seaLift(vWakeAt, vWakeAt.y - aShore, uWakeTime)'));
  assert.ok(shader.fragmentShader.includes('texture2D(uSeaMap, vWakeAt /'));
  assert.ok(shader.fragmentShader.includes('#include <lights_fragment_begin>'));
  material.dispose();
});

test('the wake starts under the bow and trails behind the boat', () => {
  const geometry = wakeMesh();
  geometry.computeBoundingBox();
  assert.ok(geometry.boundingBox);
  assert.ok(Math.abs(geometry.boundingBox.max.z - WAKE.ahead) < 1e-4);
  assert.ok(Math.abs(geometry.boundingBox.min.z - (WAKE.ahead - WAKE.length)) < 1e-4);
  const position = geometry.getAttribute('position'), uv = geometry.getAttribute('uv');
  for (let i = 0; i < position.count; i++) assert.ok(Math.abs((WAKE.ahead - position.getZ(i)) / WAKE.length - uv.getY(i)) < 1e-4);
  geometry.dispose();
});

test('each wake remembers its own stretch of shore', () => {
  const wakes = buildWakes(3);
  wakes.place(new THREE.Matrix4(), 601);
  wakes.place(new THREE.Matrix4(), 643);
  assert.equal(wakes.mesh.count, 2);
  assert.deepEqual([...wakes.mesh.geometry.getAttribute('aShore').array], [601, 643, 0]);
  wakes.dispose();
});
