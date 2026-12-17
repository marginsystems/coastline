import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { clipDriverDoorGeometry } from './door-clip.ts';

test('clipDriverDoorGeometry splits straddling triangles cleanly along exact plane seams', () => {
  const geo = new THREE.BoxGeometry(1.8, 1.0, 4.0, 1, 1, 1);
  geo.translate(0, 0.7, 0);
  const bounds = {
    side: 0.55,
    sill: 0.3,
    roof: 1.15,
    rear: -0.4,
    front: 0.7,
    hingeX: 0.85,
    hingeZ: 0.7,
  };
  const { door, rest } = clipDriverDoorGeometry(geo, bounds);
  assert.ok(door);
  assert.ok(rest);
  const doorPos = door.getAttribute('position');
  assert.ok(doorPos.count >= 6);
  for (let i = 0; i < doorPos.count; i++) {
    assert.ok(doorPos.getX(i) >= bounds.side - 1e-4);
    assert.ok(doorPos.getY(i) >= bounds.sill - 1e-4 && doorPos.getY(i) <= bounds.roof + 1e-4);
    assert.ok(doorPos.getZ(i) >= bounds.rear - 1e-4 && doorPos.getZ(i) <= bounds.front + 1e-4);
  }
  const restPos = rest.getAttribute('position');
  assert.ok(restPos.count > 0);
});
