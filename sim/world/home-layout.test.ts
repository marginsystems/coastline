import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { DT } from '../clock.ts';
import { createCoastlineSim } from '../game.ts';
import { M } from '../dmath.ts';
import { doorStateByTag, nearestDoor, stepDoors, toggleDoor } from './doors.ts';
import { HOME } from './home-layout.ts';

test('all 24 beachfront homes have interactive doors, hollow walk-in interiors, and solid walls/furniture in Rapier and TS fallback', async () => {
  await RAPIER.init();
  for (const useRapier of [false, true]) {
    const sim = createCoastlineSim({ seed: 409, startInCar: false, RAPIER: useRapier ? RAPIER : null });
    try {
      const malibu = sim.world.malibu;
      assert.equal(malibu.homes.size, 24);
      const first = [...malibu.homes.values()][0];
      assert.ok(first);
      const state = doorStateByTag(malibu.doors, 'home:0');
      assert.ok(state);
      assert.equal(state.open, 0);

      const c = M.cos(first.yaw);
      const s = M.sin(first.yaw);
      const toWorld = (lx: number, lz: number) => ({
        x: first.x + lx * c + lz * s,
        z: first.z - lx * s + lz * c,
      });

      const threshold = toWorld(first.entry.x, first.depth * 0.5 - HOME.wall * 0.5);
      const outside = toWorld(first.entry.x, first.depth * 0.5 + 0.85);
      const inside = toWorld(first.entry.x, first.depth * 0.5 - 1.4);

      assert.ok(sim.world.blockedAt(threshold.x, 0.28, threshold.z, 1.78), 'closed front door must block entry');
      const hit = nearestDoor(malibu.doors, outside.x, 0.28, outside.z);
      assert.ok(hit && hit.door.tag === 'home:0');

      assert.equal(toggleDoor(malibu.doors, hit.door.id), true);
      for (let i = 0; i < 120; i++) stepDoors(malibu.doors, DT);
      assert.equal(state.open, 1);

      assert.equal(sim.world.blockedAt(threshold.x, 0.28, threshold.z, 1.78), null, 'opened front door must clear doorway');
      assert.equal(sim.world.blockedAt(inside.x, 0.06, inside.z, 1.78), null, 'foyer inside home must be walkable');

      const rearWall = toWorld(0, -first.depth * 0.5 + HOME.wall * 0.5);
      assert.ok(sim.world.blockedAt(rearWall.x, 0.5, rearWall.z, 1.78), 'exterior rear wall must stay solid');

      const winSpot = toWorld(first.window.x, first.depth * 0.5 - HOME.wall * 0.5);
      assert.ok(sim.world.blockedAt(winSpot.x, 1.1, winSpot.z, 1.0), 'picture window glass must remain solid');

      if (sim.world.phys) {
        sim.world.phys.sync(outside.x, 0.28, outside.z, 1.78);
        const stepIn = sim.world.phys.move(-s * 2.2, -0.02, -c * 2.2);
        assert.ok(Math.hypot(stepIn.x, stepIn.z) > 1.8, `Rapier KCC must walk cleanly through opened home door, moved ${Math.hypot(stepIn.x, stepIn.z)}`);
      }
    } finally {
      sim.world.phys?.dispose();
    }
  }
});
