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

test('cached relief lights lift dynamic point and spot lights without traversing the scene during renders', () => {
  const landscape = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(1100, 2, 60);
  camera.updateMatrixWorld();

  const observedPointY: number[] = [];
  const observedTargetY: number[] = [];
  const point = new THREE.PointLight(0xffffff, 1, 20);
  point.position.set(1100, 3, -200);
  const spot = new THREE.SpotLight(0xffffff, 1, 40);
  spot.position.set(1100, 4, -200);
  spot.target.position.set(1100, 1, -200);

  const renderer: Pick<THREE.WebGLRenderer, 'render'> = {
    render() {
      const group = new THREE.Group();
      landscape.onBeforeRender({} as THREE.WebGLRenderer, landscape, camera, {} as THREE.BufferGeometry, {} as THREE.Material, group);
      observedPointY.push(point.matrixWorld.elements[13] ?? 0);
      observedTargetY.push(spot.target.matrixWorld.elements[13] ?? 0);
      landscape.onAfterRender({} as THREE.WebGLRenderer, landscape, camera, {} as THREE.BufferGeometry, {} as THREE.Material, group);
    },
  };
  reliefRenderer(renderer, landscape);

  const carrier = new THREE.Group();
  carrier.add(point, spot, spot.target);
  landscape.add(carrier);
  landscape.updateMatrixWorld(true);

  let renderTraverses = 0;
  const origTraverse = landscape.traverse.bind(landscape);
  landscape.traverse = (cb) => {
    renderTraverses += 1;
    origTraverse(cb);
  };

  const expectedLift = reliefAt(1100, -200) - reliefAt(1100, 60);
  for (let i = 0; i < 65; i++) renderer.render(landscape, camera);
  assert.equal(renderTraverses, 0);
  assert.ok(Math.abs((observedPointY[0] ?? 0) - (3 + expectedLift)) < 1e-6);
  assert.ok(Math.abs((observedTargetY[0] ?? 0) - (1 + expectedLift)) < 1e-6);
  assert.ok(Math.abs((point.matrixWorld.elements[13] ?? 0) - 3) < 1e-6);
  assert.ok(Math.abs((spot.target.matrixWorld.elements[13] ?? 0) - 1) < 1e-6);

  landscape.remove(carrier);
  observedPointY.length = 0;
  renderer.render(landscape, camera);
  assert.ok(Math.abs((observedPointY[0] ?? 0) - 3) < 1e-6);
});
