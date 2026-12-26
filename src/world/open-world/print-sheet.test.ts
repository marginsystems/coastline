import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { sheetGeometry } from './print-sheet.ts';

function facing(geometry: THREE.BufferGeometry): THREE.Vector3 {
  const at = geometry.getAttribute('position'), index = geometry.getIndex();
  assert.ok(index);
  const [a, b, c] = [0, 1, 2].map((i) => new THREE.Vector3().fromBufferAttribute(at, index.getX(i)));
  assert.ok(a && b && c);
  return new THREE.Triangle(a, b, c).getNormal(new THREE.Vector3());
}

test('prints face the way they are lit, on a wall and on the floor', () => {
  for (const flat of [false, true]) for (const yaw of [0, Math.PI / 2, Math.PI]) {
    const geometry = sheetGeometry([100, 50], 1, [{ rect: [0, 0, 40, 20], at: [3, 1, 2], width: 2, yaw, flat }]);
    const normal = new THREE.Vector3().fromBufferAttribute(geometry.getAttribute('normal'), 0);
    assert.ok(facing(geometry).distanceTo(normal) < 1e-6);
    const size = new THREE.Box3().setFromBufferAttribute(geometry.getAttribute('position') as THREE.BufferAttribute).getSize(new THREE.Vector3());
    assert.ok(Math.abs(Math.max(size.x, size.z) - 2) < 1e-6);
    assert.ok(Math.abs((flat ? Math.min(size.x, size.z) : size.y) - 1) < 1e-6);
  }
});
