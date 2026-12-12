import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ARMORY_RULES,
  GARAGE_ARMORY,
  applyArmoryPurchase,
  evaluateArmoryOffer,
} from './garage-armory.ts';
import { createInventory, giveFreeroamLoadout, HEALS } from './inventory.ts';
import { AMMO, WEAPONS } from './weapons.ts';

test('GARAGE_ARMORY exposes all four weapon offers and four supply offers', () => {
  assert.deepEqual(
    GARAGE_ARMORY.map((item) => item.id),
    ['weapon-ar', 'weapon-smg', 'weapon-shotgun', 'weapon-sniper', 'ammo-refill', 'big-shield', 'medkit', 'wood-pack'],
  );
  assert.deepEqual(ARMORY_RULES.upgradePrices, [160, 240, 360, 520]);
});

test('buying an unowned weapon equips uncommon tier into empty slot or active slot with starter ammo', () => {
  const inv = createInventory();
  const evalSmg = evaluateArmoryOffer(inv, 0, 179, 'weapon-smg');
  assert.equal(evalSmg.price, 180);
  assert.equal(evalSmg.available, true);
  assert.equal(evalSmg.affordable, false);
  assert.equal(evalSmg.maxed, false);

  const failed = applyArmoryPurchase(inv, 0, 179, 'weapon-smg');
  assert.equal(failed.ok, false);
  assert.equal(failed.cashSpent, 0);
  assert.equal(inv.slots[0], null);

  const buySmg = applyArmoryPurchase(inv, 0, 500, 'weapon-smg');
  assert.equal(buySmg.ok, true);
  assert.equal(buySmg.cashSpent, 180);
  assert.equal(buySmg.materialsDelta, 0);
  assert.deepEqual(inv.slots[0], { id: 'smg', rarity: 'uncommon', mag: WEAPONS.smg.mag });
  assert.equal(inv.activeSlot, 1);
  assert.equal(inv.ammo.light, AMMO.light.pickup);

  const buySniper = applyArmoryPurchase(inv, 0, 500, 'weapon-sniper');
  assert.equal(buySniper.ok, true);
  assert.equal(buySniper.cashSpent, 340);
  assert.deepEqual(inv.slots[1], { id: 'sniper', rarity: 'uncommon', mag: WEAPONS.sniper.mag });
  assert.equal(inv.activeSlot, 2);
  assert.equal(inv.ammo.heavy, AMMO.heavy.pickup);

  const replaceActive = applyArmoryPurchase(inv, 0, 500, 'weapon-ar');
  assert.equal(replaceActive.ok, true);
  assert.equal(replaceActive.cashSpent, 220);
  assert.deepEqual(inv.slots[0], { id: 'smg', rarity: 'uncommon', mag: WEAPONS.smg.mag });
  assert.deepEqual(inv.slots[1], { id: 'ar', rarity: 'uncommon', mag: WEAPONS.ar.mag });
  assert.equal(inv.activeSlot, 2);
  assert.equal(inv.ammo.medium, AMMO.medium.pickup);

  inv.activeSlot = 5;
  inv.lastWeaponSlot = 0;
  const replaceLastWeapon = applyArmoryPurchase(inv, 0, 500, 'weapon-shotgun');
  assert.equal(replaceLastWeapon.ok, true);
  assert.equal(replaceLastWeapon.cashSpent, 240);
  assert.deepEqual(inv.slots[0], { id: 'shotgun', rarity: 'uncommon', mag: WEAPONS.shotgun.mag });
  assert.deepEqual(inv.slots[1], { id: 'ar', rarity: 'uncommon', mag: WEAPONS.ar.mag });
  assert.equal(inv.activeSlot, 1);
  assert.equal(inv.ammo.shells, AMMO.shells.pickup);
});

