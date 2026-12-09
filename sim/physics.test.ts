import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { DT } from './clock.ts';
import { BTN } from './input.ts';
import { createRapierPhysics } from './physics.ts';
import { createPlayerState, stepPlayerOnFoot } from './player.ts';
import { createWorld } from './world.ts';

test('deterministic Rapier KCC walks over Malibu roads/curbs and blocks on buildings', async () => {
  await RAPIER.init();
  const world = createWorld();
  world.phys = createRapierPhysics(RAPIER, world.malibu);

  const spawn = world.map.playerSpawns[0];
  assert.ok(spawn);
  const player = createPlayerState(spawn.x, spawn.y + 0.05, spawn.z, 0);

  for (let i = 0; i < 120; i++) {
    stepPlayerOnFoot(player, { b: BTN.ACTIVE | BTN.FWD | BTN.SPRINT, yaw: 0, pitch: 0 }, world, DT);
  }
  const endGround = world.groundAt(player.x, player.z);
  assert.ok(player.z > spawn.z + 4, `expected Rapier walk progress, got z=${player.z}`);
  assert.ok(Math.abs(player.y - endGround) < 0.25, `expected Rapier capsule on ground (${endGround}), got y=${player.y}`);

  const probe = world.groundBelow(player.x, player.y + 0.5, player.z);
  assert.ok(probe !== null && Math.abs(probe - endGround) < 0.2);

  world.phys.dispose();
});
