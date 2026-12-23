import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { beachShrubGeometry } from './beach-shrubs.ts';

test('beach shrubs are full plants that fill the box they are placed in and use the silver leaf', () => {
  const geometry = beachShrubGeometry();
  geometry.computeBoundingBox();
  const size = geometry.boundingBox?.getSize(new THREE.Vector3());
  assert.ok(size && [size.x, size.y, size.z].every((side) => Math.abs(side - 1) < 1e-5));
  assert.ok(Math.abs((geometry.boundingBox?.min.y ?? 0) + 0.5) < 1e-5);
  assert.ok((geometry.index?.count ?? 0) / 3 > 100);
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) assert.ok(uv.getX(i) >= 0.25 && uv.getX(i) <= 0.5);
});
