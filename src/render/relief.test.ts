import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { reliefAt } from '../../sim/world/relief.ts';
import { BELOW_GROUND, liftAt, reliefRenderer, reliefState, RELIEF_GLSL, seenFrom } from './relief.ts';

function harness() {
  const landscape = new THREE.Scene(), seen: { sign: number; eye: number; lift: number }[] = [];
  const renderer: Pick<THREE.WebGLRenderer, 'render'> = { render: () => { seen.push({ ...reliefState, lift: liftAt(1100, -200) }); } };
  reliefRenderer(renderer, landscape);
  return { landscape, renderer, seen };
}

test('the landscape is drawn relative to the ground under the camera and overlays stay flat', () => {
  const { landscape, renderer, seen } = harness(), camera = new THREE.PerspectiveCamera();
  camera.position.set(1100, 2, 60);
  renderer.render(landscape, camera);
  renderer.render(new THREE.Scene(), camera);
  assert.equal(seen[0]?.sign, 1);
  assert.equal(seen[0]?.eye, reliefAt(1100, 60));
  assert.ok(Math.abs((seen[0]?.lift ?? 0) - (reliefAt(1100, -200) - reliefAt(1100, 60))) < 1e-9);
  assert.equal(seen[1]?.sign, 0);
  assert.equal(seen[1]?.lift, 0);
});

test('the mirrored camera sees the hills upside down', () => {
  const { landscape, renderer, seen } = harness(), mirror = new THREE.PerspectiveCamera();
  mirror.userData[BELOW_GROUND] = true;
  renderer.render(landscape, mirror);
  assert.equal(seen[0]?.sign, -1);
});

test('after a frame the HUD can place markers on the hills', () => {
  const { landscape, renderer } = harness(), camera = new THREE.PerspectiveCamera();
  camera.position.set(1100, 2, 60);
  renderer.render(landscape, camera);
  assert.equal(seenFrom(new THREE.Vector3(1100, 1, -200)).y, 1 + reliefAt(1100, -200) - reliefAt(1100, 60));
});

test('an object hidden below the flat view is still drawn when a hill lifts it', () => {
  const { landscape, renderer } = harness(), camera = new THREE.PerspectiveCamera(20, 1, 0.1, 2000);
  camera.position.set(1100, 2, 400);
  camera.updateMatrixWorld();
  renderer.render(landscape, camera);
  const lift = liftAt(1120, 180), frustum = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const bottom = 2 - Math.tan(THREE.MathUtils.degToRad(10)) * 220;
  assert.ok(lift > 4);
  assert.ok(frustum.intersectsSphere(new THREE.Sphere(new THREE.Vector3(1120, bottom - lift / 2, 180), 0.5)));
});

test('the shader carries every hill', () => {
  assert.ok(RELIEF_GLSL.split('reliefHill(at').length > 8);
});
