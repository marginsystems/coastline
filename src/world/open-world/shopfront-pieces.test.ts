import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildingFaces, buildingFrontage, DISPLAY_GLASS, facadeTrim } from '../../../sim/world/building-facade.ts';
import { COMMERCIAL_INTERIOR } from '../../../sim/world/commercial-interiors.ts';
import { shatterInteriorGlass } from '../../../sim/world/interior-glass.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { awningShape, planShopStreet, SHOPFRONT } from '../../../sim/world/shopfronts.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { awningFrameShape, awningMaterial } from './shop-awnings.ts';
import { buildShopRoomBoxes, type KitBox } from './shop-interior-kits.ts';
import { SHOP_SIGN } from './shop-signs.ts';
import { entryMount, SHOPFRONT_LOOK, shopfrontPieces } from './shopfront-pieces.ts';
import type { ArchitecturePart } from './town-architecture.ts';
import { createVitrineGlassRegistry } from './town-commercial-shell.ts';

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

test('every shop door and sidelight clears the masonry in front of the building', () => {
  const world = buildWorld(MALIBU);
  const { entries, units } = planShopStreet(world);
  assert.equal(entries.length, units.length);
  const checked = new Set<boolean>();
  for (const { unit, u, width } of entries) {
    const front = buildingFrontage(world, unit.face.block);
    const side = buildingFaces(front)[unit.face.quarter];
    assert.ok(side);
    const parts: ArchitecturePart[] = [];
    shopfrontPieces({
      add(kind, x, y, z, size, tint) { parts.push({ kind, x, y, z, size, tint, yaw: 0 }); },
      last: () => parts.at(-1), link: () => undefined,
    }, unit);
    const pane = parts.find(part => part.kind === 'interior' && Math.abs(u - part.x) < width / 2);
    assert.ok(pane);
    const mount = entryMount(unit);
    assert.equal(pane.z, mount + SHOPFRONT_LOOK.paneOutset);
    for (const part of facadeTrim(unit.face.block, side, front.height, front.form)) {
      if (Math.abs(pane.x - part.u) >= (pane.size[0] + part.size[0]) / 2) continue;
      if (part.y - part.size[1] / 2 >= unit.head) continue;
      assert.ok(part.outset + part.size[2] / 2 < pane.z, unit.name);
    }
    const leaf = parts.find(part => Math.abs(part.x - u) < 1e-6 && part.z > pane.z &&
      (unit.sliding ? part.kind === 'metal' && part.y < SHOPFRONT.apronTop + SHOPFRONT_LOOK.sliderSill : part.kind === 'window' && part.y < unit.head / 2));
    assert.ok(leaf, unit.name);
    assert.ok(leaf.z + leaf.size[2] / 2 < DISPLAY_GLASS.depth);
    checked.add(unit.sliding);
  }
  assert.equal(checked.size, 2);
});

test('carved shop vitrines link to interiorGlass shatter listeners and every shop room is furnished', () => {
  const world = buildWorld(MALIBU);
  const vitrineGlass = createVitrineGlassRegistry(world);
  const bean = world.commercialInteriors.shops.find((s) => s.unit.name === 'Bean Shore Coffee' && Math.round(s.x) === 15 && Math.round(s.z) === 275);
  assert.ok(bean);
  const parts: ArchitecturePart[] = [];
  shopfrontPieces(
    {
      add(kind, x, y, z, size, tint) { parts.push({ kind, x, y, z, size, tint, yaw: 0 }); },
      last: () => parts.at(-1),
      link: () => undefined,
    },
    bean.unit,
    true,
    vitrineGlass.forUnit(bean.unit),
  );
  const broken: ArchitecturePart[] = [];
  vitrineGlass.sync((piece) => broken.push(piece));
  const entryBay = bean.unit.bays.find((b) => b.role === 'entry');
  assert.ok(entryBay);
  const leftSideId = vitrineGlass.forUnit(bean.unit).idFor(entryBay.column, -1);
  const rightSideId = vitrineGlass.forUnit(bean.unit).idFor(entryBay.column, 1);
  assert.ok(leftSideId !== undefined && rightSideId !== undefined, 'Bean Shore Coffee entry sidelights must be carved and breakable');
  assert.equal(shatterInteriorGlass(world.interiorGlass, leftSideId), true);
  assert.ok(broken.length >= 1, 'shattering an entry sidelight must mark its window pane broken');

  const sunrise = world.commercialInteriors.shops.find((s) => s.unit.name === 'Sunrise Rye' && Math.round(s.x) === 15 && Math.round(s.z) === 275);
  assert.ok(sunrise);
  const sunriseParts: ArchitecturePart[] = [];
  shopfrontPieces(
    {
      add(kind, x, y, z, size, tint) { sunriseParts.push({ kind, x, y, z, size, tint, yaw: 0 }); },
      last: () => sunriseParts.at(-1),
      link: () => undefined,
    },
    sunrise.unit,
    true,
    vitrineGlass.forUnit(sunrise.unit),
  );
  const vitrineBay = sunrise.unit.bays.find((b) => b.vitrine && vitrineGlass.forUnit(sunrise.unit).idFor(b.column) !== undefined);
  assert.ok(vitrineBay);
  const paneId = vitrineGlass.forUnit(sunrise.unit).idFor(vitrineBay.column);
  assert.ok(paneId !== undefined);
  const beforeCount = broken.length;
  assert.equal(shatterInteriorGlass(world.interiorGlass, paneId), true);
  assert.ok(broken.length - beforeCount >= 3, 'shattering a carved shop vitrine must mark front and side window panes broken');

  for (const room of world.commercialInteriors.shops) {
    const boxes: KitBox[] = [];
    buildShopRoomBoxes(room, boxes);
    assert.ok(boxes.length >= 25, `${room.unit.name} should have a furnished interior, got ${boxes.length} boxes`);
  }
});

test('no bare ground shows between the sidewalk and the floor of a shop you can enter', () => {
  const { shops } = buildWorld(MALIBU).commercialInteriors;
  assert.ok(shops.length > 0);
  for (const room of shops) {
    const parts: ArchitecturePart[] = [];
    shopfrontPieces({
      add(kind, x, y, z, size, tint) { parts.push({ kind, x, y, z, size, tint, yaw: 0 }); },
      last: () => parts.at(-1), link: () => undefined,
    }, room.unit, true);
    const sills = parts.filter((part) => part.kind === 'paving'), doors = room.unit.bays.flatMap((bay) => bay.door ? [bay.door] : []);
    assert.equal(sills.length, doors.length);
    sills.forEach((sill, i) => {
      assert.deepEqual([sill.x, sill.size[0]], [doors[i]?.u, doors[i]?.width]);
      assert.ok(sill.z + sill.size[2] / 2 > 0 && sill.z - sill.size[2] / 2 < -COMMERCIAL_INTERIOR.wall - 0.02, room.unit.name);
      const top = sill.y + sill.size[1] / 2;
      assert.ok(top > SHOPFRONT.apronTop && top - COMMERCIAL_INTERIOR.floorTopY < 0.02);
    });
  }
});
