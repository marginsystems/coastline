import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInventory, giveFreeroamLoadout } from './inventory.ts';
import { createLootState, dropEliminationLoot, LOOT_RULES, spawnLoot } from './loot.ts';
import { createRng } from './rng.ts';

test('dropEliminationLoot fans weapons plus ammo and heal, and spawnLoot caps ground items by pruning dropped loot first', () => {
  const rng = createRng(7);
  const state = createLootState([], [], rng);
  const inv = createInventory();
  giveFreeroamLoadout(inv);

  const dropped = dropEliminationLoot(state, 10, 0, 20, inv, true);
  assert.equal(dropped.length, 4);
  const weapons = dropped.filter((item) => item.payload.kind === 'weapon');
  const ammo = dropped.find((item) => item.payload.kind === 'ammo');
  const heal = dropped.find((item) => item.payload.kind === 'heal');
  assert.equal(weapons.length, 2);
  assert.notEqual(weapons[0]?.x, weapons[1]?.x, 'dropped weapons spread apart instead of stacking identically');
  assert.ok(ammo && ammo.payload.kind === 'ammo' && ammo.payload.count > 0);
  assert.ok(heal && heal.payload.kind === 'heal' && heal.payload.heal === 'small_shield');

  const staticSeed = createLootState([], [], rng);
  const pinned = spawnLoot(staticSeed, 0, 0, 0, { kind: 'heal', heal: 'medkit', count: 1 }, false);
  for (let i = 0; i < LOOT_RULES.maxDroppedItems + 10; i++) {
    spawnLoot(staticSeed, i, 0, 0, { kind: 'ammo', ammo: 'medium', count: 15 }, true);
  }
  const droppedAtCap = staticSeed.items.filter((item) => item.dropped === true).length;
  assert.equal(droppedAtCap, LOOT_RULES.maxDroppedItems);
  assert.ok(staticSeed.items.some((item) => item.id === pinned.id), 'static map loot is never evicted by dynamic drop cap');

  const fullBatch = dropEliminationLoot(staticSeed, 50, 0, 50, inv, false);
  assert.equal(fullBatch.length, 4);
  for (const piece of fullBatch) {
    assert.ok(staticSeed.items.some((item) => item.id === piece.id), 'entire elimination batch remains present in state.items at cap');
  }
});
