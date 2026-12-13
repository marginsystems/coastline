import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { knockLoose, looseBox, looseShapes, toppleSpeed, LOOSE_PROPS, type Knockable } from '../../../sim/world/loose-props.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { openingFrontPoint } from '../../../sim/world/latigo-opening.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { looseDelta, loosePoseMatrix, looseRestMatrix } from './loose-prop-pose.ts';

function knockables(): Knockable[] {
  return buildWorld(MALIBU).scenery.obstacles.flatMap((obstacle): Knockable[] => obstacle.kind === 'loose' || obstacle.kind === 'bin' ? [obstacle] : []);
}

function close(a: THREE.Matrix4, b: THREE.Matrix4, label: string): void {
  a.elements.forEach((value, i) => assert.ok(Math.abs(value - (b.elements[i] ?? NaN)) < 1e-6, `${label} element ${i}: ${value} vs ${b.elements[i]}`));
}

test('a freshly knocked prop renders exactly at its resting pose', () => {
  const seen = new Set<string>();
  for (const prop of knockables()) {
    const label = prop.kind === 'bin' ? 'service-bin' : prop.model;
    if (seen.has(label)) continue;
    seen.add(label);
    const motion = knockLoose(prop, 8, 3, -1, 0, 8);
    close(loosePoseMatrix(prop, motion, new THREE.Matrix4()), looseRestMatrix(prop, new THREE.Matrix4()), label);
    close(looseDelta(prop, motion, new THREE.Matrix4()), new THREE.Matrix4(), label);
  }
  assert.deepEqual(seen, new Set(Object.keys(LOOSE_PROPS.masses)));
});

test('the rendered pose of a toppled prop matches its collider box', () => {
  for (const prop of knockables()) {
    const speed = Math.max(9, toppleSpeed(prop) + 1);
    const motion = knockLoose(prop, 0, speed, 0, -1, speed);
    assert.ok(motion.topples);
    motion.x += 1.3;
    motion.z += 2.1;
    motion.yaw += 0.7;
    motion.elapsed = LOOSE_PROPS.toppleSeconds;
    const pose = loosePoseMatrix(prop, motion, new THREE.Matrix4());
    const centre = new THREE.Vector3(0, prop.height / 2, 0).applyMatrix4(pose);
    const box = looseBox(prop, motion);
    assert.ok(centre.distanceTo(new THREE.Vector3(box.centre.x, box.centre.y, box.centre.z)) < 1e-6);
    const up = new THREE.Vector3(0, 1, 0).transformDirection(pose);
    if (prop.kind === 'loose' && prop.model === 'walk-signal') {
      const parts = looseShapes(prop, motion);
      assert.ok(up.y >= 0 && up.y < 0.28, 'the projecting head stops the pole just short of horizontal');
      assert.ok(parts.every(part => part.bounds.minY >= prop.y - 1e-6));
      assert.ok(parts.filter(part => Math.abs(part.bounds.minY - prop.y) < 1e-6).length >= 2);
      continue;
    }
    assert.ok(Math.abs(up.y) < 1e-6, 'a toppled prop lies on its side');
    assert.ok(centre.y >= prop.y + Math.min(prop.halfWidth, prop.halfLength) - 1e-6, 'a toppled prop rests on the ground, not in it');
  }
});

test('the Latigo refuse bins keep their old lot-local spots', () => {
  const world = buildWorld(MALIBU);
  const bins = world.scenery.furniture.loose.filter((prop) => prop.model === 'refuse-bin');
  assert.equal(bins.length, 2);
  const lot = world.blocks.find((block) => block.openingLot?.use === 'coffee')?.openingLot;
  assert.ok(lot);
  for (const [u, depth] of [[-5.53, 1.05], [-4.72, 1.05]] as const) {
    const old = openingFrontPoint(lot, u, depth);
    assert.ok(bins.some((bin) => Math.hypot(bin.x - old.x, bin.z - old.z) < 1e-9));
  }
});

test('every rendered service bin has the sim collider that moves it', () => {
  const world = buildWorld(MALIBU);
  const colliders = new Set(world.scenery.obstacles.flatMap((obstacle) => obstacle.kind === 'bin' ? [`${obstacle.x},${obstacle.z}`] : []));
  assert.ok(world.scenery.planting.bins.length > 0);
  for (const bin of world.scenery.planting.bins) assert.ok(colliders.has(`${bin.x},${bin.z}`));
});
