import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { EMPTY_DRAWS, isEmptyDraw, skipEmptyDraws } from './empty-draws.ts';

type Batch = THREE.InstancedMesh<THREE.BufferGeometry, THREE.Material>;

function setup() {
  const drawn: THREE.Object3D[] = [];
  const renderer: Pick<THREE.WebGLRenderer, 'renderBufferDirect'> = {
    renderBufferDirect(_camera, _scene, _geometry, _material, object) {
      assert.equal(this, renderer);
      drawn.push(object);
    },
  };
  skipEmptyDraws(renderer);
  const camera = new THREE.PerspectiveCamera(), scene = new THREE.Scene();
  const draw = (mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>, from: THREE.Camera = camera, material = mesh.material): number => {
    drawn.length = 0;
    Reflect.apply(renderer.renderBufferDirect, renderer, [from, scene, mesh.geometry, material, mesh, null]);
    return drawn.length;
  };
  const frames = (mesh: Batch, count: number): number => Array.from({ length: count }, () => draw(mesh)).reduce((sum, n) => sum + n, 0);
  return { draw, frames };
}

const batch = (count: number): Batch => {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 3);
  mesh.count = count;
  return mesh;
};

test('an empty batch is prepared at once, then left out, and draws as soon as it has an instance', () => {
  const { draw, frames } = setup();
  const mesh = batch(0);
  assert.equal(draw(mesh), 1);
  assert.ok(frames(mesh, EMPTY_DRAWS.preparedEvery) <= 1);
  mesh.count = 1;
  assert.deepEqual([draw(mesh), draw(mesh)], [1, 1]);
});

test('empty batches are prepared again in turn, so a change of lights reaches their shaders before their first instance', () => {
  const { draw, frames } = setup();
  const meshes = Array.from({ length: EMPTY_DRAWS.preparedEvery * 2 }, () => batch(0));
  for (const mesh of meshes) draw(mesh);
  const perFrame = Array.from({ length: EMPTY_DRAWS.preparedEvery }, () => meshes.reduce((sum, mesh) => sum + draw(mesh), 0));
  assert.deepEqual(new Set(perFrame), new Set([2]));
  for (const mesh of meshes) assert.equal(frames(mesh, EMPTY_DRAWS.preparedEvery * 3), 3);
});

test('every camera, shadow material and new material version is prepared at once', () => {
  const { draw } = setup();
  const others = [batch(0), batch(0)], sun = new THREE.OrthographicCamera(), depth = new THREE.MeshDepthMaterial();
  for (const mesh of others) assert.equal(draw(mesh), 1);
  for (const mesh of others) assert.equal(draw(mesh, sun, depth), 1);
  for (const mesh of others) {
    mesh.material.needsUpdate = true;
    assert.equal(draw(mesh), 1);
  }
});

test('plain meshes and filled instanced geometry always draw', () => {
  const { draw } = setup();
  const plain = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const strands = new THREE.Mesh(new THREE.InstancedBufferGeometry(), new THREE.MeshBasicMaterial());
  assert.equal(isEmptyDraw(plain.geometry, plain), false);
  assert.equal(isEmptyDraw(strands.geometry, strands), false);
  assert.deepEqual([draw(plain), draw(plain), draw(strands), draw(strands)], [1, 1, 1, 1]);
  strands.geometry.instanceCount = 0;
  assert.equal(isEmptyDraw(strands.geometry, strands), true);
  assert.equal(draw(strands), 1);
});
