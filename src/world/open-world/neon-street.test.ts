import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildWorld } from '../../../sim/world/world.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { planShopStreet } from '../../../sim/world/shopfronts.ts';
import { SHOP_TYPES } from '../../../sim/world/shop-catalog.ts';
import { fasciaTop, NEON_STREET, NEON_WORDS, neonAirDensity, neonTone, planNeonBlades } from './neon-street.ts';

const units = planShopStreet(buildWorld(MALIBU)).units;

test('every trade has a short neon word', () => {
  for (const type of SHOP_TYPES) assert.match(NEON_WORDS[type], /^[A-Z]{2,8}$/);
});

test('blade signs hang above the fascia and below the roof', () => {
  const blades = planNeonBlades(units);
  assert.ok(blades.length > units.length * 0.15, `${blades.length} of ${units.length}`);
  for (const blade of blades) {
    assert.ok(blade.y - blade.height / 2 >= fasciaTop(blade.unit) + NEON_STREET.blade.rise - 1e-6);
    assert.ok(blade.y + blade.height / 2 <= blade.unit.face.block.height);
  }
});

test('the street mixes every tone', () => {
  assert.equal(new Set(units.map((unit) => neonTone(unit))).size, NEON_STREET.tones.length);
});

test('a neon sign never fades out before the wall it hangs on, and shines through rain', () => {
  for (const fog of [0.0004, 0.0008, 0.0034, 0.00587]) assert.ok(neonAirDensity(fog) < fog);
  assert.equal(neonAirDensity(0.00587), NEON_STREET.air.haze);
});
