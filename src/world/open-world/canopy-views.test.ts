import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { limitCanopyShadows } from './canopy-shadows.ts';
import { canopyViews } from './canopy-views.ts';

function setup(withSun = true) {
  const scene = new THREE.Scene(), root = new THREE.Group();
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4);
  const camera = new THREE.OrthographicCamera(-5, 5, 5, -5, 0.1, 30);
  const sun = new THREE.DirectionalLight();
  camera.position.z = 10;
  camera.updateMatrixWorld();
  sun.position.set(20, 0, 10);
  sun.target.position.set(20, 0, 0);
  sun.castShadow = true;
  scene.add(root, sun, sun.target);
  root.add(mesh);
  scene.updateMatrixWorld();
  for (const [i, x] of [-40, 20, 0, 6.25].entries()) {
    mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, 0));
    mesh.setColorAt(i, new THREE.Color(i, 0, 1));
  }
  limitCanopyShadows(mesh, 'palm');
  const before = scene.onBeforeRender, after = scene.onAfterRender;
  const views = canopyViews(scene, [root], withSun ? sun : undefined);
  const start = (needsUpdate: boolean) => {
    const renderer = { shadowMap: { enabled: true, needsUpdate, autoUpdate: false } };
    Reflect.apply(scene.onBeforeRender, scene, [renderer, scene, camera]);
  };
  const end = () => Reflect.apply(scene.onAfterRender, scene, []);
  const data = () => Array.from({ length: mesh.count }, (_, i) =>
    [mesh.instanceMatrix.array[i * 16 + 12], mesh.instanceColor?.getX(i)]);
  return { before, after, scene, root, mesh, camera, views, start, end, data };
}

test('canopy retains offscreen casters and wind reach with original transforms and tints', () => {
  const { start, end, mesh, data, views } = setup();
  const all = data(), transforms = mesh.instanceMatrix.array, colours = mesh.instanceColor?.array;
  start(true);
  assert.deepEqual(data(), [[20, 1], [0, 2], [6.25, 3]]);
  end();
  assert.deepEqual(data(), all);
  assert.equal(mesh.instanceMatrix.array, transforms);
  assert.equal(mesh.instanceColor?.array, colours);
  start(false);
  assert.deepEqual(data(), [[0, 2], [6.25, 3]]);
  end();
  assert.deepEqual(data(), all);
  views.dispose();
});

test('a refresh without a sun still trims to the active camera', () => {
  const { start, end, data, views } = setup(false);
  const all = data();
  start(true);
  assert.deepEqual(data(), [[0, 2], [6.25, 3]]);
  end();
  assert.deepEqual(data(), all);
  views.dispose();
});

test('independent viewpoints recover the source even after an interrupted pass', () => {
  const { before, after, scene, camera, mesh, views, start, data } = setup();
  const all = data();
  start(false);
  assert.equal(mesh.frustumCulled, false);
  camera.position.x = -40;
  camera.updateMatrixWorld();
  start(false);
  assert.deepEqual(data(), [[-40, 0]]);
  views.dispose();
  assert.deepEqual(data(), all);
  assert.equal(scene.onBeforeRender, before);
  assert.equal(scene.onAfterRender, after);
});

test('does not modify hidden vegetation, excluded layers or unregistered instances', () => {
  const { root, mesh, start, end, views } = setup();
  const extra = new THREE.InstancedMesh(mesh.geometry, mesh.material, 1);
  extra.setMatrixAt(0, new THREE.Matrix4().makeTranslation(100, 0, 0));
  root.add(extra);
  root.visible = false;
  start(false);
  assert.equal(mesh.count, 4);
  end();
  root.visible = true;
  mesh.layers.set(3);
  start(false);
  assert.equal(mesh.count, 4);
  assert.equal(extra.count, 1);
  end();
  views.dispose();
});
