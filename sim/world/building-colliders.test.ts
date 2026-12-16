import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { DT, TICK_HZ } from '../clock.ts';
import type { SimEvent } from '../combat.ts';
import { createCoastlineSim } from '../game.ts';
import { emptyFrame } from '../input.ts';
import { exitDrivenVehicle, shouldJetBailout } from '../jet-flight.ts';
import { placePlayerOnFoot, stepPlayerOnFoot, type PlayerMode, type PlayerState } from '../player.ts';
import { sampleThrowArc } from '../throwables.ts';
import { spawnVehicles, stepVehicle } from '../vehicles.ts';
import { GROCERY_STORE } from './grocery-store.ts';
import { placeCar } from './drive.ts';
import { crossingPoint, TOWN, townBridge } from './town.ts';

test('Saltgrass Market roof, Harbor Viaduct deck/stairs, pitched house roofs, and stepped tower setbacks are solid in both Rapier and TS fallback', async () => {
  await RAPIER.init();
  for (const useRapier of [false, true]) {
    const sim = createCoastlineSim({ seed: 408, startInCar: false, RAPIER: useRapier ? RAPIER : null });
    try {
      const world = sim.world;
      const gx = (GROCERY_STORE.footprint.minX + GROCERY_STORE.footprint.maxX) * 0.5;
      const gz = (GROCERY_STORE.footprint.minZ + GROCERY_STORE.footprint.maxZ) * 0.5;
      const groceryRoof = world.groundBelow(gx, 12, gz, 20);
      assert.ok(groceryRoof !== null && Math.abs(groceryRoof - (GROCERY_STORE.height + 0.05)) < 0.2,
        `expected Saltgrass roof ~7.85m (useRapier=${useRapier}), got ${groceryRoof}`);

      const bridge = townBridge(world.malibu);
      assert.ok(bridge);
      const deckSpot = crossingPoint(bridge, 0, 0);
      const deckY = world.groundBelow(deckSpot.x, 8, deckSpot.z, 6);
      assert.ok(deckY !== null && Math.abs(deckY - (TOWN.bridge.clearance + 0.88)) < 0.2,
        `expected viaduct deck ~6.13m (useRapier=${useRapier}), got ${deckY}`);
      assert.equal(world.blockedAt(deckSpot.x, 0.5, deckSpot.z, 1.78), null, 'underpass roadway must stay clear beneath viaduct');

      const beachHouse = world.malibu.blocks.find((b) => b.kind === 'house' && !b.residence);
      assert.ok(beachHouse);
      const hx = (beachHouse.minX + beachHouse.maxX) * 0.5;
      const hz = (beachHouse.minZ + beachHouse.maxZ) * 0.5;
      const roofY = world.groundBelow(hx, beachHouse.height + 6, hz, 10);
      assert.ok(roofY !== null && roofY > beachHouse.height + 0.4,
        `expected pitched roof above wall top ${beachHouse.height}, got ${roofY}`);

      const towerEntry = [...world.malibu.structures.towers.sections.entries()].find(([, tiers]) => tiers.length >= 2);
      assert.ok(towerEntry);
      const [towerBlock, tiers] = towerEntry;
      const topTier = tiers[tiers.length - 1];
      assert.ok(topTier);
      const setbackY = topTier.base + 2;
      const cornerX = towerBlock.minX + 1.0;
      const cornerZ = towerBlock.minZ + 1.0;
      const outsideTop = cornerX < topTier.x - topTier.width * 0.5 - 0.6 || cornerZ < topTier.z - topTier.depth * 0.5 - 0.6;
      if (outsideTop) {
        assert.equal(world.blockedAt(cornerX, setbackY, cornerZ, 1.78), null, 'narrowed upper tower setback corner should be open air');
      }

      const actor = sim.primaryHuman();
      placePlayerOnFoot(actor.player, gx, 26, gz, 0, false);
      actor.player.chute = 'dive';
      actor.player.vy = -40;
      actor.player.grounded = false;
      for (let i = 0; i < TICK_HZ * 5; i++) {
        stepPlayerOnFoot(actor.player, emptyFrame(), world, DT);
        if (actor.player.grounded) break;
      }
      assert.equal(actor.player.grounded, true, `falling onto Saltgrass Market roof must land (useRapier=${useRapier})`);
      assert.ok(actor.player.y >= GROCERY_STORE.height - 0.15,
        `player must land on Saltgrass roof, not tunnel inside (useRapier=${useRapier}, y=${actor.player.y})`);

      const arc = sampleThrowArc({ x: gx, y: GROCERY_STORE.height + 2.2, z: gz - 2 }, 0, -0.45, 'frag', world);
      assert.equal(arc.hitSurface, true);
      assert.ok(arc.landing.y >= GROCERY_STORE.height - 0.15,
        `throw arc landing on Saltgrass roof must report roof height, got ${arc.landing.y}`);

      const stair = world.malibu.structures.ramps[0];
      assert.ok(stair);
      const stairShot = world.shotRayDist({ x: stair.x, y: stair.maxY + 4, z: stair.z }, { x: 0, y: -1, z: 0 }, 20);
      assert.ok(stairShot < 10, `shot ray must hit viaduct stair ramp (useRapier=${useRapier}, t=${stairShot})`);
    } finally {
      sim.world.phys?.dispose();
    }
  }
});

