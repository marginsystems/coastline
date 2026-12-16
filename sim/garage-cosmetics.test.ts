import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  COSMETIC_CATALOG,
  COSMETICS_STORAGE,
  CUSTOM_PAINTS,
  computeCoupeSpecs,
  cosmeticPrice,
  emptyGarageCosmetics,
  isCosmeticOwned,
  parseGarageCosmetics,
  previewUpgradeSpecs,
  selectCosmetic,
  serializeGarageCosmetics,
} from './garage-cosmetics.ts';
import { CAR_TUNES } from './tuning.ts';
import { GARAGE_UPGRADES } from './world/garage-upgrades.ts';

test('emptyGarageCosmetics and catalog expose stock defaults, custom paints, and prices', () => {
  const empty = emptyGarageCosmetics();
  assert.deepEqual(empty, {
    paint: 'silver',
    underglow: 'off',
    rimFinish: 'alloy',
    windowTint: 'clear',
    headlightTint: 'warm',
    owned: [],
  });
  assert.equal(COSMETICS_STORAGE.storageKey, 'coastline:cosmetics:v1');
  assert.equal(COSMETICS_STORAGE.version, 1);
  assert.equal(COSMETIC_CATALOG.paint.length, 10);
  assert.equal(CUSTOM_PAINTS.length, 3);
  assert.deepEqual(CUSTOM_PAINTS.map((p) => p.id), ['sunset', 'emerald', 'midnight']);
  assert.equal(CUSTOM_PAINTS[0].swatch, '#e0583e');
  assert.equal(CUSTOM_PAINTS[1].swatch, '#1d7a5f');
  assert.equal(CUSTOM_PAINTS[2].swatch, '#3d265c');
  assert.equal(cosmeticPrice('paint', 'silver'), 0);
  assert.equal(cosmeticPrice('paint', 'olive'), 0);
  assert.equal(cosmeticPrice('paint', 'sunset'), 180);
  assert.equal(cosmeticPrice('underglow', 'off'), 0);
  assert.equal(cosmeticPrice('underglow', 'cyan'), 240);
  assert.equal(cosmeticPrice('rimFinish', 'alloy'), 0);
  assert.equal(cosmeticPrice('rimFinish', 'gold'), 160);
  assert.equal(cosmeticPrice('windowTint', 'clear'), 0);
  assert.equal(cosmeticPrice('windowTint', 'smoked'), 110);
  assert.equal(cosmeticPrice('windowTint', 'limo'), 190);
  assert.equal(cosmeticPrice('headlightTint', 'warm'), 0);
  assert.equal(cosmeticPrice('headlightTint', 'xenon'), 120);
  assert.equal(cosmeticPrice('headlightTint', 'amber'), 120);
});

test('selectCosmetic switches free stock items, enforces cash checks, and unlocks paid options once', () => {
  const initial = emptyGarageCosmetics();
  assert.equal(isCosmeticOwned(initial, 'paint', 'red'), true);
  assert.equal(isCosmeticOwned(initial, 'paint', 'sunset'), false);

  const freePick = selectCosmetic(initial, 0, 'paint', 'red');
  assert.equal(freePick.changed, true);
  assert.equal(freePick.purchased, false);
  assert.equal(freePick.cashDelta, 0);
  assert.equal(freePick.state.paint, 'red');

  const repeat = selectCosmetic(freePick.state, 500, 'paint', 'red');
  assert.equal(repeat.changed, false);
  assert.equal(repeat.purchased, false);
  assert.equal(repeat.cashDelta, 0);

  const tooPoor = selectCosmetic(freePick.state, 179, 'paint', 'sunset');
  assert.equal(tooPoor.changed, false);
  assert.equal(tooPoor.purchased, false);
  assert.equal(tooPoor.cashDelta, 0);
  assert.equal(tooPoor.state.paint, 'red');

  const bought = selectCosmetic(freePick.state, 200, 'paint', 'sunset');
  assert.equal(bought.changed, true);
  assert.equal(bought.purchased, true);
  assert.equal(bought.cashDelta, -180);
  assert.equal(bought.state.paint, 'sunset');
  assert.equal(bought.label, 'Malibu Coral');
  assert.equal(isCosmeticOwned(bought.state, 'paint', 'sunset'), true);

  const backToStock = selectCosmetic(bought.state, 0, 'paint', 'black');
  assert.equal(backToStock.changed, true);
  assert.equal(backToStock.cashDelta, 0);

  const reEquipCustom = selectCosmetic(backToStock.state, 0, 'paint', 'sunset');
  assert.equal(reEquipCustom.changed, true);
  assert.equal(reEquipCustom.purchased, false);
  assert.equal(reEquipCustom.cashDelta, 0);
  assert.equal(reEquipCustom.state.paint, 'sunset');
});

