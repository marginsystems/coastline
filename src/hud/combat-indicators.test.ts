import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { COMBAT_IND, computeDamageBearing, projectWaypoint } from './combat-indicators.ts';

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
});
