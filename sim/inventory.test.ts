import assert from 'node:assert/strict';
import { test } from 'node:test';
import { completeHealUse, createInventory, giveFreeroamLoadout, pickQuickHeal, tryStartHeal } from './inventory.ts';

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
});
