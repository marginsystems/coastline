import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILD_GRID } from '../../sim/building.ts';
import { createBuildPieceMaterial, createBuildTimberMaps, makeFramedBuildGeometry } from './build-materials.ts';

test('makeFramedBuildGeometry preserves exact BUILD_GRID dimensions while adding framed timber detail', () => {
  const wall = makeFramedBuildGeometry('wall');
  const wallBox = wall.boundingBox;
  assert.ok(wallBox);
  assert.ok(Math.abs((wallBox.max.x - wallBox.min.x) - BUILD_GRID.cell) < 1e-4);
  assert.ok(Math.abs((wallBox.max.y - wallBox.min.y) - BUILD_GRID.height) < 1e-4);
  assert.ok(Math.abs((wallBox.max.z - wallBox.min.z) - BUILD_GRID.thickness) < 1e-4);
  assert.ok(Math.abs(wallBox.min.y) < 1e-4);
  assert.ok(wall.getAttribute('position').count > 24, 'framed wall includes perimeter studs beyond a plain box');

  const floor = makeFramedBuildGeometry('floor');
  const floorBox = floor.boundingBox;
  assert.ok(floorBox);
  assert.ok(Math.abs((floorBox.max.x - floorBox.min.x) - BUILD_GRID.cell) < 1e-4);
  assert.ok(Math.abs((floorBox.max.y - floorBox.min.y) - BUILD_GRID.thickness) < 1e-4);
  assert.ok(Math.abs((floorBox.max.z - floorBox.min.z) - BUILD_GRID.cell) < 1e-4);

  const ramp = makeFramedBuildGeometry('ramp');
  const rampBox = ramp.boundingBox;
  assert.ok(rampBox);
  assert.ok(Math.abs((rampBox.max.x - rampBox.min.x) - BUILD_GRID.cell) < 1e-4);
  assert.ok(Math.abs(rampBox.max.y - BUILD_GRID.height) < 1e-4, `expected ramp top edge at ${BUILD_GRID.height}, got ${rampBox.max.y}`);
  const rampPos = ramp.getAttribute('position');
  let maxAboveSlope = -Infinity;
  for (let i = 0; i < rampPos.count; i++) {
    const vy = rampPos.getY(i);
    const vz = rampPos.getZ(i);
    const slopeY = BUILD_GRID.height * (vz / BUILD_GRID.cell + 0.5);
    maxAboveSlope = Math.max(maxAboveSlope, vy - slopeY);
  }
  const halfRise = BUILD_GRID.height / (2 * BUILD_GRID.stairCount);
  assert.ok(Math.abs(maxAboveSlope - halfRise) < 1e-4, `treads straddle the slope by half a rise, got ${maxAboveSlope}`);
  assert.ok(rampPos.count >= BUILD_GRID.stairCount * 24);

  wall.dispose();
  floor.dispose();
  ramp.dispose();
});

test('createBuildTimberMaps and createBuildPieceMaterial degrade safely in headless Node without DOM', () => {
  const maps = createBuildTimberMaps();
  assert.equal(maps, null);
  const mat = createBuildPieceMaterial(maps);
  assert.equal(mat.map, null);
  mat.dispose();
});
