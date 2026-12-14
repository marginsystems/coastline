import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { reliefAt } from '../../sim/world/relief.ts';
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

test('level ground is left alone and nothing is split twice', () => {
  assert.equal(contourGeometry(slab(0, 900, 200)), null);
  const geometry = slab(1100, 100, 200);
  contourGeometry(geometry);
  const count = geometry.getIndex()?.count;
  assert.equal(contourGeometry(geometry), null);
  assert.equal(geometry.getIndex()?.count, count);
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
