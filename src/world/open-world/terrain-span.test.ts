import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { aroundTown, rangeSpan, terrainSpan } from './terrain-span.ts';
import { distantRangeGeometry } from './distant-ranges.ts';

function assertConservative(mesh: THREE.Mesh, camera: THREE.Camera, shadow = false) {
  camera.updateMatrixWorld();
  mesh.updateMatrixWorld();
  const positions = mesh.geometry.getAttribute('position'), index = mesh.geometry.index;
  assert.ok(index);
  const projection = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(projection, camera.coordinateSystem, camera.reversedDepth);
  if (shadow) Reflect.apply(mesh.onBeforeShadow, mesh, [null, mesh, new THREE.Camera(), camera]);
  else Reflect.apply(mesh.onBeforeRender, mesh, [null, null, camera]);
  const { start, count } = mesh.geometry.drawRange;
  assert.equal(start % 3, 0);
  assert.equal(count % 3, 0);
  assert.ok(start + count <= index.count);
  const box = new THREE.Box3(), point = new THREE.Vector3();
  for (let i = 0; i < index.count; i += 3) {
    if (i >= start && i < start + count) continue;
    box.makeEmpty();
    for (let j = 0; j < 3; j++) box.expandByPoint(point.fromBufferAttribute(positions, index.getX(i + j)));
    if (frustum.intersectsBox(box)) assert.fail('Dropped triangle at index ' + i);
  }
  Reflect.apply(shadow ? mesh.onAfterShadow : mesh.onAfterRender, mesh, []);
  assert.equal(mesh.geometry.drawRange.start, 0);
  assert.equal(mesh.geometry.drawRange.count, Infinity);
  return count / index.count;
}

test('the translated range follows the camera around the sea gap without dropping skyline triangles', () => {
  const mesh = new THREE.Mesh(distantRangeGeometry());
  terrainSpan(mesh);
  const camera = new THREE.PerspectiveCamera(55, 1.78, 0.1, 1600);
  mesh.position.set(-832, 0, 415);
  camera.position.set(-835, 12, 420);
  for (const yaw of [0, 0.42, 1.9, -1.9, 3.14, -0.01]) {
    camera.rotation.y = yaw;
    const fraction = assertConservative(mesh, camera);
    if (yaw === 0) assert.ok(fraction > 0.2 && fraction < 0.58);
  }
});

test('the shadow camera selects its own contiguous run and restores the source between passes', () => {
  const pieces = Array.from({ length: 12 }, (_, i) => new THREE.BoxGeometry(4, 7, 4).translate(i * 25 - 135, 0, -60));
  pieces.sort(aroundTown);
  const mesh = new THREE.Mesh(mergeGeometries(pieces));
  const index = mesh.geometry.index;
  const snapshot = index?.array.slice();
  mesh.castShadow = true;
  terrainSpan(mesh, pieces.map(g => g.index?.count ?? 0));
  const camera = new THREE.OrthographicCamera(-30, 30, 24, -24, 0.01, 140);
  camera.position.set(15, 4, 20);
  const fraction = assertConservative(mesh, camera, true);
  assert.ok(fraction > 0 && fraction < 0.5);
  camera.rotation.y = Math.PI;
  assert.equal(assertConservative(mesh, camera, true), 0);
  assert.ok(assertConservative(mesh, new THREE.PerspectiveCamera(100, 1, 0.1, 350)) > 0);
  assert.deepEqual(index?.array, snapshot);
});

test('compressed mountain strips use the camera sides even beyond the far plane and in oblique reflections', () => {
  const strips = [
    new THREE.PlaneGeometry(6, 6).translate(-9000, 260, 0),
    new THREE.PlaneGeometry(6, 6).translate(0, 130, -100),
    new THREE.PlaneGeometry(6, 6).translate(0, 900, -12000),
    new THREE.PlaneGeometry(6, 6).translate(9000, 240, 0),
  ];
  const mesh = new THREE.Mesh(mergeGeometries(strips));
  const index = mesh.geometry.index;
  rangeSpan(mesh, [6, 6, 6, 6]);
  assert.equal(mesh.geometry.index, index);
  const camera = new THREE.PerspectiveCamera(90, 1, 0.3, 1600);
  const check = (yaw: number, start: number, count: number) => {
    camera.rotation.y = yaw;
    camera.updateMatrixWorld();
    Reflect.apply(mesh.onBeforeRender, mesh, [null, null, camera]);
    assert.deepEqual(mesh.geometry.drawRange, { start, count });
    Reflect.apply(mesh.onAfterRender, mesh, []);
    assert.deepEqual(mesh.geometry.drawRange, { start: 0, count: Infinity });
  };
  check(0, 6, 12);
  check(Math.PI / 2, 0, 6);
  check(-Math.PI / 2, 18, 6);
  check(Math.PI, 24, 0);
  camera.position.x = 720;
  check(0, 12, 6);
  const projection = camera.projectionMatrix.elements;
  projection[6] = -1;
  projection[10] = 1;
  projection[14] = -3;
  camera.position.set(0, -2, 0);
  check(0, 6, 12);
});
