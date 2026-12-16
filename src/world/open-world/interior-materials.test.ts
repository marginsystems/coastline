import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { interiorGlass, interiorLamp, interiorSurface, setInteriorNight } from './interior-materials.ts';

function compile(material: THREE.MeshStandardMaterial) {
  const { vertexShader, fragmentShader, uniforms } = THREE.ShaderLib.standard;
  const shader = { name: 'interior', vertexShader, fragmentShader, uniforms: THREE.UniformsUtils.clone(uniforms), defines: {} };
  Reflect.apply(material.onBeforeCompile, material, [shader, null]);
  return shader;
}

test('interiorSurface sets skipBuildingSun and compiles lightmass shader hooks safely in Node', () => {
  const warm = interiorSurface(0xffffff, 0.84, 0.04);
  const cool = interiorSurface(0xffffff, 0.84, 0.04, undefined, undefined, 'industrial');
  assert.equal(warm.userData.skipBuildingSun, true);
  assert.equal(cool.userData.skipBuildingSun, true);
  assert.equal(warm.customProgramCacheKey(), cool.customProgramCacheKey());

  const compiled = compile(warm);
  for (const part of ['varying vec3 vIntWorld', 'vIntNorm = normalize']) {
    assert.ok(compiled.vertexShader.includes(part), part);
  }
  for (const part of ['uIntLightmass', 'uIntNight', 'intSampleLightmass', 'intMicroDetail', 'totalEmissiveRadiance += diffuseColor.rgb * intLm']) {
    assert.ok(compiled.fragmentShader.includes(part), part);
  }
  assert.equal(compiled.uniforms.uIntCool?.value, 0);
  assert.equal(compile(cool).uniforms.uIntCool?.value, 1);
  setInteriorNight(0.85);
  assert.equal(compiled.uniforms.uIntNight?.value, 0.85);
  setInteriorNight(0);
  assert.equal(compiled.uniforms.uIntNight?.value, 0);

  const defaultGlass = interiorGlass();
  const doubleGlass = interiorGlass(0x9ab4b8, 0.2, THREE.DoubleSide);
  assert.equal(defaultGlass.userData.skipBuildingSun, true);
  assert.equal(defaultGlass.side, THREE.FrontSide);
  assert.equal(doubleGlass.side, THREE.DoubleSide);
  assert.equal(interiorLamp().userData.skipBuildingSun, true);
  defaultGlass.dispose();
  doubleGlass.dispose();
  warm.dispose();
  cool.dispose();
});
