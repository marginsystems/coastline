import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInventory, giveFreeroamLoadout } from './inventory.ts';
import {
  collectAutoPickups,
  createLootState,
  dropEliminationLoot,
  formatAmmoPickupLabel,
  formatChestCashReason,
  formatWeaponLootLabel,
  isWeaponUpgrade,
  LOOT_RULES,
  spawnLoot,
  spillChest,
} from './loot.ts';
import { createPlayerState } from './player.ts';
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

  const swapState = createLootState([], [], rng);
  for (let i = 0; i < LOOT_RULES.maxDroppedItems; i++) {
    spawnLoot(swapState, 999, 0, 999, { kind: 'ammo', ammo: 'light', count: 10 }, true);
  }
  const player = createPlayerState(0, 0, 0, 0);
  const swapInv = createInventory();
  giveFreeroamLoadout(swapInv);
  swapInv.ammo.medium = 0;
  spawnLoot(swapState, 0.2, 0, 0, { kind: 'ammo', ammo: 'medium', count: 20 }, false);
  spawnLoot(swapState, 0.2, 0, 0, { kind: 'weapon', weapon: 'ar', rarity: 'legendary', mag: 30 }, false);
  const picked: string[] = [];
  collectAutoPickups(1, player, swapInv, swapState, (_, label) => picked.push(label));
  assert.ok(picked.includes('↑ Legendary Assault Rifle'), 'auto-upgrades weapon rarity with upgrade callout');
  assert.ok(picked.includes('+20 Medium Ammo'), 'formats ammo pickup with clean readable label');
  assert.equal(swapInv.ammo.medium, 20, 'adjacent ammo item is not skipped when swapped weapon spawns at cap');

  assert.equal(formatAmmoPickupLabel('shells', 10), '+10 Shells');
  assert.equal(formatWeaponLootLabel('sniper', 'epic'), 'Epic Sniper Rifle');
  assert.equal(isWeaponUpgrade('ar', 'legendary', { id: 'ar', rarity: 'rare' }), true);
  assert.equal(isWeaponUpgrade('ar', 'common', { id: 'ar', rarity: 'rare' }), false);
  assert.equal(isWeaponUpgrade('sniper', 'legendary', { id: 'ar', rarity: 'common' }), false);
  assert.equal(isWeaponUpgrade('ar', 'legendary', null), false);
  const chestState = createLootState([], [{ x: 5, y: 0, z: 5, yaw: 0 }], rng);
  const chest = chestState.chests[0];
  assert.ok(chest);
  const spilled = spillChest(chestState, chest, rng);
  const reason = formatChestCashReason(chest.special, spilled);
  assert.ok(reason.startsWith('Supply Drop · '), 'special chest cash reason includes spilled weapon');

  const wallWorld = {
    groundAt: (x: number, z: number) => 2 + x * 0.05 + z * 0.01,
    isDeepWater: () => false,
    blockedAt: (x: number, _y: number, z: number) =>
      z > 5.4 ? { minX: -50, minY: 0, minZ: 5.4, maxX: 50, maxY: 8, maxZ: 20 } : null,
  };
  const walledState = createLootState([], [{ x: 0, y: 0, z: 5, yaw: 0 }], rng);
  const walledChest = walledState.chests[0];
  assert.ok(walledChest);
  const safeSpill = spillChest(walledState, walledChest, rng, wallWorld);
  assert.equal(safeSpill.length, 3);
  for (const item of safeSpill) {
    assert.ok(item.z <= 5.4, `spilled chest loot must avoid wall at z>5.4, got z=${item.z}`);
    assert.ok(Math.abs(item.y - wallWorld.groundAt(item.x, item.z)) < 1e-6, 'spilled chest loot must snap to groundAt');
  }

  const airElim = dropEliminationLoot(walledState, 0, 9.5, 5, inv, false, wallWorld);
  assert.equal(airElim.length, 4);
  for (let i = 0; i < airElim.length; i++) {
    const item = airElim[i];
    assert.ok(item);
    assert.ok(item.z <= 5.4, `elimination drop must avoid wall at z>5.4, got z=${item.z}`);
    assert.ok(Math.abs(item.y - wallWorld.groundAt(item.x, item.z)) < 1e-6, 'mid-air elimination loot must ground cleanly');
    for (let j = i + 1; j < airElim.length; j++) {
      const other = airElim[j];
      assert.ok(other);
      assert.ok(
        Math.hypot(item.x - other.x, item.z - other.z) >= LOOT_RULES.minDropSeparation - 1e-6,
        'elimination drops near a wall must stay fanned apart instead of stacking on one point',
      );
    }
  }

  const stateBoundOcean = createLootState([], [], rng, { groundAt: () => -3, isDeepWater: () => true, blockedAt: () => null });
  const oceanDrops = dropEliminationLoot(stateBoundOcean, 0, 0, 800, inv, true);
  assert.equal(oceanDrops.length, 0, 'LootState-bound world rejects underwater elimination drops even when caller omits world');
});