test('underglow kit unlocks once for $240 and allows free switching and toggling across all colors', () => {
  const initial = emptyGarageCosmetics();
  assert.equal(isCosmeticOwned(initial, 'underglow', 'off'), true);
  assert.equal(isCosmeticOwned(initial, 'underglow', 'cyan'), false);

  const denied = selectCosmetic(initial, 239, 'underglow', 'cyan');
  assert.equal(denied.changed, false);
  assert.equal(denied.cashDelta, 0);

  const unlocked = selectCosmetic(initial, 300, 'underglow', 'cyan');
  assert.equal(unlocked.changed, true);
  assert.equal(unlocked.purchased, true);
  assert.equal(unlocked.cashDelta, -240);
  assert.equal(unlocked.state.underglow, 'cyan');
  assert.equal(unlocked.state.owned.includes('underglow'), true);
  assert.equal(isCosmeticOwned(unlocked.state, 'underglow', 'magenta'), true);
  assert.equal(isCosmeticOwned(unlocked.state, 'underglow', 'emerald'), true);
  assert.equal(isCosmeticOwned(unlocked.state, 'paint', 'emerald'), false);

  const switched = selectCosmetic(unlocked.state, 0, 'underglow', 'magenta');
  assert.equal(switched.changed, true);
  assert.equal(switched.purchased, false);
  assert.equal(switched.cashDelta, 0);
  assert.equal(switched.state.underglow, 'magenta');

  const turnedOff = selectCosmetic(switched.state, 0, 'underglow', 'off');
  assert.equal(turnedOff.changed, true);
  assert.equal(turnedOff.purchased, false);
  assert.equal(turnedOff.cashDelta, 0);
  assert.equal(turnedOff.state.underglow, 'off');

  const backOn = selectCosmetic(turnedOff.state, 0, 'underglow', 'crimson');
  assert.equal(backOn.changed, true);
  assert.equal(backOn.purchased, false);
  assert.equal(backOn.cashDelta, 0);
  assert.equal(backOn.state.underglow, 'crimson');
});

test('rim finish, window tint, and headlight tint purchases track independently', () => {
  let state = emptyGarageCosmetics();
  const rim = selectCosmetic(state, 500, 'rimFinish', 'gold');
  assert.equal(rim.purchased, true);
  assert.equal(rim.cashDelta, -160);
  state = rim.state;

  const tint = selectCosmetic(state, 500, 'windowTint', 'limo');
  assert.equal(tint.purchased, true);
  assert.equal(tint.cashDelta, -190);
  state = tint.state;

  const head = selectCosmetic(state, 500, 'headlightTint', 'amber');
  assert.equal(head.purchased, true);
  assert.equal(head.cashDelta, -120);
  state = head.state;

  assert.equal(isCosmeticOwned(state, 'headlightTint', 'amber'), true);
  assert.equal(isCosmeticOwned(state, 'underglow', 'amber'), false);
  assert.equal(isCosmeticOwned(state, 'windowTint', 'smoked'), false);
});

test('serializeGarageCosmetics and parseGarageCosmetics roundtrip and reject invalid or unowned entries', () => {
  let state = emptyGarageCosmetics();
  state = selectCosmetic(state, 1000, 'paint', 'emerald').state;
  state = selectCosmetic(state, 1000, 'underglow', 'amber').state;
  state = selectCosmetic(state, 1000, 'rimFinish', 'chrome').state;
  state = selectCosmetic(state, 1000, 'windowTint', 'smoked').state;
  state = selectCosmetic(state, 1000, 'headlightTint', 'xenon').state;

  const raw = serializeGarageCosmetics(state);
  assert.deepEqual(parseGarageCosmetics(raw), state);

  assert.deepEqual(parseGarageCosmetics(null), emptyGarageCosmetics());
  assert.deepEqual(parseGarageCosmetics('not-json'), emptyGarageCosmetics());
  assert.deepEqual(parseGarageCosmetics(JSON.stringify({ version: 2, paint: 'red' })), emptyGarageCosmetics());

  const tampered = JSON.stringify({
    version: 1,
    paint: 'sunset',
    underglow: 'cyan',
    rimFinish: 'gold',
    windowTint: 'limo',
    headlightTint: 'xenon',
    owned: ['bogus', 'sunset', 'sunset'],
  });
  const parsed = parseGarageCosmetics(tampered);
  assert.equal(parsed.paint, 'sunset');
  assert.equal(parsed.underglow, 'off');
  assert.equal(parsed.rimFinish, 'alloy');
  assert.equal(parsed.windowTint, 'clear');
  assert.equal(parsed.headlightTint, 'warm');
  assert.deepEqual(parsed.owned, ['sunset']);
});

