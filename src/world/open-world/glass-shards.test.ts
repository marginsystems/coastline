import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Matrix4 } from 'three';
import { createGlassShards } from './glass-shards.ts';

test('storefront shards fly into the room and wall-backed shards fly away from the wall', () => {
  const doorway = createGlassShards(42, 1);
  const facade = createGlassShards(42, 1, 'away-from-wall');
  const impact = { u: 0, y: 0.8, inwardSpeed: 6, lateralSpeed: 0 };
  const matrix = new Matrix4();

  doorway.update(0.2, impact, 2, 1.6);
  doorway.mesh.getMatrixAt(0, matrix);
  assert.ok((matrix.elements[14] ?? 0) < 0);

  facade.update(0.2, impact, 2, 1.6);
  facade.mesh.getMatrixAt(0, matrix);
  assert.ok((matrix.elements[14] ?? 0) > 0);
});
