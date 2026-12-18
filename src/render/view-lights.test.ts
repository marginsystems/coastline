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

test('shadow and camera matrices are reused only within one view and shadow samplers still bind per draw', () => {
  const { scene, camera, renderer, state, prepare } = fixture();
  const shadow = [new THREE.Matrix4()];
  const reflected = new THREE.PerspectiveCamera();
  const uploads: unknown[] = [];
  const uniform = (id: string) => ({
    id, size: 1, seq: [],
    setValue(_gl: unknown, value: unknown) { uploads.push(value); },
  });
  const matrices = uniform('directionalShadowMatrix');
  const settings = uniform('directionalLightShadows');
  const projection = uniform('projectionMatrix');
  const inverse = uniform('viewMatrix');
  const sampler = uniform('directionalShadowMap');
  const model = uniform('modelMatrix');
  const texture = new THREE.Texture();
  const transform = new THREE.Matrix4();
  const shadows = [{ shadowBias: 0 }];
  prepare({ seq: [matrices, settings, projection, inverse, sampler, model] });
  for (const view of [camera, reflected, camera]) {
    uploads.length = 0;
    state.render = () => {
      for (let i = 0; i < 2; i++) {
        matrices.setValue(null, shadow);
        settings.setValue(null, shadows);
        projection.setValue(null, view.projectionMatrix);
        inverse.setValue(null, view.matrixWorldInverse);
        sampler.setValue(null, texture);
        model.setValue(null, transform);
      }
    };
    renderer.render(scene, view);
    assert.deepEqual(uploads, [shadow, shadows, view.projectionMatrix, view.matrixWorldInverse, texture, transform, texture, transform]);
  }
});

test('foreign camera matrices and replacement shadow arrays cannot hit the current camera cache', () => {
  const { scene, camera, renderer, state, prepare } = fixture();
  const projection = { id: 'projectionMatrix', setValue(_gl: unknown, _value: THREE.Matrix4) { projections++; } };
  const matrices = { id: 'directionalShadowMatrix', size: 1, setValue(_gl: unknown, _value: THREE.Matrix4[]) { shadows++; } };
  let projections = 0, shadows = 0;
  const foreign = new THREE.Matrix4();
  prepare({ seq: [projection, matrices] });
  state.render = () => {
    projection.setValue(null, camera.projectionMatrix);
    projection.setValue(null, foreign);
    projection.setValue(null, foreign);
    projection.setValue(null, camera.projectionMatrix);
    matrices.setValue(null, [foreign]);
    matrices.setValue(null, [foreign]);
  };
  renderer.render(scene, camera);
  assert.equal(projections, 4);
  assert.equal(shadows, 2);
});
