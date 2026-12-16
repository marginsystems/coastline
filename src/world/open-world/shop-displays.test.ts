import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DISPLAY_GLASS } from '../../../sim/world/building-facade.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { planShopStreet } from '../../../sim/world/shopfronts.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { displayPlacements, SHOP_DISPLAY, shopDisplayGeometry } from './shop-displays.ts';
import { ATLAS_TILE } from './shop-interiors.ts';
import { SHOPFRONT_LOOK } from './shopfront-pieces.ts';

test('all window installations fit between the room and glass, with distinct stock for each trade', () => {
  const { units } = planShopStreet(buildWorld(MALIBU));
  const tiles = Object.values(ATLAS_TILE);
  assert.equal(new Set(tiles).size, tiles.length);
  assert.ok(!tiles.includes(SHOP_DISPLAY.speakerTile));
  const placements = displayPlacements(units);
  for (const [kind, entries] of placements) {
    assert.ok(entries.length, kind);
    const geometry = shopDisplayGeometry(kind);
    const uv = geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      if (uv.getX(i) < 0) continue;
      assert.ok(uv.getX(i) < 1 && uv.getY(i) > 0 && uv.getY(i) < 1, kind);
    }
    geometry.computeBoundingBox();
    const bounds = geometry.boundingBox;
    assert.ok(bounds);
    assert.ok(bounds.min.z + SHOP_DISPLAY.offset > SHOPFRONT_LOOK.paneOutset);
    assert.ok(bounds.max.z + SHOP_DISPLAY.offset < DISPLAY_GLASS.depth - DISPLAY_GLASS.thickness / 2);
    assert.ok(bounds.max.y <= SHOP_DISPLAY.height);
    for (const { matrix, attributes } of entries) {
      const scale = matrix.getMaxScaleOnAxis();
      assert.ok(scale > 0 && scale <= 1.000001);
      if (kind === 'vinyl') assert.equal(attributes[0]?.[0], ATLAS_TILE.records);
      if (kind === 'hifi') assert.equal(attributes[0]?.[0], SHOP_DISPLAY.speakerTile);
    }
    geometry.dispose();
  }
});

test('carved accessible shop vitrines use low-profile open sill displays without tall backboards', () => {
  const world = buildWorld(MALIBU);
  const { units } = planShopStreet(world);
  const openMap = world.commercialInteriors.vitrineGlassByBay;
  const placements = displayPlacements(units, openMap);
  const sillEntries = placements.get('sill') ?? [];
  assert.ok(sillEntries.length >= 800, `expected carved vitrines to use low-profile sill displays, got ${sillEntries.length}`);
  const geo = shopDisplayGeometry('sill');
  geo.computeBoundingBox();
  const bounds = geo.boundingBox;
  assert.ok(bounds);
  assert.ok(bounds.max.y <= 0.45, `open sill display must stay low-profile without opaque backboard, got maxY=${bounds.max.y}`);
  assert.ok(bounds.min.z + SHOP_DISPLAY.offset > SHOPFRONT_LOOK.paneOutset);
  assert.ok(bounds.max.z + SHOP_DISPLAY.offset < DISPLAY_GLASS.depth - DISPLAY_GLASS.thickness / 2);
  geo.dispose();
});