test('computeCoupeSpecs and previewUpgradeSpecs reflect tunes and upgrades within 0-100 integers', () => {
  const streetStock = computeCoupeSpecs(CAR_TUNES.street, []);
  const driftStock = computeCoupeSpecs(CAR_TUNES.drift, []);
  const gripStock = computeCoupeSpecs(CAR_TUNES.grip, []);

  for (const specs of [streetStock, driftStock, gripStock]) {
    for (const value of Object.values(specs)) {
      assert.equal(Number.isInteger(value), true);
      assert.ok(value >= 0 && value <= 100);
    }
  }
  assert.ok(gripStock.grip > streetStock.grip);
  assert.ok(driftStock.grip < streetStock.grip);
  assert.ok(driftStock.accel > streetStock.accel);

  for (const upgrade of GARAGE_UPGRADES) {
    const addPreview = previewUpgradeSpecs(CAR_TUNES.street, [], upgrade.id);
    const totalGain = (addPreview.preview.topSpeed - addPreview.current.topSpeed)
      + (addPreview.preview.accel - addPreview.current.accel)
      + (addPreview.preview.grip - addPreview.current.grip)
      + (addPreview.preview.brakes - addPreview.current.brakes)
      + (addPreview.preview.nitro - addPreview.current.nitro)
      + (addPreview.preview.armor - addPreview.current.armor);
    assert.ok(totalGain > 0, `expected ${upgrade.id} to raise at least one spec`);

    const removePreview = previewUpgradeSpecs(CAR_TUNES.street, [upgrade.id], upgrade.id);
    const totalDrop = (removePreview.preview.topSpeed - removePreview.current.topSpeed)
      + (removePreview.preview.accel - removePreview.current.accel)
      + (removePreview.preview.grip - removePreview.current.grip)
      + (removePreview.preview.brakes - removePreview.current.brakes)
      + (removePreview.preview.nitro - removePreview.current.nitro)
      + (removePreview.preview.armor - removePreview.current.armor);
    assert.ok(totalDrop < 0, `expected removing ${upgrade.id} to reduce at least one spec`);
  }

  const idlePreview = previewUpgradeSpecs(CAR_TUNES.street, ['ecu'], null);
  assert.deepEqual(idlePreview.preview, idlePreview.current);

  const maxed = computeCoupeSpecs(CAR_TUNES.grip, GARAGE_UPGRADES.map((u) => u.id));
  for (const value of Object.values(maxed)) {
    assert.equal(Number.isInteger(value), true);
    assert.ok(value >= 0 && value <= 100);
  }
});

test('selectCosmetic and catalog queries handle unknown ids and invalid cash safely', () => {
  const initial = emptyGarageCosmetics();
  assert.equal(isCosmeticOwned(initial, 'paint', 'does-not-exist'), false);
  assert.equal(cosmeticPrice('paint', 'does-not-exist'), 0);

  const invalidId = selectCosmetic(initial, 9999, 'paint', 'does-not-exist');
  assert.equal(invalidId.changed, false);
  assert.equal(invalidId.purchased, false);
  assert.equal(invalidId.cashDelta, 0);
  assert.equal(invalidId.label, '');

  const nanCash = selectCosmetic(initial, Number.NaN, 'paint', 'sunset');
  assert.equal(nanCash.changed, false);
  assert.equal(nanCash.purchased, false);
  assert.equal(nanCash.cashDelta, 0);

  const negCash = selectCosmetic(initial, -500, 'underglow', 'cyan');
  assert.equal(negCash.changed, false);
  assert.equal(negCash.purchased, false);
  assert.equal(negCash.cashDelta, 0);
});
