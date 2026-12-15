import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { DT } from '../clock.ts';
import { createCoastlineSim } from '../game.ts';
import { M } from '../dmath.ts';
import { doorStateByTag, stepDoors, toggleDoor } from './doors.ts';
import { LATIGO_FRONTAGE, openingFrontPoint } from './latigo-opening.ts';

test('warehouses, shore cafes, brick-shop, abandoned-building, Latigo Repair/Cottage, and lifeguard cabins unlock via F doors with interiors', async () => {
  await RAPIER.init();
  for (const useRapier of [false, true]) {
    const sim = createCoastlineSim({ seed: 413, startInCar: false, RAPIER: useRapier ? RAPIER : null });
    try {
      const m = sim.world.malibu;
      const kinds = [...m.standaloneInteriors.values()].map((s) => s.kind);
      assert.equal(kinds.filter((k) => k === 'warehouse').length, 3);
      assert.equal(kinds.filter((k) => k === 'cafe').length, 2);
      assert.equal(kinds.filter((k) => k === 'brick-shop').length, 1);
      assert.equal(kinds.filter((k) => k === 'abandoned').length, 1);
      assert.equal(m.latigoInteriors.size, 3);
      assert.equal(m.scenery.stands.length, 14);

      for (const tag of ['warehouse:0:bay', 'cafe:0:front', 'cafe:0:patio', 'street:brick-shop', 'street:abandoned', 'latigo:repair:bay', 'latigo:cottage', 'lifeguard:0']) {
        const id = m.doors.byTag.get(tag);
        assert.ok(id !== undefined, `missing door ${tag}`);
        const def = m.doors.defs[id];
        assert.ok(def);
        assert.ok(sim.world.blockedAt(def.x, def.y + 0.12, def.z, Math.min(1.6, def.height - 0.15)), `${tag} must block when closed`);
        toggleDoor(m.doors, id);
      }
      for (let i = 0; i < 120; i++) stepDoors(m.doors, DT);

      for (const tag of ['warehouse:0:bay', 'cafe:0:front', 'street:brick-shop', 'street:abandoned', 'latigo:repair:bay', 'latigo:cottage']) {
        assert.equal(doorStateByTag(m.doors, tag)?.open, 1, `${tag} should be fully open`);
      }

      const brick = [...m.standaloneInteriors.values()].find((s) => s.kind === 'brick-shop');
      assert.ok(brick);
      assert.equal(sim.world.blockedAt(brick.x, 0.15, brick.z, 1.75), null, 'brick-shop interior ground floor must be walkable');
      const upperBrick = sim.world.groundBelow(brick.x + 1.5, 5.2, brick.z, 3);
      assert.ok(upperBrick !== null && upperBrick > 3.8, `brick-shop 2F slab expected ~4.1m, got ${upperBrick}`);

      const abandoned = [...m.standaloneInteriors.values()].find((s) => s.kind === 'abandoned');
      assert.ok(abandoned);
      const abC = M.cos(abandoned.yaw), abS = M.sin(abandoned.yaw);
      assert.equal(sim.world.blockedAt(abandoned.x + abS * 2, 0.15, abandoned.z + abC * 2, 1.75), null);

      const repair = [...m.latigoInteriors.values()].find((l) => l.lot.use === 'repair');
      assert.ok(repair);
      const repairIn = openingFrontPoint(repair.lot, 2.0, -3.5);
      assert.equal(sim.world.blockedAt(repairIn.x, LATIGO_FRONTAGE.slabY + 0.15, repairIn.z, 1.75), null);

      const cottage = [...m.latigoInteriors.values()].find((l) => l.lot.use === 'cottage');
      assert.ok(cottage);
      const cottageIn = openingFrontPoint(cottage.lot, 2.2, -2.5);
      assert.equal(sim.world.blockedAt(cottageIn.x, LATIGO_FRONTAGE.slabY + 0.15, cottageIn.z, 1.75), null);
    } finally {
      sim.world.phys?.dispose();
    }
  }
});
