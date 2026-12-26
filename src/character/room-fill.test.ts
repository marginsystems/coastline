import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import * as THREE from 'three';
import { receiveBuildingSun } from '../render/building-sun.ts';
import { createRoomFill, setRoomLight } from './room-fill.ts';

afterEach(() => setRoomLight(null));

test('someone walking into a lit room brightens over several frames and darkens again outside', () => {
  setRoomLight((x) => x < 0 ? 0.8 : 0);
  const fill = createRoomFill(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
  fill.update(1, 0, 0, 1 / 60);
  assert.equal(fill.amount, 0);
  fill.update(-1, 0, 0, 1 / 60);
  assert.ok(fill.amount > 0 && fill.amount < 0.2, `one frame jumped to ${fill.amount}`);
  for (let i = 0; i < 90; i++) fill.update(-1, 0, 0, 1 / 60);
  assert.equal(fill.amount, 0.8);
  fill.update(1, 0, 0, 1 / 60, true);
  assert.equal(fill.amount, 0);
});

test('someone standing still looks for lamps a few times a second, and at once after a step', () => {
  let looks = 0;
  setRoomLight(() => (looks += 1, 1));
  const fill = createRoomFill(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
  for (let i = 0; i < 60; i++) fill.update(0, 0, 0, 1 / 60);
  assert.ok(looks >= 3 && looks <= 6, `${looks} looks in one second`);
  const before = looks;
  fill.update(1, 0, 0, 1 / 60);
  assert.equal(looks, before + 1);
});

test('each person has their own amount and the shader keeps the street light', () => {
  setRoomLight((x) => x);
  const people = [new THREE.MeshStandardMaterial(), new THREE.MeshStandardMaterial()].map((material) => {
    const model = new THREE.Mesh(new THREE.BoxGeometry(), material), fill = createRoomFill(model);
    receiveBuildingSun(model);
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} as Record<string, THREE.IUniform>, defines: {} };
    Reflect.apply(material.onBeforeCompile, material, [shader, null]);
    return { material, fill, shader };
  });
  people.forEach(({ fill }, i) => fill.update(i, 0, 0, 1, true));
  assert.deepEqual(people.map(({ shader }) => shader.uniforms.uRoomFill?.value), [0, 1]);
  assert.equal(people[0]?.material.customProgramCacheKey(), people[1]?.material.customProgramCacheKey());
  for (const { shader } of people) {
    assert.match(shader.fragmentShader, /totalEmissiveRadiance \+= diffuseColor\.rgb \* vec3/);
    assert.match(shader.fragmentShader, /streetFalloff/);
  }
});
