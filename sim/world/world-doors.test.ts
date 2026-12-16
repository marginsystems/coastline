import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCoastlineSim } from '../game.ts';
import type { SimEvent } from '../combat.ts';
import { BTN } from '../input.ts';
import { spawnLoot } from '../loot.ts';
import { placePlayerOnFoot } from '../player.ts';
import { blastWorldDoors, stepSprintBargeDoor, stepVehicleRollupDoors } from './world-doors.ts';
import { doorStateByTag } from './doors.ts';
import { GROCERY_STORE } from './grocery-store.ts';

test('pressing F in CoastlineSim displays door prompt, toggles door, and emits door SimEvent', () => {
  const sim = createCoastlineSim({ seed: 412, startInCar: false });
  const store = sim.world.malibu.grocery?.store;
  assert.ok(store);
  const human = sim.primaryHuman();
  placePlayerOnFoot(human.player, store.door.x, GROCERY_STORE.floorY, store.door.z + 1.5, Math.PI, false);

  const before = sim.interactPrompt(human.id);
  assert.ok(before && before.kind === 'door');
  assert.ok(before.label.includes('Open'));

  const evts = sim.step(new Map([[human.id, { b: BTN.ACTIVE | BTN.INTERACT_P, yaw: Math.PI, pitch: 0 }]]));
  const doorEvt = evts.find((e) => e.kind === 'door');
  assert.ok(doorEvt && doorEvt.kind === 'door' && doorEvt.open === true);

  for (let i = 0; i < 120; i++) sim.step(new Map([[human.id, { b: BTN.ACTIVE, yaw: Math.PI, pitch: 0 }]]));
  const state = doorStateByTag(sim.world.malibu.doors, 'grocery');
  assert.ok(state && state.open === 1);

  const after = sim.interactPrompt(human.id);
  assert.ok(after && after.kind === 'door' && after.label.includes('Close'));

  spawnLoot(sim.loot, store.door.x, GROCERY_STORE.floorY, store.door.z + 1.4, { kind: 'weapon', weapon: 'smg', rarity: 'rare', mag: 30 }, true);
  const closerLoot = sim.interactPrompt(human.id);
  assert.ok(closerLoot && closerLoot.kind === 'weapon', 'closer weapon pickup must take priority over nearby door');

  for (const sf of sim.world.malibu.storefronts.values()) {
    const sfState = doorStateByTag(sim.world.malibu.doors, `storefront:${sf.id}`);
    assert.ok(sfState, `storefront ${sf.id} must have a DoorRegistry entry`);
  }
  assert.equal(sim.world.malibu.hospitals.size, 3);
  for (let i = 0; i < 3; i++) {
    assert.ok(doorStateByTag(sim.world.malibu.doors, `hospital:${i}`), `hospital:${i} must have a DoorRegistry entry`);
  }
});

test('vehicle rollup trigger, sprint barge, and blastWorldDoors mutate doors and emit door events', () => {
  const sim = createCoastlineSim({ seed: 413, startInCar: false });
  const rollup = sim.world.malibu.doors.defs.find((d) => d.kind === 'rollup');
  const hinged = sim.world.malibu.doors.defs.find((d) => d.kind === 'hinged' && !d.storefrontId && !d.ownerProp);
  assert.ok(rollup && hinged);

  const events: SimEvent[] = [];
  const rollupCount = stepVehicleRollupDoors(
    sim.world.malibu,
    rollup.x,
    rollup.y,
    rollup.z + 5.0,
    0,
    0,
    true,
    events,
  );
  assert.ok(rollupCount >= 1);
  assert.equal(sim.world.malibu.doors.states[rollup.id]?.targetOpen, true);
  assert.ok(events.some((e) => e.kind === 'door' && e.doorId === rollup.id && e.open === true));

  const nx = Math.sin(hinged.yaw);
  const nz = Math.cos(hinged.yaw);
  const barged = stepSprintBargeDoor(
    sim.world.malibu,
    { x: hinged.x + nx * 0.7, y: hinged.y, z: hinged.z + nz * 0.7, vx: -nx * 5.2, vz: -nz * 5.2, sprinting: true },
    events,
  );
  assert.equal(barged, true);
  assert.equal(sim.world.malibu.doors.states[hinged.id]?.targetOpen, true);
  assert.equal(sim.world.malibu.doors.states[hinged.id]?.swingSign, -1);

  const otherHinged = sim.world.malibu.doors.defs.find((d) => d.kind === 'hinged' && d.id !== hinged.id && !d.storefrontId && !d.ownerProp);
  assert.ok(otherHinged);
  const blasted = blastWorldDoors(sim.world.malibu, otherHinged.x, otherHinged.y + 1.0, otherHinged.z, 3.0, events);
  assert.ok(blasted >= 1);
  assert.equal(sim.world.malibu.doors.states[otherHinged.id]?.targetOpen, true);
});
