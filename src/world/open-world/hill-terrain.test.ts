import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { groundShineGlsl } from '../ground-shine.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { patchHillShader } from './hill-terrain.ts';
import { MEADOW_GLSL } from './meadow-ground.ts';

const world = buildWorld(MALIBU);

test('dry hills dim the low sun like loose ground, once', () => {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard, shader = { uniforms: {}, vertexShader, fragmentShader };
  patchHillShader(shader, new THREE.Texture(), world);
  assert.equal(shader.fragmentShader.split(groundShineGlsl(undefined, 'loose')).length, 2);
  assert.ok(shader.fragmentShader.includes('hillSurface'));
});

test('the foot of a hill wears the same ground as the plain it stands on', () => {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard, uniforms: Record<string, THREE.IUniform> = {}, shader = { uniforms, vertexShader, fragmentShader };
  patchHillShader(shader, new THREE.Texture(), world);
  assert.equal(shader.fragmentShader.split(MEADOW_GLSL).length, 2);
  assert.match(shader.fragmentShader, /if \(hillFoot > 0\.0\) diffuseColor\.rgb = mix\(diffuseColor\.rgb, meadowGround\(uMeadowArt/);
  for (const name of ['uMeadowArt', 'uMeadowTint', 'uOpenLand', 'uOpenLandFrame']) assert.ok(uniforms[name], name);
});
