import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
const element = (): object => ({ style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, setAttribute: () => undefined });
Object.assign(globalThis, { document: { createElement: element, createElementNS: element }, self: globalThis });
process.on('unhandledRejection', () => undefined);
Object.assign(console, { warn: () => undefined });
const { shadowDistance } = await import('./canopy-shadows.ts');
const { buildYardLife, nearestPieces, YARD_LOOK, yardCoat, yardPatches } = await import('./yard-life.ts');

const world = buildWorld(MALIBU), { yards } = world.scenery, life = buildYardLife(yards, world.houseLots);
const meshes = life.pieces.children.filter((child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh);

test('only yard pieces near the viewer are drawn, and moving on swaps them', () => {
  const [first] = yards, far = yards.find((piece) => first && Math.hypot(piece.x - first.x, piece.z - first.z) > 900);
  assert.ok(first && far);
  const seen = [first, far].map(({ x, z }) => {
    life.update(x, z);
    return meshes.map((mesh) => {
      const at = new THREE.Matrix4(), kind = mesh.name.replace('Back yard ', '');
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, at);
        const spot = new THREE.Vector3().setFromMatrixPosition(at), reach = Object.entries(YARD_LOOK.reach).find(([name]) => name === kind)?.[1] ?? 0;
        assert.ok(Math.hypot(spot.x - x, spot.z - z) < reach, `${kind} drawn at ${spot.x}, ${spot.z}`);
      }
      return mesh.count;
    });
  });
  for (const counts of seen) assert.ok(counts.reduce((sum, count) => sum + count, 0) > 5);
});

test('pieces are ordered for the shadow camera and coloured from their own palette', () => {
  const [first] = yards;
  assert.ok(first);
  const near = nearestPieces(yards, first.x, first.z, 100);
  assert.equal(near[0], first);
  const keys = near.map(({ x, z }) => shadowDistance(x - first.x, 0, z - first.z));
  assert.deepEqual(keys, [...keys].sort((a, b) => a - b));
  for (const piece of near) assert.ok(YARD_LOOK.coats[piece.kind].some((coat) => coat === yardCoat(piece)));
});

test('ground under yard pieces faces up and lies under the middle of the piece', () => {
  for (const piece of yards.slice(0, 400)) for (const { corners } of yardPatches(piece)) {
    let area = 0;
    for (const [i, [x, z]] of corners.entries()) {
      const [nextX, nextZ] = corners[(i + 1) % corners.length] ?? [x, z];
      area += nextX * z - x * nextZ;
      assert.ok((nextX - piece.x) * (z - piece.z) - (x - piece.x) * (nextZ - piece.z) > 0, `${piece.kind} at ${piece.x}, ${piece.z}`);
    }
    assert.ok(area > 0.5, `${piece.kind} ${area}`);
  }
  for (const mesh of life.ground) assert.ok(mesh.geometry.getAttribute('position').count > 300, mesh.name);
});
