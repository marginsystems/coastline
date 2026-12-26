import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { ROAD } from '../road-material.ts';
import { wearMaterial } from './town-pavement.ts';

test('road repairs carry the grain of the asphalt and lose the same shine when dry', () => {
  const wetness = { value: 0 }, material = wearMaterial(new THREE.Texture(), wetness);
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard, uniforms: Record<string, THREE.IUniform> = {}, shader = { uniforms, vertexShader, fragmentShader };
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  assert.equal(uniforms['uWearWet'], wetness);
  assert.ok(uniforms['uWearGrain']?.value instanceof THREE.Texture);
  assert.ok(shader.fragmentShader.includes('diffuseColor.rgb *= texture2D(uWearGrain, vWearAt).rgb * uWearTint;'));
  assert.ok(shader.fragmentShader.includes(`mix(${ROAD.dryGlint}, 1.0, clamp(uWearWet`));
  assert.ok(shader.fragmentShader.includes('reflectedLight.indirectSpecular *= wearGlint;'));
  assert.ok(shader.vertexShader.includes('#include <project_vertex>'));
  material.dispose();
});
