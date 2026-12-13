import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { DT } from './clock.ts';
import { BTN } from './input.ts';
import { createRapierPhysics } from './physics.ts';
import { createPlayerState, MOVE, stepPlayerOnFoot } from './player.ts';
import { overlapsVehicleHeight, vehicleSurfaces } from './vehicle-surfaces.ts';
import { createWorld } from './world.ts';

test('a side jump lands on a cruiser or sedan roof, rides the moving car and drops when it leaves', async () => {
  await RAPIER.init();
  const world = createWorld();
  for (const physics of [false, true]) {
    world.phys = physics ? createRapierPhysics(RAPIER, world.malibu) : null;
    try {
      for (const kind of ['cruiser', 'sedan'] as const) {
        const vehicle = { id: 20000, x: 2, z: 175, yaw: 0, kind, y: 0 };
        const sync = (present = true) => {
          const poses = present ? [vehicle] : [];
          world.vehicleSurfaces = world.dynamicColliders = vehicleSurfaces(poses);
          world.phys?.syncVehicles(poses);
        };
        sync();
        const p = createPlayerState(4.35, 0, 174.44);
        const step = (b: number) => stepPlayerOnFoot(p, { b: b | BTN.ACTIVE, pitch: 0, yaw: -Math.PI / 2 }, world, DT, false);
        for (let j = 0; j < 145; j++) step((j === 0 ? BTN.JUMP_P : 0) | (p.x > 2.2 ? BTN.FWD : 0));
        assert.ok(p.grounded && p.platform && Math.abs(p.y - 1.36) < 0.02, kind + ' ' + p.y);
        const z = p.z;
        for (let j = 0; j < 25; j++) {
          vehicle.z += 0.04;
          sync();
          step(0);
        }
        assert.ok(Math.abs(p.z - z - 1) < 0.02);
        sync(false);
        for (let j = 0; j < 90; j++) step(0);
        assert.ok(p.grounded && p.y < 0.02 && !p.platform);
      }
    } finally {
      world.phys?.dispose();
    }
  }
});

test('vehicle impacts require a vertical overlap between the player and the struck panel', () => {
  for (const kind of ['coupe', 'sedan', 'cruiser', 'ambulance'] as const) {
    assert.equal(overlapsVehicleHeight(kind, 0, 1, -5, MOVE.standHeight), false);
    assert.equal(overlapsVehicleHeight(kind, 0, 1, -1.5, MOVE.crouchHeight), false);
    assert.equal(overlapsVehicleHeight(kind, 0, 1, -1.5, MOVE.standHeight), true);
    assert.equal(overlapsVehicleHeight(kind, 0, 1, 0, MOVE.crouchHeight), true);
    assert.equal(overlapsVehicleHeight(kind, 0, 1, 3, MOVE.standHeight), false);
  }
  assert.equal(overlapsVehicleHeight('cruiser', 0, -0.6, 1.36, MOVE.standHeight), false);
  assert.equal(overlapsVehicleHeight('cruiser', 0, 2, 0.94, MOVE.standHeight), false);
});