test('carrying a weapon switches its offer to rarity upgrades through legendary and then disables it', () => {
  const inv = createInventory();
  giveFreeroamLoadout(inv);
  assert.equal(inv.slots[0]?.id, 'ar');
  assert.equal(inv.slots[0]?.rarity, 'common');
  inv.reloading = 1.2;
  inv.reloadTotal = 2.0;

  const tooPoorUpgrade = applyArmoryPurchase(inv, 0, 159, 'weapon-ar');
  assert.equal(tooPoorUpgrade.ok, false);
  assert.equal(tooPoorUpgrade.cashSpent, 0);
  assert.equal(inv.slots[0]?.rarity, 'common');
  assert.equal(inv.reloading, 1.2);

  const expectedSteps = [
    { next: 'uncommon', price: 160 },
    { next: 'rare', price: 240 },
    { next: 'epic', price: 360 },
    { next: 'legendary', price: 520 },
  ] as const;

  for (const step of expectedSteps) {
    const view = evaluateArmoryOffer(inv, 0, step.price, 'weapon-ar');
    assert.equal(view.available, true);
    assert.equal(view.affordable, true);
    assert.equal(view.maxed, false);
    assert.equal(view.price, step.price);
    assert.equal(view.nextRarity, step.next);

    const res = applyArmoryPurchase(inv, 0, step.price, 'weapon-ar');
    assert.equal(res.ok, true);
    assert.equal(res.cashSpent, step.price);
    assert.equal(inv.slots[0]?.rarity, step.next);
    assert.equal(inv.slots[0]?.mag, WEAPONS.ar.mag);
    assert.equal(inv.reloading, 0);
  }

  const slotTwoUpgrade = applyArmoryPurchase(inv, 0, 500, 'weapon-shotgun');
  assert.equal(slotTwoUpgrade.ok, true);
  assert.equal(slotTwoUpgrade.cashSpent, 160);
  assert.equal(inv.slots[1]?.rarity, 'uncommon');
  assert.equal(inv.slots[0]?.rarity, 'legendary');

  const maxedView = evaluateArmoryOffer(inv, 0, 5000, 'weapon-ar');
  assert.equal(maxedView.maxed, true);
  assert.equal(maxedView.available, false);
  assert.equal(maxedView.affordable, false);
  assert.equal(maxedView.actionLabel, 'Maxed');

  const blocked = applyArmoryPurchase(inv, 0, 5000, 'weapon-ar');
  assert.equal(blocked.ok, false);
  assert.equal(blocked.cashSpent, 0);
});

test('supply offers refill ammo, add shields and medkits up to caps, and clamp wood pack to 999', () => {
  const inv = createInventory();
  const refill = applyArmoryPurchase(inv, 0, 200, 'ammo-refill');
  assert.equal(refill.ok, true);
  assert.equal(refill.cashSpent, 120);
  assert.equal(inv.ammo.light, AMMO.light.max);
  assert.equal(inv.ammo.medium, AMMO.medium.max);
  assert.equal(inv.ammo.shells, AMMO.shells.max);
  assert.equal(inv.ammo.heavy, AMMO.heavy.max);

  const fullAmmo = evaluateArmoryOffer(inv, 0, 1000, 'ammo-refill');
  assert.equal(fullAmmo.maxed, true);
  assert.equal(fullAmmo.available, false);
  assert.equal(applyArmoryPurchase(inv, 0, 1000, 'ammo-refill').ok, false);

  for (let i = 0; i < HEALS.large_shield.cap; i++) {
    const res = applyArmoryPurchase(inv, 0, 200, 'big-shield');
    assert.equal(res.ok, true);
    assert.equal(res.cashSpent, 140);
  }
  assert.equal(inv.heals.large_shield, HEALS.large_shield.cap);
  assert.equal(evaluateArmoryOffer(inv, 0, 1000, 'big-shield').maxed, true);
  assert.equal(applyArmoryPurchase(inv, 0, 1000, 'big-shield').ok, false);

  for (let i = 0; i < HEALS.medkit.cap; i++) {
    const res = applyArmoryPurchase(inv, 0, 200, 'medkit');
    assert.equal(res.ok, true);
    assert.equal(res.cashSpent, 160);
  }
  assert.equal(inv.heals.medkit, HEALS.medkit.cap);
  assert.equal(evaluateArmoryOffer(inv, 0, 1000, 'medkit').maxed, true);
  assert.equal(applyArmoryPurchase(inv, 0, 1000, 'medkit').ok, false);

  const wood1 = applyArmoryPurchase(inv, 250, 200, 'wood-pack');
  assert.equal(wood1.ok, true);
  assert.equal(wood1.cashSpent, 100);
  assert.equal(wood1.materialsDelta, 300);

  const woodClamped = applyArmoryPurchase(inv, 850, 200, 'wood-pack');
  assert.equal(woodClamped.ok, true);
  assert.equal(woodClamped.cashSpent, 100);
  assert.equal(woodClamped.materialsDelta, 149);

  const woodFull = evaluateArmoryOffer(inv, 999, 500, 'wood-pack');
  assert.equal(woodFull.maxed, true);
  assert.equal(woodFull.available, false);
  assert.equal(applyArmoryPurchase(inv, 999, 500, 'wood-pack').ok, false);
});
