import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { RELIEF_HILLS, reliefAt } from '../../sim/world/relief.ts';
import { bowUnder, byContour, celled, CONTOUR, contourGeometry } from './contour.ts';

const slab = (x: number, z: number, size: number): THREE.BufferGeometry => new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2).translate(x, 0, z);

function area(geometry: THREE.BufferGeometry): number {
  const index = geometry.getIndex(), position = geometry.getAttribute('position');
  assert.ok(index);
  const triangle = new THREE.Triangle();
  let total = 0;
  for (let i = 0; i < index.count; i += 3) {
    triangle.setFromAttributeAndIndices(position, index.getX(i), index.getX(i + 1), index.getX(i + 2));
    total += triangle.getArea();
  }
  return total;
}

test('a wide slab on a hill is split until its edges follow the land', () => {
  const geometry = slab(1100, 100, 200), spans = contourGeometry(geometry);
  assert.ok(spans && spans.length === 2);
  assert.equal(spans.reduce((sum, span) => sum + span, 0), geometry.getIndex()?.count);
  assert.ok(Math.abs(area(geometry) - 40000) < 0.5);
  const index = geometry.getIndex(), position = geometry.getAttribute('position');
  assert.ok(index);
  for (let i = 0; i < index.count; i += 3) for (let k = 0; k < 3; k++) {
    const a = index.getX(i + k), b = index.getX(i + (k + 1) % 3);
    const ax = position.getX(a), az = position.getZ(a), bx = position.getX(b), bz = position.getZ(b);
    if (Math.hypot(bx - ax, bz - az) <= CONTOUR.shortest) continue;
    assert.ok(Math.abs(reliefAt((ax + bx) / 2, (az + bz) / 2) - (reliefAt(ax, az) + reliefAt(bx, bz)) / 2) <= CONTOUR.tolerance);
  }
});

test('a long strip that starts, ends and has its middle on level ground still follows the hill it crosses', () => {
  const x = 1274, from = -2600, to = 560, wide = 6;
  for (const z of [from, (from + to) / 2, to]) assert.equal(reliefAt(x, z), 0);
  assert.ok(reliefAt(x, -270) > 10);
  const geometry = new THREE.PlaneGeometry(wide, to - from).rotateX(-Math.PI / 2).translate(x + wide / 2, 0, (from + to) / 2);
  assert.ok(contourGeometry(geometry));
  const index = geometry.getIndex(), position = geometry.getAttribute('position');
  assert.ok(index);
  let worst = 0;
  for (let i = 0; i < index.count; i++) {
    const a = index.getX(i), b = index.getX(i % 3 === 2 ? i - 2 : i + 1);
    const ax = position.getX(a), az = position.getZ(a), bx = position.getX(b), bz = position.getZ(b);
    for (const along of [0.25, 0.5, 0.75]) {
      const drawn = reliefAt(ax, az) + (reliefAt(bx, bz) - reliefAt(ax, az)) * along;
      worst = Math.max(worst, Math.abs(drawn - reliefAt(ax + (bx - ax) * along, az + (bz - az) * along)));
    }
  }
  assert.ok(worst < 0.03, `the strip leaves the hill by ${worst} m`);
});

test('level ground is left alone and nothing is split twice', () => {
  assert.equal(contourGeometry(slab(0, 900, 200)), null);
  const geometry = slab(1100, 100, 200);
  contourGeometry(geometry);
  const count = geometry.getIndex()?.count;
  assert.equal(contourGeometry(geometry), null);
  assert.equal(geometry.getIndex()?.count, count);
});

test('scaled edges at every hill crest split at the measured midpoint error', () => {
  for (const { x, z } of RELIEF_HILLS) {
    const place = new THREE.Matrix4().makeScale(2, 1, 2).setPosition(x, 0, z);
    for (const [u, v] of [[1, 0], [0, 1], [1, 1]] as const) {
      const edge = new THREE.BufferGeometry();
      edge.setAttribute('position', new THREE.Float32BufferAttribute([-u, 0, -v, u, 0, v, -u, 1, -v], 3));
      const a = reliefAt(x - 2 * u, z - 2 * v), b = reliefAt(x + 2 * u, z + 2 * v);
      const error = Math.abs(reliefAt(x, z) - (a + (b - a) / 2));
      assert.ok(error > 1e-8);
      assert.equal(contourGeometry(edge.clone(), place, error + 1e-8), null);
      assert.ok(contourGeometry(edge, place, error - 1e-8));
    }
  }
});

test('coarse tolerance still subdivides long edges on raised ground', () => {
  assert.ok(contourGeometry(slab(-40, -90, CONTOUR.longest + 1), null, 100));
});

test('material groups still cover the whole grown slab', () => {
  const geometry = slab(1100, 100, 200);
  geometry.addGroup(0, 3, 0);
  geometry.addGroup(3, 3, 1);
  contourGeometry(geometry);
  const [one, two] = geometry.groups;
  assert.ok(one && two);
  assert.equal(one.start + one.count, two.start);
  assert.equal(two.start + two.count, geometry.getIndex()?.count);
});

test('unchanged triangles around a split keep their order, spans and draw range', () => {
  for (const indexed of [true, false]) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 0, 1, 0, 0, 0, 0, 1,
      1100, 0, 100, 1300, 0, 100, 1100, 0, 300,
      1000, 0, 800, 1200, 0, 800, 1000, 0, 1000,
    ], 3));
    const order = indexed ? [2, 0, 1, 4, 5, 3, 8, 6, 7] : [0, 1, 2, 3, 4, 5, 6, 7, 8];
    if (indexed) geometry.setIndex(order);
    geometry.addGroup(0, 6, 0);
    geometry.addGroup(6, 3, 1);
    geometry.setDrawRange(3, 3);
    const spans = contourGeometry(geometry);
    const indices = geometry.getIndex();
    assert.ok(spans && indices && indices.count > order.length);
    assert.deepEqual(spans, [3, indices.count - 6, 3]);
    assert.deepEqual(Array.from(indices.array.slice(0, 3)), order.slice(0, 3));
    assert.deepEqual(Array.from(indices.array.slice(-3)), order.slice(-3));
    assert.equal(geometry.groups[1]?.start, indices.count - 3);
    assert.deepEqual(geometry.drawRange, { start: 3, count: indices.count - 6 });
  }
});

test('only wide items over curved land get more cells', () => {
  const small = { x: 1100, z: 100, yaw: 0, width: 1, depth: 1 }, wide = { x: 1100, z: 180, yaw: 0.3, width: 60, depth: 60 };
  assert.ok(bowUnder(wide) > bowUnder(small));
  const tiers = byContour([small, wide], (item) => item);
  assert.deepEqual(tiers.map(({ items }) => items.length), [1, 1]);
  assert.ok((tiers[0]?.cells ?? 9) < (tiers[1]?.cells ?? 0));
});

test('celling a surface keeps its outline', () => {
  const source = new THREE.PlaneGeometry(4, 2), fine = celled(source, 3);
  fine.computeBoundingBox();
  assert.equal(fine.getAttribute('position').count, 2 * 9 * 3);
  assert.ok(fine.boundingBox?.getSize(new THREE.Vector3()).equals(new THREE.Vector3(4, 2, 0)));
  assert.equal(celled(source, 1), source);
});
