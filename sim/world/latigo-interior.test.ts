import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { DT } from '../clock.ts';
import { createCoastlineSim } from '../game.ts';
import { doorStateByTag, nearestDoor, stepDoors, toggleDoor } from './doors.ts';
import { LATIGO_COFFEE_INTERIOR } from './latigo-interior.ts';
import { LATIGO_FRONTAGE, openingFrontPoint } from './latigo-opening.ts';

test('Latigo Coffee unlocks via F door, has walkable interior and counter collider, and holds roof in Rapier and TS fallback', async () => {
  await RAPIER.init();
  for (const useRapier of [false, true]) {
    const sim = createCoastlineSim({ seed: 410, startInCar: false, RAPIER: useRapier ? RAPIER : null });
    try {
      const coffee = sim.world.malibu.latigoCoffee;
      assert.ok(coffee);
      const lot = coffee.lot;
      const doorState = doorStateByTag(sim.world.malibu.doors, 'latigo:coffee');
      assert.ok(doorState);

      const doorway = openingFrontPoint(lot, LATIGO_COFFEE_INTERIOR.doorCenterU, -0.14);
      const outside = openingFrontPoint(lot, LATIGO_COFFEE_INTERIOR.doorCenterU, 1.0);
      const inside = openingFrontPoint(lot, LATIGO_COFFEE_INTERIOR.doorCenterU, -2.5);
      const counter = openingFrontPoint(lot, -2.0, -1.32);

      assert.ok(sim.world.blockedAt(doorway.x, LATIGO_FRONTAGE.slabY + 0.1, doorway.z, 1.75));
      const hit = nearestDoor(sim.world.malibu.doors, outside.x, LATIGO_FRONTAGE.slabY, outside.z);
      assert.ok(hit && hit.door.tag === 'latigo:coffee');

      assert.equal(toggleDoor(sim.world.malibu.doors, hit.door.id), true);
      for (let i = 0; i < 45; i++) stepDoors(sim.world.malibu.doors, DT);

      assert.equal(sim.world.blockedAt(doorway.x, LATIGO_FRONTAGE.slabY + 0.1, doorway.z, 1.75), null);
      assert.equal(sim.world.blockedAt(inside.x, LATIGO_FRONTAGE.slabY + 0.1, inside.z, 1.75), null);
      assert.ok(sim.world.blockedAt(counter.x, LATIGO_FRONTAGE.slabY + 0.1, counter.z, 1.0), 'espresso counter must block feet');

      const roofY = sim.world.groundBelow(lot.x, 8, lot.z, 10);
      assert.ok(roofY !== null && roofY > 3.8, `expected Latigo Coffee roof ~4.18m, got ${roofY}`);
    } finally {
      sim.world.phys?.dispose();
    }
  }
});
