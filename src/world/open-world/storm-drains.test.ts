import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { curbHeightAt } from '../../../sim/world/street-edge.ts';
import { TOWN } from '../../../sim/world/town.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { drainHood, drainSoffit, drainTop, STORM_DRAIN } from './storm-drains.ts';

const world = buildWorld(MALIBU), drains = world.scenery.sidewalk.street.drains;

test('the cover of a drain lies flush in the curb instead of floating on the sidewalk or over the gutter', () => {
  const hood = drainHood();
  hood.computeBoundingBox();
  const box = hood.boundingBox ?? new THREE.Box3();
  const above = box.max.y + STORM_DRAIN.seat - TOWN.curbHeight;
  assert.ok(above > 0 && above < 0.01, `${above}`);
  assert.ok(STORM_DRAIN.face - box.min.x < 0.03);
  assert.ok(box.max.x <= STORM_DRAIN.face + TOWN.curbWidth + 0.01);
  assert.ok(drainSoffit > 0.1 && drainSoffit < drainTop);
});

test('every face of the cover points outward and its concrete is laid out in metres', () => {
  const hood = drainHood(), at = hood.getAttribute('position'), normal = hood.getAttribute('normal'), uv = hood.getAttribute('uv');
  const middle = new THREE.Vector3((STORM_DRAIN.lip + STORM_DRAIN.back) / 2, drainTop - 0.02, 0), point = new THREE.Vector3(), out = new THREE.Vector3();
  for (let i = 0; i < at.count; i++) {
    point.fromBufferAttribute(at, i).sub(middle);
    if (at.getY(i) > drainSoffit + 0.001) assert.ok(out.fromBufferAttribute(normal, i).dot(point) > 0);
    else assert.ok(normal.getY(i) < -0.9 || normal.getX(i) < -0.9 || Math.abs(normal.getZ(i)) > 0.9);
  }
  const alongs = Array.from({ length: at.count }, (_, i) => uv.getY(i));
  assert.ok(Math.abs((Math.max(...alongs) - Math.min(...alongs)) * 2.5 - STORM_DRAIN.length) < 1e-6);
});

test('drains sit against a full height curb', () => {
  assert.ok(drains.length > 16);
  for (const { x, z, yaw } of drains) {
    const reach = STORM_DRAIN.face + TOWN.curbWidth / 2;
    assert.ok(curbHeightAt(world, x + Math.cos(yaw) * reach, z - Math.sin(yaw) * reach) > TOWN.curbHeight - 0.012);
  }
});
