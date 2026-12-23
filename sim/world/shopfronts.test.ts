import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildingFaces, buildingFrontage, cutsStorefrontEntry, facadeCharacter, facadeWindowGrid } from './building-facade.ts';
import { MALIBU } from './malibu.ts';
import { onAnyRoad } from './roads.ts';
import { namesRealBrand, SHOP_CATALOG } from './shop-catalog.ts';
import { faceToWorld, planShopStreet, shopPavingHeight, shopfrontObstacles, SHOPFRONT, vitrineBox } from './shopfronts.ts';
import { buildWorld, pushOutOfBlocks } from './world.ts';

const world = buildWorld(MALIBU);
const street = planShopStreet(world);

test('the shop plan is deterministic for the same map', () => {
  const again = planShopStreet(buildWorld(MALIBU));
  assert.deepEqual(again.units.map((unit) => [unit.type, unit.name, unit.u, unit.bays.length]),
    street.units.map((unit) => [unit.type, unit.name, unit.u, unit.bays.length]));
});

test('every retail bay on a shop front belongs to a typed, named unit', () => {
  let checked = 0;
  for (const block of world.blocks) {
    if (block.kind !== 'shop' || block.streetBuilding) continue;
    const frontage = buildingFrontage(world, block);
    const [front] = buildingFaces(frontage);
    if (!front) continue;
    const { bays, bay, bayCentre } = facadeWindowGrid(front.span, frontage.height, facadeCharacter(block.kind, block.tone), frontage.form);
    const units = street.faces.get(block)?.get(0) ?? [];
    const covered = new Set(units.flatMap((unit) => unit.bays.map((shopBay) => shopBay.column)));
    for (let column = 0; column < bays; column++) {
      if (column === Math.floor(bays / 2) || cutsStorefrontEntry(bayCentre(column), bay, front.entryWidth)) continue;
      assert.ok(covered.has(column), `column ${column} of a shop front has no shop`);
      checked++;
    }
    for (const unit of units) {
      assert.ok(SHOP_CATALOG[unit.type].names.includes(unit.name));
      assert.ok(unit.signIndex >= 0);
    }
  }
  assert.ok(checked > 50);
});

test('the spawn street has shops on both sides of Main Street', () => {
  const garage = world.garages.find((spot) => spot.id === 'downtown');
  assert.ok(garage);
  const near = street.units.filter((unit) => Math.hypot(unit.face.x - garage.exitX, unit.face.z - garage.exitZ) < 90);
  assert.ok(near.some((unit) => unit.face.x < 0) && near.some((unit) => unit.face.x > 0));
  assert.ok(new Set(near.map((unit) => unit.type)).size >= 8);
});

test('names never repeat along a stretch of street and never name a real brand', () => {
  for (const unit of street.units) {
    assert.equal(namesRealBrand(unit.name), false);
    const twin = street.units.find((other) => other !== unit && other.name === unit.name && other.face.road === unit.face.road
      && Math.abs(other.face.along - unit.face.along) < SHOPFRONT.nameSpacing);
    assert.equal(twin, undefined, `${unit.name} repeats on ${unit.face.road}`);
  }
});

test('every display case has a solid collider at the glass', () => {
  const obstacles = shopfrontObstacles(world);
  for (const unit of street.units.slice(0, 120)) {
    for (const bay of unit.bays) {
      if (!bay.vitrine) continue;
      const box = vitrineBox(unit, bay.vitrine);
      const at = faceToWorld(unit.face, box.u, box.outset);
      assert.ok(obstacles.some((piece) => piece.kind === 'building-trim' && Math.abs(piece.x - at.x) < 1e-6 && Math.abs(piece.z - at.z) < 1e-6),
        `${unit.name} display has no collider`);
    }
  }
});

test('bistro furniture stands off the road, under the shop, and is solid in the world', () => {
  const patio = street.patio.filter((piece) => piece.kind !== 'post');
  assert.ok(patio.length > 40);
  for (const { part, unit } of patio) {
    assert.equal(onAnyRoad(world.index, part.x, part.z, 0), null);
    assert.ok(SHOP_CATALOG[unit.type].patio);
    const toWall = (part.x - unit.face.x) * Math.sin(unit.face.yaw) + (part.z - unit.face.z) * Math.cos(unit.face.yaw);
    assert.ok(toWall > SHOPFRONT.bistroSetback - 0.5 && toWall < SHOPFRONT.overhangReach);
  }
  const solids = new Set(world.scenery.obstacles);
  for (const { prop } of street.patio) {
    assert.ok(solids.has(prop));
    assert.equal(prop.kind, 'loose');
  }
});

test('sliding doors sit on the entry bays of sliding-door shops', () => {
  assert.ok(street.doors.length > 20);
  for (const door of street.doors) {
    assert.ok(door.unit.sliding && SHOP_CATALOG[door.unit.type].slidingDoor);
    assert.ok(door.unit.bays.some((bay) => bay.door?.u === door.u));
  }
});

test('every retail door has a clear approach including the last step onto the public sidewalk', () => {
  const bays = street.units.flatMap(u => u.bays.filter(b => b.door));
  assert.equal(street.entries.length, bays.length);
  assert.ok(street.entries.some(e => !e.unit.sliding && e.unit.name === 'Low Tide Boards' && e.run > SHOPFRONT.apronDepth));
  assert.equal(street.doors.length, street.entries.filter(e => e.unit.sliding).length);
  assert.ok(street.entries.filter(e => e.run > SHOPFRONT.apronDepth).length >= 780);
  for (const entry of street.entries) {
    assert.equal(street.approach.get(entry.unit), entry);
    assert.ok(entry.access.halfWidth >= entry.width / 2);
    for (const side of [-1, 1]) {
      const edge = faceToWorld(entry.unit.face, entry.u + side * (entry.width / 2 - 0.005), entry.run - 0.01);
      assert.equal(shopPavingHeight(world, edge.x, edge.z), SHOPFRONT.apronTop, entry.unit.name);
    }
    for (let d = 1; d <= entry.run + 0.45; d += 0.09) {
      const { x, z } = faceToWorld(entry.unit.face, entry.u, d);
      const where = [entry.unit.name, x, z].join(' ');
      assert.equal(pushOutOfBlocks(world, x, z, 0.43, SHOPFRONT.apronTop, 1.73), null, where);
      if (d < entry.run - 0.001) assert.equal(shopPavingHeight(world, x, z), SHOPFRONT.apronTop, where);
    }
  }
});

test('shop fronts are paved wall to sidewalk with no lawn left between the door paths or at the corners', () => {
  for (const sides of street.aprons.values()) {
    for (const [quarter, { face, depth, from, to }] of sides) {
      assert.ok(from <= -face.span / 2 && to >= face.span / 2);
      const beside = sides.get((quarter + 1) % 4);
      if (quarter % 2 === 0 && beside) assert.equal(to, face.span / 2 + beside.depth);
      for (let u = from + 0.05; u < to; u += 1.7) {
        for (const out of [0.05, depth / 2, depth - 0.05]) {
          const { x, z } = faceToWorld(face, u, out);
          assert.equal(shopPavingHeight(world, x, z), SHOPFRONT.apronTop, `${u}, ${out}`);
        }
      }
    }
  }
});
