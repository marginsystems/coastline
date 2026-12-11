import assert from 'node:assert/strict';
import { test } from 'node:test';
import { namesRealBrand, REAL_BRANDS, SHOP_CATALOG, SHOP_SIGN_NAMES, SHOP_TYPES } from './shop-catalog.ts';

test('the catalog offers at least twelve shop types, each with its own look', () => {
  assert.ok(SHOP_TYPES.length >= 12);
  const fascias = new Set(SHOP_TYPES.map((type) => `${SHOP_CATALOG[type].fascia}-${SHOP_CATALOG[type].ink}`));
  assert.equal(fascias.size, SHOP_TYPES.length);
  for (const type of SHOP_TYPES) assert.ok(SHOP_CATALOG[type].names.length >= 6, `${type} has too few names`);
});

test('every shop name is unique and fictional', () => {
  assert.equal(new Set(SHOP_SIGN_NAMES).size, SHOP_SIGN_NAMES.length);
  for (const name of SHOP_SIGN_NAMES) assert.equal(namesRealBrand(name), false, `${name} reads as a real brand`);
});

test('the brand guard catches real names regardless of case', () => {
  assert.ok(REAL_BRANDS.length > 40);
  assert.equal(namesRealBrand('STARBUCKS Reserve'), true);
  assert.equal(namesRealBrand('the home depot'), true);
  assert.equal(namesRealBrand('Morning Tide Bakery'), false);
});

test('sliding doors and patios go to the shop types that use them', () => {
  assert.ok(SHOP_CATALOG.pharmacy.slidingDoor && SHOP_CATALOG.market.slidingDoor);
  assert.ok(SHOP_CATALOG.cafe.patio && SHOP_CATALOG.deli.patio && SHOP_CATALOG.icecream.patio);
  assert.equal(SHOP_CATALOG.bikes.slidingDoor, false);
});
