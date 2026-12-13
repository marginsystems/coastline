import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DISPLAY_GLASS } from '../../../sim/world/building-facade.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { awningShape, planShopStreet } from '../../../sim/world/shopfronts.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { awningFrameShape, awningMaterial } from './shop-awnings.ts';
import { SHOP_SIGN } from './shop-signs.ts';
import { shopfrontPieces } from './shopfront-pieces.ts';
import type { ArchitecturePart } from './town-architecture.ts';

test('each Malibu shop keeps the lettering aspect ratio and clears the front glass with an opaque canopy', () => {
  const { units } = planShopStreet(buildWorld(MALIBU));
  const awning = awningMaterial({ seconds: { value: 0 }, gust: { value: 0 } });
  assert.ok(!awning.transparent && awning.depthWrite && awning.opacity === 1);
  assert.ok(units.length > 0);
  for (const unit of units) {
    const parts: ArchitecturePart[] = [];
    shopfrontPieces({
      add(kind, x, y, z, size, tint) { parts.push({ kind, x, y, z, size, tint, yaw: 0 }); },
      last: () => parts.at(-1), link: () => undefined,
    }, unit);
    const sign = parts.find((piece) => piece.kind === 'sign');
    assert.ok(sign);
    assert.ok(Math.abs(sign.size[0] / sign.size[1] - SHOP_SIGN.cellWidth / SHOP_SIGN.cellHeight) < 1e-6);
    assert.ok(sign.size[0] <= unit.width);
    const endGap = (unit.width - sign.size[0]) / 2 - Math.abs(sign.x - unit.u);
    assert.ok(endGap >= 0);
    const door = unit.bays.find(bay => bay.door)?.door;
    if (door && unit.width >= SHOP_SIGN.minimumSpan) {
      assert.ok(endGap >= SHOP_SIGN.clearEnd - 1e-6);
      const windows = unit.bays.filter(bay => bay.role === 'display');
      if (windows.length > 1 && unit.type === 'surf') {
        const centre = windows.reduce((sum, bay) => sum + bay.u, 0) / windows.length;
        assert.ok(Math.abs(sign.x - centre) <= Math.abs(unit.u - centre) + 1e-6);
        const offset = (centre - unit.u) * SHOP_SIGN.showcaseBias;
        assert.ok(Math.abs(sign.x - unit.u - offset) < 1e-6 || Math.abs(endGap - SHOP_SIGN.clearEnd) < 1e-6);
      } else {
        assert.ok(Math.abs(sign.x - door.u) < 1e-6 || Math.abs(endGap - SHOP_SIGN.clearEnd) < 1e-6);
        assert.ok(Math.abs(sign.x - door.u) <= Math.abs(unit.u - door.u));
      }
    } else {
      assert.equal(sign.x, unit.u);
    }
    const frame = awningFrameShape(unit);
    assert.ok(frame.setback > DISPLAY_GLASS.depth + DISPLAY_GLASS.frame / 2);
    assert.ok(frame.reach > 0 && Math.abs(frame.setback + frame.reach - awningShape(unit).reach) < 1e-6);
  }
});
