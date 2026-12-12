import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { DT } from '../../../sim/clock.ts';
import { knockLoose } from '../../../sim/world/loose-props.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld, stepBreakableProps } from '../../../sim/world/world.ts';
import { loosePoseMatrix } from './loose-prop-pose.ts';
import { serviceCartGeometry } from './service-cart.ts';

test('the molded lid, wheels and handles stay inside the service bin body even after a second knock', () => {
  const world = buildWorld(MALIBU);
  const bin = world.scenery.obstacles.find(o => o.kind === 'bin' && Math.abs(o.x - 465.55) < 0.01);
  assert.ok(bin?.kind === 'bin');
  const cart = serviceCartGeometry();
  cart.computeBoundingBox();
  const size = cart.boundingBox;
  assert.ok(size);
  const lo = new THREE.Vector3(-bin.halfWidth, 0, -bin.halfLength);
  const hi = new THREE.Vector3(bin.halfWidth, bin.height, bin.halfLength);
  assert.ok(size.min.distanceTo(lo) < 0.00001);
  assert.ok(size.max.distanceTo(hi) < 0.00001);
  for (const v of [8, -6]) {
    const hit = knockLoose(bin, 0, v, 0, -Math.sign(v), Math.abs(v), world.looseMotions.get(bin));
    world.looseMotions.set(bin, hit);
    for (let tick = 0; tick < 150; tick++) stepBreakableProps(world, DT);
    const pose = loosePoseMatrix(bin, hit, new THREE.Matrix4());
    const floor = new THREE.Box3().copy(size).applyMatrix4(pose).min.y;
    assert.ok(Math.abs(floor - (hit.grade ?? bin.y)) < 0.005);
  }
});
