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

test('clipping keeps every vertex attribute, so vertex-coloured paint survives on both the door and the body', () => {
  const geo = new THREE.BoxGeometry(1.8, 1.0, 4.0, 2, 2, 4).toNonIndexed();
  geo.translate(0, 0.7, 0);
  const pos = geo.getAttribute('position');
  const colour = new Float32Array(pos.count * 3);
  const second = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    colour.set([0.9, 0.5 + 0.1 * pos.getZ(i), 0.2], i * 3);
    second.set([pos.getX(i), pos.getZ(i)], i * 2);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
  geo.setAttribute('uv1', new THREE.Float32BufferAttribute(second, 2));
  const bounds = { side: 0.55, sill: 0.3, roof: 1.15, rear: -0.4, front: 0.7, hingeX: 0.85, hingeZ: 0.7 };
  const { door, rest } = clipDriverDoorGeometry(geo, bounds);
  assert.ok(door && rest);
  for (const part of [door, rest]) {
    assert.deepEqual(Object.keys(part.attributes).sort(), Object.keys(geo.attributes).sort());
    const p = part.getAttribute('position');
    const c = part.getAttribute('color');
    const n = part.getAttribute('normal');
    const u1 = part.getAttribute('uv1');
    for (let i = 0; i < p.count; i++) {
      assert.ok(Math.abs(c.getX(i) - 0.9) < 1e-5 && Math.abs(c.getZ(i) - 0.2) < 1e-5);
      assert.ok(Math.abs(c.getY(i) - (0.5 + 0.1 * p.getZ(i))) < 1e-4);
      assert.ok(Math.abs(u1.getX(i) - p.getX(i)) < 1e-4 && Math.abs(u1.getY(i) - p.getZ(i)) < 1e-4);
      assert.ok(Math.abs(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)) - 1) < 1e-4);
    }
  }
});
