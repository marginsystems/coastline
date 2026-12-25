import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { carveBoxes } from './carve-boxes.ts';

function triangles(geometry: THREE.BufferGeometry): THREE.Triangle[] {
  const at = geometry.getAttribute('position');
  return Array.from({ length: at.count / 3 }, (_, i) => new THREE.Triangle(...([0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(at, i * 3 + k)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3])));
}

const area = (geometry: THREE.BufferGeometry): number => triangles(geometry).reduce((sum, triangle) => sum + triangle.getArea(), 0);

test('a doorway cut into a wall removes exactly the doorway and keeps facing and texture', () => {
  const wall = new THREE.PlaneGeometry(10, 6, 3, 2), door = new THREE.Box3(new THREE.Vector3(-1, -3, -0.5), new THREE.Vector3(1, -0.4, 0.5));
  const carved = carveBoxes(wall, [door]), at = carved.getAttribute('position'), uv = carved.getAttribute('uv');
  assert.ok(Math.abs(area(carved) - (60 - 2 * 2.6)) < 1e-4);
  for (const triangle of triangles(carved)) {
    assert.ok(triangle.getNormal(new THREE.Vector3()).z > 0.99);
    assert.ok(!door.containsPoint(triangle.getMidpoint(new THREE.Vector3())));
  }
  for (let i = 0; i < at.count; i++) {
    assert.ok(Math.abs(uv.getX(i) - (at.getX(i) / 10 + 0.5)) < 1e-5);
    assert.ok(Math.abs(uv.getY(i) - (at.getY(i) / 6 + 0.5)) < 1e-5);
  }
});

test('a box that misses leaves every triangle whole', () => {
  const crate = new THREE.BoxGeometry(2, 2, 2), away = new THREE.Box3(new THREE.Vector3(1, -1, -1), new THREE.Vector3(3, 1, 1));
  const carved = carveBoxes(crate, [away]);
  assert.equal(carved.getAttribute('position').count, 36);
  assert.ok(Math.abs(area(carved) - 24) < 1e-6);
});
