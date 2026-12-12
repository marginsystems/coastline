import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { SHOP_SIGN_NAMES } from '../../../sim/world/shop-catalog.ts';
import { planShopStreet } from '../../../sim/world/shopfronts.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import type { ArchitecturePart } from './town-architecture.ts';
import { glassLettering } from './shop-glass.ts';
import { shopfrontPieces } from './shopfront-pieces.ts';

test('signwriting follows one linked pane per business and stays off moving entry leaves', () => {
  const street = planShopStreet(buildWorld(MALIBU));
  let signed = 0;
  for (const unit of street.units) {
    const parts: ArchitecturePart[] = [];
    const linked = new Set<ArchitecturePart>();
    shopfrontPieces({
      add(kind, x, y, z, size, tint) { parts.push({ kind, x, y, z, size, tint, yaw: 0 }); },
      last: () => parts.at(-1), link: (_, glass) => linked.add(glass),
    }, unit);
    let letters = 0, hours = 0;
    for (const piece of parts) {
      const code = glassLettering.get(piece);
      if (code === undefined) continue;
      assert.equal(piece.kind, 'window');
      assert.ok(linked.has(piece));
      if (code === -1) hours++;
      else {
        letters++;
        assert.equal(SHOP_SIGN_NAMES[code - 1], unit.name);
      }
    }
    assert.equal(hours, unit.sliding ? 0 : 1);
    assert.equal(letters, unit.type !== 'gallery' && unit.bays.some(bay => bay.vitrine) ? 1 : 0);
    signed += letters;
  }
  assert.ok(signed > 0);
});
