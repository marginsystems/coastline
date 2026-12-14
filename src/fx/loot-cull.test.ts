import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { LootVisibility } from './loot-cull.ts';

test('LootVisibility keeps in-frustum spots, culls far behind-camera spots, and orders by shadow distance', () => {
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.3, 800);
  camera.position.set(0, 4, 0);
  camera.lookAt(0, 2, -100);
  camera.updateMatrixWorld(true);

  const vis = new LootVisibility();
  assert.equal(vis.prepare(camera), true);
  assert.equal(vis.prepare(camera), false);
  assert.equal(vis.isVisible(0, 0, -40), true);
  assert.equal(vis.isVisible(0, 0, 120), false);
  assert.ok(vis.shadowKey(0, 0, -10) < vis.shadowKey(0, 0, -200));

  camera.position.set(0, 4, -15);
  camera.updateMatrixWorld(true);
  assert.equal(vis.prepare(camera), true);
});
