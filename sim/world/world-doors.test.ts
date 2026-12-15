import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCoastlineSim } from '../game.ts';
import { BTN } from '../input.ts';
import { spawnLoot } from '../loot.ts';
import { placePlayerOnFoot } from '../player.ts';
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
