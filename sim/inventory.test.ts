import assert from 'node:assert/strict';
import { test } from 'node:test';
import { completeHealUse, createInventory, formatWeaponSwapPrompt, giveFreeroamLoadout, pickQuickHeal, pickupWeapon, startReload, swapWeaponSlot, tryStartHeal } from './inventory.ts';

test('pickQuickHeal prioritizes critical HP, shields when healthy, and smart sizing', () => {
  const inv = createInventory();
  giveFreeroamLoadout(inv);
  inv.heals.medkit = 1;
  inv.heals.large_hp = 1;
  inv.heals.small_hp = 2;
  inv.heals.small_shield = 2;
  inv.heals.large_shield = 1;

  assert.equal(pickQuickHeal(inv, 100, 100), null, 'full vitals need no heal');
  assert.equal(pickQuickHeal(inv, 30, 0), 'medkit', 'critical HP picks medkit first');
  assert.equal(pickQuickHeal(inv, 85, 40), 'large_shield', 'healthy player missing >=35 shield picks big shield');
  assert.equal(pickQuickHeal(inv, 85, 80), 'small_shield', 'small shield deficit prefers mini shield');
  assert.equal(pickQuickHeal(inv, 85, 100), 'small_hp', 'small HP deficit prefers bandage');
  assert.equal(pickQuickHeal(inv, 65, 100), 'large_hp', 'medium HP deficit prefers first aid');
});

test('tryStartHeal activates immediately and completeHealUse restores last weapon slot', () => {
  const inv = createInventory();
  giveFreeroamLoadout(inv);
  inv.activeSlot = 2;
  inv.lastWeaponSlot = 1;

  assert.equal(tryStartHeal(inv, 'small_shield', 100, 100), false, 'must not start shield at full shield');
  assert.equal(tryStartHeal(inv, 'small_shield', 100, 50), true, 'starts mini shield when below max shield');
  assert.equal(inv.activeSlot, 6);
  assert.ok(inv.using && inv.using.heal === 'small_shield');

  const done = completeHealUse(inv, 100, 50);
  assert.ok(done && done.shield === 75 && done.hp === 100);
  assert.equal(inv.heals.small_shield, 0);
  assert.equal(inv.using, null);
  assert.equal(inv.activeSlot, 2, 'must auto-restore last equipped weapon after healing');

  const unarmed = createInventory();
  unarmed.heals.small_hp = 1;
  assert.equal(tryStartHeal(unarmed, 'small_hp', 60, 0), true);
  assert.equal(unarmed.activeSlot, 3);
  completeHealUse(unarmed, 60, 0);
  assert.equal(unarmed.activeSlot, 1, 'unarmed player finishing last heal resets off empty heal slot');
});

test('formatWeaponSwapPrompt distinguishes equip, rarity upgrade, and replacement target', () => {
  const inv = createInventory();
  assert.equal(formatWeaponSwapPrompt(inv, 'sniper', 'epic'), '[F] Equip Epic Sniper Rifle');

  giveFreeroamLoadout(inv);
  assert.equal(formatWeaponSwapPrompt(inv, 'ar', 'legendary'), '[F] Upgrade ↑ Legendary Assault Rifle');
  assert.equal(formatWeaponSwapPrompt(inv, 'sniper', 'rare'), '[F] Swap Rare Sniper Rifle (replaces Assault Rifle)');
  inv.activeSlot = 2;
  assert.equal(formatWeaponSwapPrompt(inv, 'smg', 'epic'), '[F] Swap Epic SMG (replaces Pump Shotgun)');
});

test('swapWeaponSlot restores lastWeaponSlot from heal slot and pickupWeapon clears reloadTotal', () => {
  const inv = createInventory();
  giveFreeroamLoadout(inv);
  inv.activeSlot = 2;
  inv.lastWeaponSlot = 1;
  assert.equal(tryStartHeal(inv, 'small_shield', 100, 50), true);
  assert.equal(inv.activeSlot, 6);

  assert.equal(swapWeaponSlot(inv), true);
  assert.equal(inv.activeSlot, 2, 'swapping off a heal slot must restore the previously held weapon slot');
  assert.equal(inv.using, null);

  const weapon = inv.slots[1];
  assert.ok(weapon);
  weapon.mag = 0;
  assert.equal(startReload(inv), true);
  assert.ok(inv.reloadTotal > 0);
  pickupWeapon(inv, 'shotgun', 'epic', 6, false);
  assert.equal(inv.reloading, 0);
  assert.equal(inv.reloadTotal, 0, 'rarity upgrade on active slot must clear reloadTotal');
});
