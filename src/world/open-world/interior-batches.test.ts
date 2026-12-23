import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { buildRoomBatches, followGround, ROOM_SPLIT, standingOf, type BatchedRoom, type RoomBox } from './interior-batches.ts';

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

function slab(x: number, z: number, width: number, depth: number, yaw = 0, bucket: RoomBox['bucket'] = 'tile'): RoomBox {
  return { bucket, color: 0x112233, matrix: new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(width, 0.1, depth)).setPosition(x, 1, z) };
}

test('a wide floor on a hill is laid in smaller pieces that cover the same area', () => {
  const pieces = followGround([slab(-225, -331, 20, 18, 0.4)]);
  assert.ok(pieces.length > 1);
  const areas = pieces.map(({ matrix }) => standingOf(matrix));
  assert.ok(Math.abs(areas.reduce((sum, { width, depth }) => sum + width * depth, 0) - 360) < 0.01);
  for (const { width, depth, yaw } of areas) assert.ok(width <= ROOM_SPLIT.longest && depth <= ROOM_SPLIT.longest && Math.abs(yaw - 0.4) < 1e-6);
  assert.ok(Math.abs(areas.reduce((sum, { x }) => sum + x, 0) / areas.length + 225) < 1e-6);
  assert.ok(pieces.every(({ matrix, color }) => matrix.elements[13] === 1 && color === 0x112233));
});

test('small pieces, glass and flat ground are left alone', () => {
  for (const box of [slab(-225, -331, 2, 2), slab(-225, -331, 20, 18, 0, 'glass'), slab(9000, 9000, 40, 40)]) assert.deepEqual(followGround([box]), [box]);
});
