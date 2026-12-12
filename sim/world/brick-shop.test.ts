import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createRapierPhysics, RAPIER_KCC } from '../physics.ts';
import { malibuGroundAt } from '../world.ts';
import { MALIBU } from './malibu.ts';
import { buildWorld } from './world.ts';

test('a pedestrian can reach the recessed Harbor door and step without entering the brickwork', async () => {
  await RAPIER.init();
  const world = buildWorld(MALIBU);
  const front = world.blocks.find(b => b.streetBuilding?.model === 'brick-shop');
  assert.ok(front?.streetBuilding && front.brickEntry);
  const phys = createRapierPhysics(RAPIER, world);
  try {
    const { x, z } = front.streetBuilding;
    let at = front.maxZ + 3, y = malibuGroundAt(world, x, at);
    for (let i = 0; i < 98; i++) {
      phys.sync(x, y, at, RAPIER_KCC.standHeight);
      const step = phys.move(0, -0.018, -0.05);
      at += step.z;
      y = Math.max(y + step.y, malibuGroundAt(world, x, at));
    }
    assert.ok(at > z + 3.65 && at < z + 3.87, String(at));
    assert.ok(y > 0.12 && y < 0.24, String(y));
  } finally {
    phys.dispose();
  }
});
