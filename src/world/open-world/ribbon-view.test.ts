import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ribbonView } from './ribbon-view.ts';

const STRIP = { triangles: 224, positions: [-100, 0, 100], end: 50 } as const;

function batch() {
  const geometry = new THREE.BufferGeometry();
  const coordinates: number[] = [], indices: number[] = [];
  for (const x of STRIP.positions) {
    const base = coordinates.length / 3;
    coordinates.push(x - 1, -1, 0, x + 1, -1, 0, x, 1, 0);
    for (let i = 0; i < STRIP.triangles; i++) indices.push(base, base + 1, base + 2);
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(coordinates, 3));
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  const camera = new THREE.OrthographicCamera(-4, 4, 4, -4, 0.1, STRIP.end);
  function begin(x: number, sign = 1) {
    camera.position.set(x, 0, sign * 10);
    camera.lookAt(x, 0, 0);
    camera.updateMatrixWorld();
    Reflect.apply(mesh.onBeforeRender, mesh, [{}, {}, camera, geometry, mesh.material, null]);
  }
  function end() {
    Reflect.apply(mesh.onAfterRender, mesh, [{}, {}, camera, geometry, mesh.material, null]);
  }
  return { mesh, geometry, begin, end };
}

test('pavement ranges reuse one index per draw, including reverse, shifted and interrupted views', () => {
  const { mesh, geometry, begin, end } = batch();
  const index = geometry.index;
  assert.ok(index);
  const source = index.array;
  const restore = ribbonView(mesh);
  assert.ok(restore);
  begin(0);
  const scratch = index.array;
  assert.notEqual(scratch, source);
  assert.equal(geometry.drawRange.count, STRIP.triangles * 3);
  assert.equal(index.getX(0), 3);
  end();
  assert.equal(index.array, source);
  assert.equal(geometry.drawRange.count, Infinity);
  begin(-100, -1);
  assert.equal(index.getX(0), 0);
  begin(100);
  assert.equal(index.getX(0), 6);
  assert.equal(geometry.index, index);
  assert.equal(index.array, scratch);
  restore();
  assert.equal(index.array, source);
  assert.equal(index.updateRanges.length, 0);
  mesh.position.x = 20;
  mesh.updateMatrixWorld();
  begin(0);
  assert.equal(geometry.drawRange.count, 0);
  end();
  begin(24.95);
  assert.equal(index.getX(0), 3);
  end();
  assert.equal(index.array, source);
});

test('skip shadow casters, custom ranges and grouped or unindexed geometry', () => {
  const { mesh, geometry } = batch();
  mesh.castShadow = true;
  assert.equal(ribbonView(mesh), undefined);
  mesh.castShadow = false;
  geometry.setDrawRange(0, 3);
  assert.equal(ribbonView(mesh), undefined);
  geometry.setDrawRange(0, Infinity);
  geometry.addGroup(0, 3);
  assert.equal(ribbonView(mesh), undefined);
  geometry.clearGroups();
  geometry.setIndex(null);
  assert.equal(ribbonView(mesh), undefined);
});
