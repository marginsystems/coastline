import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { Group, Vector3 } from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { DT } from '../../../sim/clock.ts';
import { createRapierPhysics } from '../../../sim/physics.ts';
import { createWorld } from '../../../sim/world.ts';
import { loadCharacterAssetsFromDisk } from '../../../test/character-rig.ts';
import { createPedestrianRagdoll, pedestrianRagdollWeight } from './pedestrian-ragdoll.ts';

test('pedestrianRagdollWeight holds full weight through sprawl and eases smoothly during get-up', () => {
  assert.equal(pedestrianRagdollWeight(0), 0);
  assert.equal(pedestrianRagdollWeight(2.2), 1);
  const mid = pedestrianRagdollWeight(0.25);
  assert.ok(mid > 0.2 && mid < 0.8);
});

test('createPedestrianRagdoll drives articulated Rapier car-hit tumble and frees all bodies on reset', async () => {
  await RAPIER.init();
  const assets = await loadCharacterAssetsFromDisk();
  const world = createWorld();
  const phys = createRapierPhysics(RAPIER, world.malibu);
  const bodiesBefore = phys.world.bodies.len();
  const jointsBefore = phys.world.impulseJoints.len();

  const root = new Group();
  const model = cloneSkinned(assets.template);
  root.add(model);
  const bone = (name: string) => {
    const b = model.getObjectByName(name) ?? model.getObjectByName(name.replace(/(\d{3}|[LR])$/, '.$1'));
    assert.ok(b, 'missing ' + name);
    return b;
  };
  const arms = {
    L: { upper: bone('DEF-upper_armL'), lower: bone('DEF-forearmL'), end: bone('DEF-handL') },
    R: { upper: bone('DEF-upper_armR'), lower: bone('DEF-forearmR'), end: bone('DEF-handR') },
  } as Parameters<typeof createPedestrianRagdoll>[1];

  const ctrl = createPedestrianRagdoll(model, arms);
  let x = 2, y = 0.04, z = 160;
  let vx = 0, vy = 3.2, vz = 14;
  let down = 2.4;
  const duration = 2.4;
  const ground = (gx: number, _gy: number, gz: number) => world.groundAt(gx, gz);

  let minHeadY = Infinity;
  let maxHeadY = -Infinity;
  for (let i = 0; i < 90; i++) {
    down = Math.max(0, down - DT);
    vy -= 21 * DT;
    x += vx * DT;
    z += vz * DT;
    y += vy * DT;
    const floor = world.groundAt(x, z);
    if (y <= floor) {
      y = floor;
      vy = vy < -2.5 ? -vy * 0.24 : 0;
      vx *= 0.9;
      vz *= 0.9;
    }
    root.position.set(x, y, z);
    root.rotation.y = 0;
    root.updateMatrixWorld(true);
    ctrl.step(root, x, y, z, 0, 123, { vx, vy, vz, spin: 3.1, down, duration, groundY: floor }, DT, ground, phys);
    phys.stepDynamic(DT);
    const head = bone('DEF-head').getWorldPosition(new Vector3());
    minHeadY = Math.min(minHeadY, head.y);
    maxHeadY = Math.max(maxHeadY, head.y);
    assert.ok(head.y >= floor - 0.04, 'pedestrian head sank below asphalt: ' + head.y + ' vs floor ' + floor);
  }
  assert.equal(ctrl.active, true);
  assert.equal(phys.world.bodies.len(), bodiesBefore + 11);
  assert.equal(phys.world.impulseJoints.len(), jointsBefore + 10);
  assert.ok(maxHeadY - minHeadY > 0.65, 'hit pedestrian should tumble down to asphalt, span=' + (maxHeadY - minHeadY));
  assert.ok(minHeadY < 0.55, 'hit pedestrian should settle near pavement, minHeadY=' + minHeadY);

  ctrl.reset();
  assert.equal(ctrl.active, false);
  assert.equal(phys.world.bodies.len(), bodiesBefore);
  assert.equal(phys.world.impulseJoints.len(), jointsBefore);
  ctrl.dispose();
  phys.dispose();
});
