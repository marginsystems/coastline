import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { castScreen } from './cast-screen.ts';
import { wallFittings } from './facade-fittings.ts';
import type { AddPart } from './town-architecture.ts';

test('relief geometry stays inside its reserved panel with non-degenerate outward faces', () => {
  const shape = castScreen();
  const points = shape.getAttribute('position'), normals = shape.getAttribute('normal');
  assert.equal(points.count, shape.getAttribute('color').count);
  assert.ok(points.count < 3600);
  const normal = new THREE.Vector3();
  for (let i = 0; i < points.count; i++) {
    const vertex = new THREE.Vector3().fromBufferAttribute(points, i);
    normal.fromBufferAttribute(normals, i);
    assert.ok(Math.abs(normal.length() - 1) < 0.00001);
    assert.ok(Math.max(...vertex.toArray().map(Math.abs)) <= 0.5);
    if (Math.abs(normal.z) < 0.00001) assert.ok(vertex.x * normal.x + vertex.y * normal.y > 0);
    else assert.ok(normal.z > 0);
  }
  shape.dispose();
});

test('cast panels fit open upper bays and leave doors, glass and occupied walls alone', () => {
  function placements(cover: boolean) {
    const parts: Parameters<AddPart>[] = [];
    const add: AddPart = (...part) => { parts.push(part); };
    const layout = wallFittings(30, 12, 3, add, add);
    layout.add('glass', -9, 6, 0, [2, 2, 0.12], 0xffffff);
    if (cover) layout.add('wall', 0, 6, 0, [30, 12, 0.2], 0xffffff);
    layout.finish(0.32);
    return parts.filter(p => p[0] === 'relief');
  }
  const panels = placements(false);
  assert.deepEqual(panels, placements(false));
  assert.ok(panels.length >= 2 && panels.length <= 6);
  assert.deepEqual(placements(true), []);
  for (const [, x, y, z, [w, h, d]] of panels) {
    assert.ok(y - h / 2 > 4.5 && y + h / 2 < 12);
    assert.ok(Math.abs(x) - w / 2 > 1.5 && Math.abs(x) + w / 2 < 15);
    assert.ok(Math.abs(x + 9) - w / 2 > 1);
    assert.equal(z, d / 2);
  }
});
