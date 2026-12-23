import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { buildRoomBatches, type BatchedRoom } from './interior-batches.ts';

const capacity = { matte: 4, tile: 1, metal: 1, glass: 1, lamps: 1, fabric: 1, joinery: 1, round: 1, cone: 1, ring: 1, ball: 1, spines: 1, goods: 1 };

test('rooms are built when they come into reach, kept while near, and dropped after', () => {
  let builds = 0;
  const room = (cx: number): BatchedRoom => ({
    cx, cz: 0,
    build: () => { builds += 1; return Array.from({ length: 3 }, () => ({ bucket: 'matte' as const, matrix: new THREE.Matrix4().makeTranslation(cx, 0, 0), color: 0xffffff })); },
  });
  const batches = buildRoomBatches('Test', [room(0), room(6), room(100)], capacity);
  const matte = batches.meshes.find(({ name }) => name === 'Test matte');
  assert.ok(matte);
  assert.equal(builds, 0);
  batches.fill(5, 0, 20);
  assert.equal(builds, 2);
  assert.equal(matte.count, capacity.matte);
  const first = new THREE.Matrix4();
  matte.getMatrixAt(0, first);
  assert.equal(first.elements[12], 6);
  batches.fill(1, 0, 20);
  assert.equal(builds, 2);
  batches.fill(100, 0, 20);
  assert.equal(builds, 3);
  assert.equal(batches.builtRooms(), 1);
  assert.equal(matte.count, 3);
  batches.fill(500, 0, 20);
  assert.equal(matte.visible, false);
  batches.dispose();
});