test('UFO hovers above building roofs and exiting never traps the player inside a building', async () => {
  await RAPIER.init();
  for (const useRapier of [false, true]) {
    const sim = createCoastlineSim({ seed: 409, startInCar: false, RAPIER: useRapier ? RAPIER : null });
    try {
      const world = sim.world;
      const house = world.malibu.blocks.find((b) => b.residence && b.height <= 4);
      assert.ok(house);
      const hx = (house.minX + house.maxX) * 0.5;
      const hz = (house.minZ + house.maxZ) * 0.5;
      const roofTop = world.groundBelow(hx, house.height + 6, hz, 12);
      assert.ok(roofTop !== null && roofTop > house.height, `expected pitched roof collider above ${house.height}, got ${roofTop}`);

      const [ufo] = spawnVehicles([{ x: hx, z: hz, yaw: 0, kind: 'ufo', paint: 'silver' }], world);
      assert.ok(ufo);
      placeCar(ufo.car, ufo.air, hx, hz, 0);
      ufo.air.y = roofTop + 1.8;
      ufo.driverId = 1;
      for (let i = 0; i < TICK_HZ; i++) {
        stepVehicle(ufo, { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false }, world, DT);
      }
      assert.ok(ufo.air.y >= roofTop + 1.0, `UFO must hover above roof ${roofTop}, got ${ufo.air.y}`);

      const pilot = sim.primaryHuman().player;
      pilot.mode = { kind: 'driving', vehicleId: ufo.id };
      pilot.x = ufo.car.x;
      pilot.y = ufo.air.y;
      pilot.z = ufo.car.z;
      const events: SimEvent[] = [];
      exitDrivenVehicle(1, pilot, ufo, world, events);
      const readMode = (p: PlayerState): PlayerMode => p.mode;
      const exitedMode = readMode(pilot);
      if (exitedMode.kind === 'on-foot') {
        for (let i = 0; i < TICK_HZ * 3; i++) {
          stepPlayerOnFoot(pilot, emptyFrame(), world, DT);
        }
        assert.ok(pilot.y >= roofTop - 0.25 || world.blockedAt(pilot.x, pilot.y + 0.1, pilot.z, 1.7) === null,
          `exited player must never end up trapped inside building (y=${pilot.y}, roofTop=${roofTop})`);
      } else if (exitedMode.kind === 'exiting-vehicle') {
        assert.ok(exitedMode.exitY >= roofTop - 0.5 || world.blockedAt(exitedMode.exitX, exitedMode.exitY + 0.1, exitedMode.exitZ, 1.7) === null,
          `exit target must not drop inside building (exitY=${exitedMode.exitY}, roofTop=${roofTop})`);
      }

      ufo.air.y = roofTop + 20;
      ufo.air.airborne = true;
      assert.equal(shouldJetBailout(ufo, world), true);
      ufo.air.y = roofTop + 2;
      ufo.air.airborne = true;
      assert.equal(shouldJetBailout(ufo, world), false, 'low hover 2m above tall roof must use altitude above roof, not terrain');
    } finally {
      sim.world.phys?.dispose();
    }
  }
});
