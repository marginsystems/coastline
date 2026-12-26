import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { meadowMaterial } from './meadow-ground.ts';

test('open ground never repeats its texture on a square grid', () => {
  const material = meadowMaterial(buildWorld(MALIBU)), { vertexShader, fragmentShader } = THREE.ShaderLib.standard, uniforms: Record<string, THREE.IUniform> = {};
  const shader = { vertexShader, fragmentShader, uniforms };
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  const ground = shader.fragmentShader;
  assert.ok(!/texture2D\(map, vMapUv/.test(ground));
  assert.equal(ground.match(/shuffled\(art, /g)?.length, 4);
  assert.ok(!/textureGrad\(art, (at|turned|patchAt|broad)[ ,]+[^+]*\)/.test(ground.replace(/vec3 shuffled[^}]*}/, '')));
  assert.ok(ground.includes('mapN.xy *= normalScale * (1.0 - meadowDetailGone(sodDx, sodDy));'));
  assert.ok(ground.indexOf('float landNoise(') < ground.indexOf('vec3 meadowGround('));
});
