import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { DT } from './clock.ts';
import { BTN } from './input.ts';
import { COLLISION_MASKS, createRapierPhysics, PHYSICS_GROUPS } from './physics.ts';
import { createPlayerState, stepPlayerOnFoot } from './player.ts';
import { onAnyRoad, roadSample } from './world/roads.ts';
import { curbHeightAt, STREET_EDGE_PROFILE } from './world/street-edge.ts';
import { TOWN } from './world/town.ts';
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

test('sidewalk surfaces skip cross-street intersections and stay in WORLD_PROP out of dynamic vehicle hull collision', async () => {
  await RAPIER.init();
  const world = createWorld();
  const phys = createRapierPhysics(RAPIER, world.malibu);
  try {
    const flatWidth = TOWN.sidewalkWidth - STREET_EDGE_PROFILE.grassShoulder;
    let sidewalkHits = 0;
    let wrongGroupHits = 0;
    let intersectionLeaks = 0;
    let vehicleGroundHits = 0;
    for (const road of world.malibu.roads) {
      if (road.kind !== 'street') continue;
      for (let s = 12; s < road.length - 12; s += 24) {
        const mid = roadSample(road, Math.round(s / road.spacing));
        const lat = road.halfWidth + flatWidth * 0.5;
        const cx = mid.x + mid.nx * lat;
        const cz = mid.z + mid.nz * lat;
        const ray = new RAPIER.Ray({ x: cx, y: 0.6, z: cz }, { x: 0, y: -1, z: 0 });
        const hit = phys.world.castRayAndGetNormal(ray, 0.8, true, undefined, COLLISION_MASKS.QUERY_WORLD_ONLY);
        const h = curbHeightAt(world.malibu, cx, cz);
        if (onAnyRoad(world.malibu.index, cx, cz, -0.5)) {
          if (hit && 0.6 - hit.timeOfImpact > 0.05 && (hit.collider.collisionGroups() >>> 16) === PHYSICS_GROUPS.WORLD_PROP) {
            intersectionLeaks++;
          }
          continue;
        }
        if (onAnyRoad(world.malibu.index, cx, cz, 0)) continue;
        if (h < 0.09) continue;
        if (!hit) continue;
        const hitY = 0.6 - hit.timeOfImpact;
        if (Math.abs(hitY - h) > 0.04) continue;
        sidewalkHits++;
        if ((hit.collider.collisionGroups() >>> 16) !== PHYSICS_GROUPS.WORLD_PROP) wrongGroupHits++;
        const vehHit = phys.world.castRayAndGetNormal(ray, 0.8, true, undefined, COLLISION_MASKS.QUERY_VEHICLE_GROUND);
        if (vehHit && 0.6 - vehHit.timeOfImpact > 0.05) vehicleGroundHits++;
      }
    }
    assert.ok(sidewalkHits > 80, `expected continuous sidewalk surfaces for KCC, got ${sidewalkHits}`);
    assert.equal(intersectionLeaks, 0, 'sidewalk surfaces must not sit inside cross-street intersections');
    assert.equal(wrongGroupHits, 0, 'sidewalk surfaces must use WORLD_PROP so dynamic car hulls do not snag on vertical edges');
    assert.equal(vehicleGroundHits, 0, 'sidewalk surfaces must stay outside QUERY_VEHICLE_GROUND');
  } finally {
    phys.dispose();
  }
});
