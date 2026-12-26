import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { meadowMaterial } from './lush-grass.ts';

test('open ground never repeats its texture on a square grid', () => {
  const material = meadowMaterial(buildWorld(MALIBU)), { vertexShader, fragmentShader } = THREE.ShaderLib.standard, uniforms: Record<string, THREE.IUniform> = {};
  const shader = { vertexShader, fragmentShader, uniforms };
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  const ground = shader.fragmentShader;
  assert.ok(!/texture(2D|Grad)\(map, /.test(ground));
  assert.equal(ground.match(/shuffled\(map, /g)?.length, 4);
  for (const layer of ['sod', 'scatter']) assert.match(ground, new RegExp(`${layer} = mix\\(shuffled\\(map, .*, ${layer}, detailGone\\);`));
  assert.ok(ground.includes('mapN.xy *= normalScale * (1.0 - detailGone);'));
  assert.ok(ground.indexOf('float landNoise(') < ground.indexOf('shuffled(map, '));
});
