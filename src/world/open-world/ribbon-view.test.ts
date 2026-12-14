import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ribbonView } from './ribbon-view.ts';

const STRIP = { triangles: 224, positions: [-100, 0, 100], end: 50 } as const;

function batch(at: readonly number[] = STRIP.positions) {
  const geometry = new THREE.BufferGeometry();
  const coordinates: number[] = [], indices: number[] = [];
  for (const x of at) {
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
  const view = geometry.index;
  assert.ok(view);
  assert.notEqual(view, index);
  assert.equal(geometry.drawRange.count, STRIP.triangles * 3);
  assert.equal(view.getX(0), 3);
  end();
  assert.equal(geometry.index, index);
  assert.equal(geometry.drawRange.count, Infinity);
  begin(-100, -1);
  assert.equal(view.getX(0), 0);
  begin(100);
  assert.equal(view.getX(0), 6);
  assert.equal(geometry.index, view);
  restore();
  assert.equal(geometry.index, index);
  assert.equal(index.version, 0);
  mesh.position.x = 20;
  mesh.updateMatrixWorld();
  begin(0);
  assert.equal(geometry.drawRange.count, 0);
  end();
  begin(24.95);
  assert.equal(view.getX(0), 3);
  end();
  assert.equal(geometry.index, index);
  assert.equal(index.array, source);
});

test('a still view uploads nothing and a changed view uploads from the first changed range', () => {
  const { mesh, geometry, begin, end } = batch();
  assert.ok(ribbonView(mesh));
  begin(0);
  const view = geometry.index;
  assert.ok(view);
  end();
  view.clearUpdateRanges();
  const settled = view.version;
  begin(0);
  assert.equal(view.version, settled);
  end();
  begin(100);
  assert.ok(view.version > settled);
  assert.deepEqual(view.updateRanges, [{ start: 0, count: STRIP.triangles * 3 }]);
  end();
});

test('moving a few metres draws every visible range without another upload, and going further repacks', () => {
  const { mesh, geometry, begin, end } = batch([-40, 0, 12, 40]);
  assert.ok(ribbonView(mesh));
  const drawn = () => {
    const { index, drawRange } = geometry;
    assert.ok(index);
    return new Set(Array.from({ length: Math.min(drawRange.count, index.count) / 3 }, (_, i) => Math.floor(index.getX(i * 3) / 3)));
  };
  begin(0);
  const view = geometry.index;
  assert.ok(view);
  assert.deepEqual([...drawn()], [1, 2]);
  end();
  const settled = view.version;
  for (const x of [3, 9, 12, 4, 0]) {
    begin(x);
    assert.deepEqual([...drawn()], [1, 2]);
    end();
  }
  assert.equal(view.version, settled);
  begin(38);
  assert.ok(drawn().has(3));
  assert.ok(view.version > settled);
  end();
  begin(-40);
  assert.deepEqual([...drawn()], [0]);
  end();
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
