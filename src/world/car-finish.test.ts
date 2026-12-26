import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { receiveBuildingSun } from '../render/building-sun.ts';
import { vehicleFacadeFallback } from '../render/street-reflections.ts';
import { carFinish, finishTexture } from './car-finish.ts';

function compiled(material: THREE.MeshStandardMaterial) {
  const { vertexShader, fragmentShader } = THREE.ShaderLib.physical;
  const uniforms: Record<string, THREE.IUniform> = {};
  const shader = { vertexShader, fragmentShader, uniforms };
  material.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  return shader;
}

function sampleCar() {
  const paint = new THREE.MeshPhysicalMaterial({ name: 'Paint', color: 0xa41118, roughness: 0.26, clearcoat: 0.78 });
  const glass = new THREE.MeshPhysicalMaterial({ name: 'Glass', transparent: true, opacity: 0.6 });
  const trim = new THREE.MeshStandardMaterial({ name: 'Trim' });
  const maps = { value: new THREE.DataArrayTexture() };
  const finish = carFinish([paint, glass, trim], maps);
  return { paint, glass, trim, finish, maps };
}

test('the clearcoat uses filtered linear data at shallow angles', () => {
  const map = finishTexture(new Uint8Array(8), 1);
  assert.equal(map.image.depth, 2);
  assert.throws(() => finishTexture(new Uint8Array(4), 1), /dimensions/);
  assert.equal(map.colorSpace, THREE.NoColorSpace);
  assert.equal(map.flipY, false);
  assert.equal(map.minFilter, THREE.LinearMipmapLinearFilter);
  assert.equal(map.generateMipmaps, true);
  assert.equal(map.anisotropy, 16);
  assert.equal(map.wrapS, THREE.RepeatWrapping);
  assert.equal(map.wrapT, THREE.RepeatWrapping);
});

test('paint and glass share the water film while keeping distinct materials and lighting hooks', () => {
  const { paint, glass, trim, maps, finish } = sampleCar();
  const group = new THREE.Group();
  for (const material of [paint, glass]) {
    vehicleFacadeFallback(material, { value: 1 }, { value: 1 });
    group.add(new THREE.Mesh(new THREE.BoxGeometry(), material));
  }
  receiveBuildingSun(group);
  const body = compiled(paint);
  const window = compiled(glass);
  assert.notEqual(paint.customProgramCacheKey(), glass.customProgramCacheKey());
  assert.equal(body.uniforms.uFilm, window.uniforms.uFilm);
  assert.equal(body.uniforms.uCarFinish, maps);
  assert.equal(window.uniforms.uCarFinish, maps);
  assert.equal(window.uniforms.uIntact, undefined);
  assert.equal(body.fragmentShader.match(/uniform highp sampler2DArray uCarFinish/g)?.length, 1);
  assert.equal(compiled(trim).uniforms.uFilm, undefined);
  assert.match(body.fragmentShader, /#define METALLIC_FINISH/);
  assert.doesNotMatch(window.fragmentShader, /#define METALLIC_FINISH/);
  for (const shader of [body, window]) {
    assert.match(shader.vertexShader, /vPanelPoint = position/);
    assert.match(shader.fragmentShader, /clearcoatNormal = normalize\(clearcoatNormal \+ surfaceTilt\)/);
    assert.match(shader.fragmentShader, /localReflection\(p, ray/);
    assert.match(shader.fragmentShader, /buildingSunVisibility\(vBuildingSunWorld/);
    assert.match(shader.fragmentShader, /sampleStreetProbes\(vBuildingSunWorld/);
    assert.match(shader.fragmentShader, /sampleNeonVolume\(neonSampleAt/);
  }
  finish.update(1, 10, 2);
  assert.equal(paint.color.getHex(), 0xa41118);
  assert.equal(paint.roughness, 0.26);
  assert.equal(glass.opacity, 0.6);
});

test('beads collect over time, linger under cover and clear more quickly at speed', () => {
  const parked = sampleCar();
  const moving = sampleCar();
  const a = compiled(parked.paint).uniforms.uFilm;
  const b = compiled(moving.paint).uniforms.uFilm;
  assert.ok(a && b);
  assert.equal(a.value, 0);
  parked.finish.update(1, 0, 1);
  assert.ok(a.value > 0.5 && a.value < 1);
  assert.equal(b.value, 0);
  for (let i = 0; i < 60; i++) moving.finish.update(1, 0, 1 / 60);
  assert.ok(Math.abs(a.value - b.value) < 1e-6);
  const wet = a.value;
  parked.finish.update(0, 0, 1);
  moving.finish.update(0, 30, 1);
  assert.ok(a.value < wet && a.value > b.value && b.value > 0);
  parked.finish.update(0, 0, 60);
  assert.equal(a.value, 0);
});

test('wrecking the car strips the wet coat until repair', () => {
  const { paint, finish } = sampleCar();
  const { uFilm, uIntact } = compiled(paint).uniforms;
  assert.ok(uFilm && uIntact);
  finish.update(1, 0, 1);
  finish.setWrecked(true);
  finish.update(1, 0, 1);
  assert.equal(uIntact.value, 0);
  assert.equal(uFilm.value, 0);
  finish.setWrecked(false);
  finish.update(1, 0, 1);
  assert.equal(uIntact.value, 1);
  assert.ok(uFilm.value > 0);
});
