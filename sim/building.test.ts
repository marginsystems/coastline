import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BUILD_GRID,
  computeBuildPreview,
  createBuildState,
  damageBuildPiece,
  findBuildPieceInFront,
  formatBuildPiecePrompt,
  isBuildPlacementClear,
  placeBuildPiece,
  rampPieceSurfaceY,
} from './building.ts';
import { createWorld } from './world.ts';

test('building grid places walls, walkable ramps, and floors and breaks cleanly under hammer hits', () => {
  const world = createWorld();
  const state = createBuildState();

  const wallPrev = computeBuildPreview('wall', 0, 0, 220, 0, 0, world, state);
  assert.equal(wallPrev.valid, true);
  const wall = placeBuildPiece(state, wallPrev, 1);
  assert.ok(wall);

  const dup = computeBuildPreview('wall', 0, 0, 220, 0, 0, world, state);
  assert.equal(dup.valid, false);

  const fence = computeBuildPreview('ramp', 10, 0, 220, 0, 0, world, state);
  assert.equal(fence.valid, false, 'a ramp cannot occupy the sidewalk fence');
  const rampPrev = computeBuildPreview('ramp', 4, 0, 220, 0, 0, world, state);
  const ramp = placeBuildPiece(state, rampPrev, 1);
  assert.ok(ramp);
  const midY = rampPieceSurfaceY(ramp, ramp.x, ramp.z);
  assert.ok(midY !== null && Math.abs(midY - (ramp.y + BUILD_GRID.height * 0.5)) < 0.05);

  const frontWall = findBuildPieceInFront(
    state,
    { x: wall.x, y: wall.y + BUILD_GRID.hammerEyeHeight, z: wall.z - 0.8 },
    { x: 0, y: 0, z: 1 },
    BUILD_GRID.hammerReach,
  );
  assert.equal(frontWall?.id, wall.id);
  const obliqueWall = findBuildPieceInFront(
    state,
    { x: wall.x + BUILD_GRID.cell * 0.44, y: wall.y + BUILD_GRID.hammerEyeHeight, z: wall.z + BUILD_GRID.cell * 0.5 - 1.2 },
    { x: 0, y: 0, z: 1 },
    BUILD_GRID.hammerReach,
  );
  assert.equal(obliqueWall?.id, wall.id, 'aiming directly at the outer edge of a wall must target it via exact raycast');
  assert.equal(formatBuildPiecePrompt(wall), 'Wall · 150/150 HP · [RMB] Harvest (+15 Wood)');

  assert.equal(damageBuildPiece(state, wall.id, BUILD_GRID.hammerDamage, world), false);
  assert.equal(formatBuildPiecePrompt(wall), 'Wall · 95/150 HP · [RMB] Harvest (+15 Wood)');
  assert.equal(damageBuildPiece(state, wall.id, BUILD_GRID.hammerDamage, world), false);
  assert.equal(damageBuildPiece(state, wall.id, BUILD_GRID.hammerDamage, world), true);
  assert.equal(state.pieces.length, 1);
});

test('1x1 wall boxes allow all four faces, reject shared-edge double walls, and block criss-crossed ramps in the same cell', () => {
  const world = createWorld();
  const state = createBuildState();
  const cellX = 0;
  const cellZ = Math.round(220 / BUILD_GRID.cell) * BUILD_GRID.cell;
  const gy = world.groundAt(cellX, cellZ);

  for (let rot = 0; rot < 4; rot++) {
    const yaw = rot * Math.PI * 0.5;
    assert.equal(isBuildPlacementClear('wall', cellX, gy, cellZ, yaw, world, state), true, `wall face ${rot} must be clear`);
    const placed = placeBuildPiece(state, { kind: 'wall', x: cellX, y: gy, z: cellZ, yaw, valid: true }, 1);
    assert.ok(placed);
  }
  assert.equal(state.pieces.length, 4, 'all 4 walls of a 1x1 box fit on one cell');

  const neighborZ = cellZ + BUILD_GRID.cell;
  assert.equal(
    isBuildPlacementClear('wall', cellX, gy, neighborZ, Math.PI, world, state),
    false,
    'adjacent cell wall facing back onto an already-built shared edge is rejected',
  );

  const rampCellZ = cellZ + BUILD_GRID.cell * 2;
  const rgy = world.groundAt(cellX, rampCellZ);
  assert.equal(isBuildPlacementClear('ramp', cellX, rgy, rampCellZ, 0, world, state), true);
  assert.ok(placeBuildPiece(state, { kind: 'ramp', x: cellX, y: rgy, z: rampCellZ, yaw: 0, valid: true }, 1));
  assert.equal(
    isBuildPlacementClear('ramp', cellX, rgy, rampCellZ, Math.PI * 0.5, world, state),
    false,
    'rotated ramp cannot criss-cross an existing ramp in the same cell',
  );
});

test('building from beside the starting coupe clears its nose for both stairs and floors', () => {
  const world = createWorld();
  const car = { car: { x: -2.7, z: 220, yaw: Math.PI }, hp: 100, air: { y: 0 } };
  const state = createBuildState();
  for (const kind of ['ramp', 'floor'] as const) {
    const preview = computeBuildPreview(kind, -4.38, 0, 220.57, Math.PI, 0, world, state, [car]);
    assert.ok(preview.valid);
    assert.ok(preview.z < car.car.z - 4);
    const second = { ...car, car: { x: preview.x, z: preview.z, yaw: 0 } };
    assert.equal(computeBuildPreview(kind, -4.38, 0, 220.57, Math.PI, 0, world, state, [car, second]).valid, false);
  }
});
