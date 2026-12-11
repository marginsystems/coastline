import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { DAMAGE_NUM_TUNE, nextMergedPop, projectDamagePoint } from './damage-numbers.ts';

test('projectDamagePoint projects targets in front of the camera and culls targets behind or past far plane', () => {
  const cam = new THREE.PerspectiveCamera(60, 1280 / 720, 0.1, 500);
  cam.position.set(0, 2, 0);
  cam.lookAt(0, 2, 10);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();

  const front = projectDamagePoint(0, 2, 20, cam, 1280, 720);
  assert.ok(front);
  assert.ok(Math.abs(front.sx - 640) < 2);
  assert.ok(Math.abs(front.sy - 360) < 2);

  assert.equal(projectDamagePoint(0, 2, -10, cam, 1280, 720), null, 'target behind camera must be culled');
  assert.equal(projectDamagePoint(0, 2, 0, cam, 1280, 720), null, 'target on camera plane must be culled');
  assert.equal(projectDamagePoint(0, 2, 900, cam, 1280, 720), null, 'target beyond far plane must be culled');
});

test('nextMergedPop caps rapid multi-pellet and SMG hit pop scale instead of growing unbounded', () => {
  let pop: number = DAMAGE_NUM_TUNE.baseInitialPop;
  for (let pellet = 0; pellet < 8; pellet++) {
    pop = nextMergedPop(pop);
    assert.ok(pop <= DAMAGE_NUM_TUNE.maxPop);
  }
  assert.equal(pop, DAMAGE_NUM_TUNE.maxPop);
});
