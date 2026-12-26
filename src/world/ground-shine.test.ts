import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { GROUND_SHINE, groundShineGlsl, matteGround } from './ground-shine.ts';
import { ROAD } from './road-material.ts';

function compiled(material: THREE.Material): string {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard, shader = { uniforms: {}, vertexShader, fragmentShader };
  material.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, null as unknown as THREE.WebGLRenderer);
  return shader.fragmentShader;
}

test('matte ground keeps the material own shader change and dims sun and sky shine once', () => {
  const material = new THREE.MeshStandardMaterial();
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', 'own change');
  };
  const source = compiled(matteGround(material));
  assert.ok(source.includes('own change'));
  assert.equal(source.split('float groundSoaked = 0.0;').length, 2);
  assert.equal(source.split(`reflectedLight.directSpecular *= mix(${GROUND_SHINE.sun.toFixed(2)}, 1.0, groundSoaked);`).length, 2);
  assert.equal(source.split(`reflectedLight.indirectSpecular *= mix(${GROUND_SHINE.sky.toFixed(2)}, 1.0, groundSoaked);`).length, 2);
});

test('matte grounds with different shader changes never share a compiled program', () => {
  const plain = new THREE.MeshStandardMaterial(), changed = new THREE.MeshStandardMaterial();
  const untouched = plain.customProgramCacheKey();
  changed.onBeforeCompile = (shader) => {
    shader.fragmentShader = `${shader.fragmentShader}\n`;
  };
  const keys = [untouched, matteGround(plain).customProgramCacheKey(), matteGround(changed).customProgramCacheKey()];
  assert.equal(new Set(keys).size, keys.length);
});

test('soaked ground gets its full shine back when a wetness is given', () => {
  const source = groundShineGlsl('uPavementWet');
  assert.ok(source.includes('float groundSoaked = smoothstep(0.20, 0.70, uPavementWet);'));
  assert.match(source, /directSpecular \*= mix\([\d.]+, 1\.0, groundSoaked\);/);
  assert.match(source, /indirectSpecular \*= mix\([\d.]+, 1\.0, groundSoaked\);/);
  assert.ok(ROAD.dryWetness < GROUND_SHINE.soaking[0] && GROUND_SHINE.soaking[1] < 1);
});

test('loose ground reflects less sun than paving, and as much when soaked', () => {
  assert.ok(GROUND_SHINE.loose < GROUND_SHINE.sun / 3);
  const paved = groundShineGlsl('wet'), loose = groundShineGlsl('wet', 'loose');
  assert.equal(loose, paved.replace(GROUND_SHINE.sun.toFixed(2), GROUND_SHINE.loose.toFixed(2)));
  assert.notEqual(loose, paved);
  const keys = (['paved', 'loose'] as const).map((kind) => matteGround(new THREE.MeshStandardMaterial(), kind).customProgramCacheKey());
  assert.notEqual(keys[0], keys[1]);
});
