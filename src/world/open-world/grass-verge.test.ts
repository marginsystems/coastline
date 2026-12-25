import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { buildVerge, clearGrass } from './grass-verge.ts';

test('grass clusters avoid asphalt, patios and paving and return at the same coordinates', () => {
  const world = buildWorld(MALIBU);
  const v = buildVerge(world);
  assert.ok(v.mesh.instanceColor, 'the clump colours exist before the shader is prepared');
  const positions = () => {
    const p = new THREE.Matrix4(), out = [];
    for (let i = 0; i < v.mesh.count; i++) {
      v.mesh.getMatrixAt(i, p);
      out.push([p.elements[12], p.elements[14]]);
    }
    return out;
  };
  v.update(-6, 165, 1);
  const first = positions();
  assert.ok(first.length > 0);
  for (const x of [0, -7.5, -13.5]) assert.equal(clearGrass(world, x, 165), false);
  v.update(4, 210, 1);
  v.update(-6, 165, 1);
  assert.deepEqual(first, positions());
  v.update(-6, 165, 0);
  assert.equal(v.mesh.visible, false);
  v.dispose();
});
