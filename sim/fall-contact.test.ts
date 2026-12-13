import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BUILD_GRID, createBuildState, damageBuildPiece, placeBuildPiece, syncBuildCover } from './building.ts';
import { DT } from './clock.ts';
import { createCoastlineSim } from './game.ts';
import { createPlayerState, launchPlayerRagdoll, stepPlayerRagdoll } from './player.ts';
import { vehicleSurfaces } from './vehicle-surfaces.ts';
import { createWorld } from './world.ts';

test('an ejection clears its own car but a live patrol deflects it before the far side', () => {
  const sim = createCoastlineSim({ startInCar: false });
  sim.bots.length = 0;
  const [cop] = sim.police.cops;
  const [source] = sim.vehicles;
  assert.ok(cop && source);
  sim.police.cops.splice(1);
  Object.assign(cop, { x: 2, z: 175, yaw: Math.PI / 2, speed: 0, mode: 'wrecked' });
  Object.assign(source.car, { x: 2, z: 170, yaw: 0 });
  const p = sim.primaryHuman().player;
  Object.assign(p, { x: 2, z: 170, y: 0.55, yaw: 0 });
  launchPlayerRagdoll(p, 0, 4.9, 27);
  assert.ok(p.ragdoll);
  Object.assign(p.ragdoll, { ejected: true, source: source.id });
  let furthest = p.z;
  for (let i = 0; i < 32; i++) {
    sim.step(new Map());
    furthest = Math.max(furthest, p.z);
  }
  assert.ok(furthest > 172.5 && furthest < 174.5 && p.vz < 0, String(furthest));
});

test('fallen players settle on the roof and lose normal velocity against a thin build at speed', () => {
  const world = createWorld();
  const p = createPlayerState(2, 2.7, 174.4);
  world.vehicleSurfaces = vehicleSurfaces([{ id: 1, kind: 'sedan', x: 2, y: 0, z: 175, yaw: 0 }]);
  launchPlayerRagdoll(p, 0, -1, 0);
  for (let i = 0; i < 110; i++) stepPlayerRagdoll(p, world, DT);
  assert.ok(p.grounded && p.platform && Math.abs(p.y - 1.36) < 0.01);
  world.vehicleSurfaces = [];
  world.fallCover = [{ minX: 3, maxX: 3.03, minY: 0, maxY: 3, minZ: 172, maxZ: 177 }];
  launchPlayerRagdoll(p, 32, 1, 3);
  stepPlayerRagdoll(p, world, 0.08);
  assert.ok(p.x < 3 && p.vx < 0 && p.vz > 0);
});

test('a broken wall stops blocking a fall before the next simulation tick', () => {
  const world = createWorld();
  const builds = createBuildState();
  const wall = placeBuildPiece(builds, { x: 2, y: 0, z: 175 - BUILD_GRID.cell / 2, yaw: 0, kind: 'wall', valid: true }, 1);
  assert.ok(wall);
  syncBuildCover(builds, world);
  const fall = () => {
    const p = createPlayerState(2, 1, 174);
    launchPlayerRagdoll(p, 0, 0, 25);
    stepPlayerRagdoll(p, world, 0.08);
    return p.z;
  };
  assert.ok(fall() < 175);
  assert.ok(damageBuildPiece(builds, wall.id, wall.hp, world));
  assert.ok(fall() > 175);
});
