import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { DT } from './clock.ts';
import { BTN } from './input.ts';
import { createRapierPhysics, PHYSICS_GROUPS } from './physics.ts';
import { createPlayerState, stepPlayerOnFoot } from './player.ts';
import { onAnyRoad } from './world/roads.ts';
import { curbHeightAt } from './world/street-edge.ts';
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

test('deferred physics step keeps dynamic vehicle and build colliders accurate across consecutive updates', async () => {
  await RAPIER.init();
  const world = createWorld();
  const phys = createRapierPhysics(RAPIER, world.malibu);
  try {
    const spawn = world.map.playerSpawns[0];
    assert.ok(spawn);
    const y = world.groundAt(spawn.x, spawn.z + 6);
    phys.syncVehicles([{ id: 7, kind: 'sedan', x: spawn.x, y, z: spawn.z + 14, yaw: 0 }]);
    phys.syncVehicles([{ id: 7, kind: 'sedan', x: spawn.x, y, z: spawn.z + 6, yaw: 0 }]);
    const hit = phys.ray({ x: spawn.x, y: y + 0.8, z: spawn.z }, { x: 0, y: 0, z: 1 }, 20);
    assert.ok(hit && hit.t < 5, `expected ray to hit moved vehicle at z+6, got ${hit?.t}`);
    const staticHit = phys.ray({ x: spawn.x, y: y + 0.8, z: spawn.z }, { x: 0, y: 0, z: 1 }, 6, true);
    assert.equal(staticHit, null);

    phys.syncVehicles([{ id: 7, kind: 'sedan', x: spawn.x, y, z: spawn.z + 6, yaw: 0 }], 7);
    const ignoredHit = phys.ray({ x: spawn.x, y: y + 0.8, z: spawn.z }, { x: 0, y: 0, z: 1 }, 6);
    assert.equal(ignoredHit, null);

    phys.syncVehicles([]);
    phys.syncBuiltPieces([{ id: 1, kind: 'wall', x: spawn.x, y, z: spawn.z + 4, yaw: 0, hp: 100, maxHp: 100, ownerId: 1 }], 1);
    const wallHit = phys.ray({ x: spawn.x, y: y + 1, z: spawn.z }, { x: 0, y: 0, z: 1 }, 10);
    assert.ok(wallHit && wallHit.t > 5 && wallHit.t < 6, `expected built wall ray hit, got ${wallHit?.t}`);
    phys.syncBuiltPieces([], 2);
    const clearedHit = phys.ray({ x: spawn.x, y: y + 1, z: spawn.z }, { x: 0, y: 0, z: 1 }, 6);
    assert.equal(clearedHit, null);
  } finally {
    phys.dispose();
  }
});

test('sidewalk cuboids skip cross-street intersections and stay in WORLD_PROP out of dynamic vehicle hull collision', async () => {
  await RAPIER.init();
  const world = createWorld();
  const phys = createRapierPhysics(RAPIER, world.malibu);
  try {
    let sidewalkCount = 0;
    let inRoadCount = 0;
    let wrongGroupCount = 0;
    phys.world.forEachCollider((col) => {
      const he = col.halfExtents?.();
      if (!he || he.y < 0.025 || he.y > 0.095 || Math.abs(he.z - 2.15) > 0.02 || Math.abs(he.x - 1.82) > 0.05) return;
      sidewalkCount++;
      const t = col.translation();
      if (onAnyRoad(world.malibu.index, t.x, t.z, 0) || curbHeightAt(world.malibu, t.x, t.z) < 0.02) inRoadCount++;
      if ((col.collisionGroups() >>> 16) !== PHYSICS_GROUPS.WORLD_PROP) wrongGroupCount++;
    });
    assert.ok(sidewalkCount > 4000, `expected continuous sidewalk cuboids to exist for KCC, got ${sidewalkCount}`);
    assert.equal(inRoadCount, 0, 'sidewalk cuboids must not sit inside cross-street intersections');
    assert.equal(wrongGroupCount, 0, 'sidewalk cuboids must use WORLD_PROP so dynamic car hulls do not snag on vertical edges');
  } finally {
    phys.dispose();
  }
});
