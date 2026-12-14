import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { HOUSE_STYLES } from '../../../sim/world/neighborhoods.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
const element = (): object => ({ style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, setAttribute: () => undefined });
Object.assign(globalThis, { document: { createElement: element, createElementNS: element }, self: globalThis });
process.on('unhandledRejection', () => undefined);
Object.assign(console, { warn: () => undefined });
const { buildResidences } = await import('./residences.ts');

const world = buildWorld(MALIBU), residences = buildResidences(world);

test('every lot gets exactly one drawn house, standing where the collision walls are', () => {
  const pose = new THREE.Matrix4(), spots = new Set<string>();
  for (const mesh of residences.houses.children) {
    assert.ok(mesh instanceof THREE.InstancedMesh);
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, pose);
      spots.add(`${(pose.elements[12] ?? 0).toFixed(1)},${(pose.elements[14] ?? 0).toFixed(1)}`);
    }
  }
  assert.equal(spots.size, world.houseLots.length);
  for (const { x, z } of world.houseLots) assert.ok(spots.has(`${Math.fround(x).toFixed(1)},${Math.fround(z).toFixed(1)}`));
  assert.ok(residences.houses.children.length <= HOUSE_STYLES.length * 2);
});

test('lawns, drives and pools all face the sky', () => {
  assert.equal(residences.yards.children.length, 3);
  for (const mesh of residences.yards.children) {
    assert.ok(mesh instanceof THREE.Mesh && mesh.geometry instanceof THREE.BufferGeometry);
    const position = mesh.geometry.getAttribute('position'), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < position.count; i += 3) {
      a.fromBufferAttribute(position, i);
      b.fromBufferAttribute(position, i + 1).sub(a);
      c.fromBufferAttribute(position, i + 2).sub(a);
      assert.ok(b.cross(c).y > 0, mesh.name);
    }
  }
});
