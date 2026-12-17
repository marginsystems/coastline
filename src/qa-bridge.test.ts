import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { applyQaCameraOverride, computeQaFrameMetrics } from './qa-bridge.ts';

test('computeQaFrameMetrics aggregates FPS and p95 frame time cleanly', () => {
  const empty = computeQaFrameMetrics([]);
  assert.equal(empty.samples, 0);
  assert.equal(empty.avgFps, 0);

  const metrics = computeQaFrameMetrics([16, 16, 16, 17, 17, 16, 20, 16, 16, 33]);
  assert.equal(metrics.samples, 10);
  assert.ok(metrics.avgFrameMs > 17 && metrics.avgFrameMs < 20);
  assert.ok(metrics.avgFps > 50 && metrics.avgFps < 60);
  assert.equal(metrics.p95FrameMs, 33);
});

test('applyQaCameraOverride positions and orients the camera only when active', () => {
  const cam = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
  cam.position.set(1, 2, 3);
  applyQaCameraOverride(cam, null);
  assert.equal(cam.position.x, 1);
  assert.equal(cam.position.y, 2);
  assert.equal(cam.position.z, 3);

  applyQaCameraOverride(cam, { pos: { x: 10, y: 4, z: -6 }, lookAt: { x: 10, y: 1, z: 0 } });
  assert.equal(cam.position.x, 10);
  assert.equal(cam.position.y, 4);
  assert.equal(cam.position.z, -6);
});
