import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { RESIDENCE_FINISH, residenceMaterial, setResidenceNight } from './residence-material.ts';

function compile(material: THREE.MeshStandardMaterial) {
  const { vertexShader, fragmentShader, uniforms } = THREE.ShaderLib.standard;
  const shader = { name: 'residence', vertexShader, fragmentShader, uniforms: THREE.UniformsUtils.clone(uniforms), defines: {} };
  Reflect.apply(material.onBeforeCompile, material, [shader, null]);
  return shader;
}

test('every house material shares one program but keeps its own palette', () => {
  const one = residenceMaterial({ roofs: [0xff0000], accents: [0x00ff00, 0x0000ff] }), two = residenceMaterial({ roofs: [0x123456], accents: [0xffffff] });
  assert.equal(one.customProgramCacheKey(), two.customProgramCacheKey());
  const first = compile(one), second = compile(two);
  assert.equal(first.fragmentShader, second.fragmentShader);
  assert.equal(first.uniforms.uRoofs?.value.length, RESIDENCE_FINISH.palette);
  assert.notDeepEqual(first.uniforms.uRoofs?.value, second.uniforms.uRoofs?.value);
});

test('all hooks land in the standard shader', () => {
  const { vertexShader, fragmentShader } = compile(residenceMaterial({ roofs: [0xffffff], accents: [0xffffff] }));
  for (const part of ['attribute vec4 aSkin', 'vColor = vec4(color * skinCoat']) assert.ok(vertexShader.includes(part), part);
  for (const part of ['skinRoom = homeWindow', 'material.specularColorBlended = mix(', 'reflectedLight.indirectSpecular /=', 'skinLook = skinPattern', 'skinBump(-vViewPosition', 'roughnessFactor = mix(clamp']) assert.ok(fragmentShader.includes(part), part);
});

test('windows light up together when night falls', () => {
  const shader = compile(residenceMaterial({ roofs: [0xffffff], accents: [0xffffff] }));
  setResidenceNight(1);
  assert.equal(shader.uniforms.uResidenceNight?.value, 1);
  setResidenceNight(0);
  assert.equal(shader.uniforms.uResidenceNight?.value, 0);
});
