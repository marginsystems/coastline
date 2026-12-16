import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { COMBAT_IND, computeDamageBearing, keepClearOf, projectWaypoint } from './combat-indicators.ts';

test('computeDamageBearing returns signed screen-relative angles for ahead, right, left, and behind', () => {
  const ahead = computeDamageBearing(0, 0, 0, 0, 10);
  assert.ok(Math.abs(ahead) < 1e-6);

  const right = computeDamageBearing(0, 0, 0, -10, 0);
  assert.ok(Math.abs(right - Math.PI * 0.5) < 1e-6);

  const left = computeDamageBearing(0, 0, 0, 10, 0);
  assert.ok(Math.abs(left + Math.PI * 0.5) < 1e-6);

  const behind = computeDamageBearing(0, 0, 0, 0, -10);
  assert.ok(Math.abs(Math.abs(behind) - Math.PI) < 1e-6);
});

test('projectWaypoint pins visible targets inside viewport and clamps off-screen/behind targets cleanly to padded edges', () => {
  const cam = new THREE.PerspectiveCamera(60, 1280 / 720, 0.1, 1000);
  cam.position.set(0, 2, 0);
  cam.lookAt(0, 2, 10);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();

  const front = projectWaypoint(0, 0, 30, cam, 1280, 720);
  assert.equal(front.offscreen, false);
  assert.ok(Math.abs(front.x - 640) < 5);

  const behind = projectWaypoint(0, 0, -30, cam, 1280, 720);
  assert.equal(behind.offscreen, true);
  assert.ok(behind.x >= COMBAT_IND.edgePadPx && behind.x <= 1280 - COMBAT_IND.edgePadPx);
  assert.ok(behind.y >= COMBAT_IND.topPadPx && behind.y <= 720 - COMBAT_IND.bottomPadPx);

  const upperLeft = projectWaypoint(40, 20, 4, cam, 1280, 720);
  assert.equal(upperLeft.offscreen, true);
  assert.ok(upperLeft.x >= COMBAT_IND.edgePadPx);
  assert.ok(upperLeft.y >= COMBAT_IND.minimapClearY, 'left-edge waypoint clears circular minimap');

  const exactSideRight = projectWaypoint(-10, 2 - COMBAT_IND.waypointHeight, 0, cam, 1280, 720);
  assert.equal(exactSideRight.offscreen, true);
  assert.ok(Number.isFinite(exactSideRight.x) && Number.isFinite(exactSideRight.y) && Number.isFinite(exactSideRight.angleDeg));
  assert.ok(Math.abs(exactSideRight.x - (1280 - COMBAT_IND.edgePadPx)) < 1, 'target at exact 90deg right camera plane pins to right edge without NaN');

  const nearPlaneRight = projectWaypoint(-10, 2 - COMBAT_IND.waypointHeight, 0.02, cam, 1280, 720);
  assert.equal(nearPlaneRight.offscreen, true);
  assert.ok(Math.abs(nearPlaneRight.x - (1280 - COMBAT_IND.edgePadPx)) < 1, 'target inside [-0.05, 0] near-plane band must not flip to left edge');

  const deadBehind = projectWaypoint(0, 2 - COMBAT_IND.waypointHeight, -20, cam, 1280, 720);
  assert.equal(deadBehind.offscreen, true);
  assert.ok(Number.isFinite(deadBehind.x) && Number.isFinite(deadBehind.y));
  assert.ok(Math.abs(deadBehind.y - (720 - COMBAT_IND.bottomPadPx)) < 1, 'target dead-center behind pins cleanly to bottom edge');
});

test('an edge pin slides clear of the arcade tab and glides back as it moves away', () => {
  const chip = { left: 8, top: 245, right: 38, bottom: 275 };
  const width = 1470;
  const level = keepClearOf(COMBAT_IND.edgePadPx, 260, 70, 13, chip, width);
  assert.ok(level - 70 >= chip.right + COMBAT_IND.clearGapPx - 1e-9);
  assert.equal(keepClearOf(COMBAT_IND.edgePadPx, 500, 70, 13, chip, width), COMBAT_IND.edgePadPx);
  assert.equal(keepClearOf(400, 260, 70, 13, chip, width), 400);
  let previous = keepClearOf(COMBAT_IND.edgePadPx, 120, 70, 13, chip, width);
  for (let y = 121; y <= 400; y++) {
    const x = keepClearOf(COMBAT_IND.edgePadPx, y, 70, 13, chip, width);
    assert.ok(Math.abs(x - previous) < 3, `no jump at ${y}px`);
    previous = x;
  }
  const right = { left: width - 38, top: 245, right: width - 8, bottom: 275 };
  assert.ok(keepClearOf(width - COMBAT_IND.edgePadPx, 260, 70, 13, right, width) + 70 <= right.left - COMBAT_IND.clearGapPx + 1e-9);
});
