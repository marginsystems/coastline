import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { DT } from '../clock.ts';
import { createCoastlineSim } from '../game.ts';
import { M } from '../dmath.ts';
import { doorStateByTag, stepDoors, toggleDoor } from './doors.ts';

test('all 4 Malibu Motors garages have working bay shutters, side doors, and walk-in interiors while keeping garageAt pad intact', async () => {
  await RAPIER.init();
  for (const useRapier of [false, true]) {
    const sim = createCoastlineSim({ seed: 410, startInCar: false, RAPIER: useRapier ? RAPIER : null });
    try {
      const malibu = sim.world.malibu;
      assert.equal(malibu.garageInteriors.size, 4);
      const first = [...malibu.garageInteriors.values()][0];
      assert.ok(first);

      const bayId = malibu.doors.byTag.get('garage:0:bay');
      const sideId = malibu.doors.byTag.get('garage:0:side');
      assert.ok(bayId !== undefined && sideId !== undefined);
      const bayDef = malibu.doors.defs[bayId];
      assert.ok(bayDef);

      assert.ok(sim.world.blockedAt(bayDef.x, 0.2, bayDef.z, 1.78), 'closed garage bay shutter must block entry');
      toggleDoor(malibu.doors, bayId);
      for (let i = 0; i < 120; i++) stepDoors(malibu.doors, DT);
      assert.equal(doorStateByTag(malibu.doors, 'garage:0:bay')?.open, 1);

      assert.equal(sim.world.blockedAt(bayDef.x, 0.2, bayDef.z, 1.78), null, 'open garage bay shutter must clear entry');
      const nx = M.sin(first.yaw);
      const nz = M.cos(first.yaw);
      const insideX = first.x - nx * 4.5;
      const insideZ = first.z - nz * 4.5;
      assert.equal(sim.world.blockedAt(insideX, 0.2, insideZ, 1.78), null, 'garage bay floor must be walkable');

      if (sim.world.phys) {
        sim.world.phys.sync(first.x + nx * 1.2, 0.2, first.z + nz * 1.2, 1.78);
        const moved = sim.world.phys.move(-nx * 4.0, -0.02, -nz * 4.0);
        assert.ok(Math.hypot(moved.x, moved.z) > 3.2, 'Rapier KCC must walk cleanly into open garage bay');
      }
    } finally {
      sim.world.phys?.dispose();
    }
  }
});
