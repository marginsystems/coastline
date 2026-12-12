import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { SIGNAL_MAST } from '../../../sim/world/traffic-signals.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { signalSteel } from './signal-steel.ts';

test('every signal arm meets its head, hatches face away from the lenses and the anchor reaches the pivot', () => {
  const masts = [...buildWorld(MALIBU).scenery.signalMasts.values()].flat();
  assert.ok(masts.length >= 10);
  const { anchors, covers, shafts, mounts } = signalSteel(masts);
  const matrix = new THREE.Matrix4();
  for (const [i, mast] of masts.entries()) {
    const head = new THREE.Vector3(mast.head.x, mast.head.y, mast.head.z);
    shafts.getMatrixAt(i, matrix);
    assert.ok(Math.abs(matrix.determinant() - 1) < 0.0001);
    const mount = mounts[i];
    assert.ok(mount);
    mount.batch.geometry.computeBoundingBox();
    assert.ok(Math.abs((mount.batch.geometry.boundingBox?.max.x ?? 0) - mast.arm.size[0]) < 0.0001);
    const arm = new THREE.Matrix4();
    mount.batch.getMatrixAt(mount.row, arm);
    const tip = new THREE.Vector3(mast.arm.size[0], SIGNAL_MAST.height, 0).applyMatrix4(arm);
    assert.ok(tip.distanceTo(head.clone().setY(mast.arm.y)) < 0.0001);
    const pivot = new THREE.Vector3(0, mast.base.size[1], 0).applyMatrix4(matrix);
    anchors.getMatrixAt(i, matrix);
    assert.ok(new THREE.Vector3(0, mast.base.size[1], 0).applyMatrix4(matrix).distanceTo(pivot) < 0.0001);
    covers.getMatrixAt(i, matrix);
    const normal = new THREE.Vector3(0, 0, -1).transformDirection(matrix);
    const lens = mast.lenses[0];
    assert.ok(lens);
    assert.ok(normal.dot(new THREE.Vector3(lens.x, head.y, lens.z).sub(head)) < -0.2);
  }
});
