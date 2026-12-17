import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { cacheViewLights } from './view-lights.ts';

function fixture() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  const light = { intensity: 1 };
  const lights = [light];
  const calls: number[] = [];
  const entry = {
    id: 'pointLights', seq: [],
    setValue(_gl: unknown, values: typeof lights, _textures: unknown) {
      assert.equal(this, entry);
      calls.push(values[0]?.intensity ?? 0);
    },
  };
  const draw = () => entry.setValue(null, lights, null);
  const state = { render: () => { draw(); draw(); } };
  const renderer = { xr: { isPresenting: false }, render(_root: THREE.Object3D, _view: THREE.Camera) { state.render(); } };
  const prepare = cacheViewLights(renderer, scene);
  prepare({ seq: [entry] });
  prepare({ seq: [entry] });
  return { scene, camera, renderer, prepare, state, entry, calls, light, draw };
}

test('each program uploads its lights once per camera draw, even when light objects are reused', () => {
  const { scene, camera, renderer, light, calls, entry, state, draw, prepare } = fixture();
  renderer.render(scene, camera);
  light.intensity = 4;
  renderer.render(scene, new THREE.PerspectiveCamera());
  light.intensity = 2;
  renderer.render(scene, camera);
  assert.deepEqual(calls, [1, 4, 2]);
  const perMaterial = { id: 'diffuse', seq: [], setValue() { calls.push(3); } };
  prepare({ seq: [perMaterial] });
  state.render = () => {
    draw();
    entry.setValue(null, [{ intensity: 8 }], null);
    draw();
    perMaterial.setValue();
    perMaterial.setValue();
  };
  renderer.render(scene, camera);
  assert.deepEqual(calls.slice(3), [2, 8, 2, 3, 3]);
});

test('nested renders invalidate the parent and other scenes, XR and multi-camera draws bypass reuse', () => {
  const { scene, camera, state, draw, calls, renderer } = fixture();
  renderer.render(new THREE.Scene(), camera);
  renderer.render(scene, new THREE.ArrayCamera());
  renderer.xr.isPresenting = true;
  renderer.render(scene, camera);
  renderer.xr.isPresenting = false;
  assert.equal(calls.length, 6);
  const inner = state.render;
  state.render = () => {
    draw();
    state.render = inner;
    renderer.render(scene, camera);
    draw();
    throw new Error('interrupted');
  };
  assert.throws(() => renderer.render(scene, camera), /interrupted/);
  assert.equal(calls.length, 9);
  draw();
  draw();
  assert.equal(calls.length, 11);
});
