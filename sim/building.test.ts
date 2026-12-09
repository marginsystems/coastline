import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILD_GRID, computeBuildPreview, createBuildState, damageBuildPiece, placeBuildPiece, rampPieceSurfaceY } from './building.ts';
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

  const rampPrev = computeBuildPreview('ramp', 10, 0, 220, 0, 0, world, state);
  const ramp = placeBuildPiece(state, rampPrev, 1);
  assert.ok(ramp);
  const midY = rampPieceSurfaceY(ramp, ramp.x, ramp.z);
  assert.ok(midY !== null && Math.abs(midY - (ramp.y + BUILD_GRID.height * 0.5)) < 0.05);

  assert.equal(damageBuildPiece(state, wall.id, BUILD_GRID.hammerDamage), false);
  assert.equal(damageBuildPiece(state, wall.id, BUILD_GRID.hammerDamage), false);
  assert.equal(damageBuildPiece(state, wall.id, BUILD_GRID.hammerDamage), true);
  assert.equal(state.pieces.length, 1);
});
