import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { RENDER } from '../../render/stage.ts';
import { INTERIOR_LOOK, interiorGlass, interiorLamp, limitGlow, interiorSurface, setInteriorNight } from './interior-materials.ts';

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

test('a roof keeps most of the open sky off indoor surfaces by day and changes nothing at night', () => {
  const material = interiorSurface(0xffffff);
  const { fragmentShader } = compile(material);
  const lit = fragmentShader.indexOf('#include <lights_fragment_end>');
  const share = fragmentShader.indexOf(`float intSky = mix(${INTERIOR_LOOK.daylightShare.toFixed(2)}, 1.0, uIntNight);`);
  assert.ok(lit > 0 && share > lit);
  assert.match(fragmentShader, /indirectDiffuse \*= intSky/);
  assert.ok(INTERIOR_LOOK.daylightShare > 0.15 && INTERIOR_LOOK.daylightShare < 0.6);
  material.dispose();
});

test('a lamp close to a wall or its own shade cannot flood the screen with glow', () => {
  const brightest = ({ knee, headroom }: { readonly knee: number; readonly headroom: number }) => {
    const luma = 400, over = luma - knee;
    return luma * (1 - over * over / ((over + headroom) * luma));
  };
  assert.ok(brightest(INTERIOR_LOOK.surfaceGlow) < RENDER.bloomThreshold);
  assert.ok(brightest(INTERIOR_LOOK.lampGlow) < RENDER.bloomThreshold * 2.1);
  for (const material of [interiorSurface(0xffffff), interiorLamp()]) {
    assert.match(compile(material).fragmentShader, /outgoingLight \*= 1\.0 - intOver/);
    material.dispose();
  }
  assert.equal(limitGlow('void main() {}', INTERIOR_LOOK.lampGlow), 'void main() {}');
});
