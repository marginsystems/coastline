import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boundsTouch, HOUSE_PLANS, HOUSE_STYLES, houseLotAt, inResidentialZone, NEIGHBORHOOD, NEIGHBORHOOD_ROADS, onHousePaving } from './neighborhoods.ts';
import { MALIBU } from './malibu.ts';
import { onAnyRoad, ROADS } from './roads.ts';
import { obbOverlap, VEHICLES } from './vehicle-contact.ts';
import { buildWorld } from './world.ts';

const world = buildWorld(MALIBU), lots = world.houseLots;

test('the outskirts are filled with every house design', () => {
  assert.ok(lots.length > 700, `${lots.length} lots`);
  for (const style of HOUSE_STYLES) assert.ok(lots.filter((lot) => lot.style === style).length > 20, style);
});

test('planning the same map twice gives the same houses', () => {
  assert.deepEqual(buildWorld(MALIBU).houseLots, lots);
});

test('every neighborhood street joins another road at both ends', () => {
  for (const { id, points } of NEIGHBORHOOD_ROADS) {
    for (const end of [points[0], points[points.length - 1]]) {
      assert.ok(end);
      assert.ok(world.roads.some((road) => road.id !== id && road.samples.some(({ x, z }) => Math.hypot(x - end[0], z - end[1]) < road.halfWidth)), `${id} ends in a field`);
    }
  }
});

test('houses keep off the roads and off each other', () => {
  for (const { solids, style } of lots) for (const { bounds } of solids) {
    for (const x of [bounds.minX, bounds.maxX]) for (const z of [bounds.minZ, bounds.maxZ]) {
      assert.equal(onAnyRoad(world.index, x, z, NEIGHBORHOOD.sidewalk - ROADS.kerbWidth), null, `${style} at ${x}, ${z}`);
    }
  }
  lots.forEach((lot, i) => lots.slice(i + 1).forEach((other) => {
    if (Math.hypot(lot.x - other.x, lot.z - other.z) > 50) return;
    assert.ok(!lot.solids.some((a) => other.solids.some((b) => boundsTouch(a.bounds, b.bounds, 0))));
  }));
});

test('parked cars stand on their drive, clear of the house', () => {
  const parked = lots.filter(({ car }) => car);
  assert.ok(parked.length > 100);
  for (const { car, solids } of parked) {
    assert.ok(car);
    assert.ok(onHousePaving(lots, car.x, car.z));
    assert.ok(!solids.some(({ bounds }) => boundsTouch({ minX: car.x, maxX: car.x, minZ: car.z, maxZ: car.z }, bounds, 0)));
  }
});

test('every home has a drive, and a car pulled up on it leaves the sidewalk free', () => {
  const { halfLength } = VEHICLES.sedan;
  for (const { style, drive, berth, solids } of lots) {
    assert.ok(drive, style);
    if (!berth) continue;
    assert.ok(onHousePaving(lots, berth.x, berth.z));
    const dx = Math.sin(berth.yaw) * halfLength, dz = Math.cos(berth.yaw) * halfLength;
    for (const end of [-1, 1]) {
      const x: number = berth.x + dx * end, z: number = berth.z + dz * end;
      assert.equal(onAnyRoad(world.index, x, z, NEIGHBORHOOD.sidewalk - ROADS.kerbWidth), null, `${style} at ${x.toFixed(1)}, ${z.toFixed(1)}`);
      assert.ok(!solids.some(({ bounds }) => x > bounds.minX && x < bounds.maxX && z > bounds.minZ && z < bounds.maxZ));
    }
  }
  assert.ok(lots.filter(({ berth }) => berth).length > lots.length * 0.9);
});

test('a lot is found from inside its yard and not from the sea', () => {
  const lot = lots[0];
  assert.ok(lot);
  assert.ok(houseLotAt(lots, (lot.yard.minX + lot.yard.maxX) / 2, (lot.yard.minZ + lot.yard.maxZ) / 2));
  assert.equal(houseLotAt(lots, 0, 900), null);
});

test('the margin around a yard is found across index cells', () => {
  for (const { yard } of lots) {
    const x = (yard.minX + yard.maxX) / 2, z = (yard.minZ + yard.maxZ) / 2;
    for (const [px, pz] of [[yard.minX - 0.5, z], [yard.maxX + 0.5, z], [x, yard.minZ - 0.5], [x, yard.maxZ + 0.5]] as const) assert.ok(houseLotAt(lots, px, pz, 0.6));
  }
});

test('paving is found even where a neighbouring yard overlaps it', () => {
  for (const { drive, path, pool } of lots) for (const pad of [drive, path, pool]) if (pad) assert.ok(onHousePaving(lots, pad.x, pad.z, 0.9));
});

test('blocks beside Harbor Boulevard stay industrial', () => {
  const harbor = world.roads.find(({ id }) => id === 'harbor'), heron = world.roads.find(({ id }) => id === 'heron');
  const at = (x: number, z: number) => ({ minX: x - 1, maxX: x + 1, minZ: z - 1, maxZ: z + 1 });
  const dock = harbor?.samples[300], home = heron?.samples[850];
  assert.ok(dock && home);
  assert.equal(inResidentialZone(world.index, at(dock.x, dock.z + 20)), false);
  assert.equal(inResidentialZone(world.index, at(home.x + 20, home.z)), true);
});

test('solid hedges, porch posts and chimneys leave every drive, parked car and front path open', () => {
  const { halfWidth, halfLength } = VEHICLES.sedan;
  let solids = 0;
  for (const lot of lots) {
    const near = lots.filter((other) => boundsTouch(lot.yard, other.yard, 6));
    for (const { minX, maxX, minZ, maxZ } of [...lot.hedges, ...lot.fittings]) {
      solids++;
      const covers = (x: number, z: number, yaw: number, width: number, length: number): boolean => Boolean(
        obbOverlap(x, z, yaw, width, length, (minX + maxX) / 2, (minZ + maxZ) / 2, 0, (maxX - minX) / 2, (maxZ - minZ) / 2));
      for (const { drive, berth, path } of near) {
        assert.ok(!drive || !covers(drive.x, drive.z, drive.yaw, drive.width / 2, drive.length / 2), `drive at ${drive?.x},${drive?.z}`);
        assert.ok(!berth || !covers(berth.x, berth.z, berth.yaw, halfWidth, halfLength), `car at ${berth?.x},${berth?.z}`);
        assert.ok(!covers(path.x, path.z, path.yaw, 0.45, path.length / 2), `path at ${path.x},${path.z}`);
      }
    }
  }
  assert.ok(solids > 2000);
});

test('the crown of a yard tree stops short of the walls of every house', () => {
  const houses = lots.flatMap(({ solids }) => solids.map(({ bounds }) => bounds));
  const [narrowest, widest] = NEIGHBORHOOD.treeCanopy;
  for (const { x, z, canopyRadius } of lots.flatMap(({ trees }) => trees)) {
    assert.ok(canopyRadius !== undefined && canopyRadius >= narrowest && canopyRadius <= widest);
    for (const house of houses) {
      const gap = Math.hypot(Math.max(house.minX - x, 0, x - house.maxX), Math.max(house.minZ - z, 0, z - house.maxZ));
      assert.ok(gap >= canopyRadius + NEIGHBORHOOD.treeWallGap - 1e-9, `${x.toFixed(1)}, ${z.toFixed(1)} is ${gap.toFixed(2)} m from a wall with a ${canopyRadius.toFixed(2)} m crown`);
    }
  }
});

test('every wall, chimney and step stops you where it is drawn, on houses of any size', () => {
  let checked = 0;
  for (const { style, x, z, yaw, scale, mirrored, solids, fittings } of lots) {
    const plan = HOUSE_PLANS[style], cos = Math.cos(yaw), sin = Math.sin(yaw), flip = mirrored ? -1 : 1;
    const drawn = (u: number, w: number): [number, number] => [x + (u * flip * cos + w * sin) * scale, z + (w * cos - u * flip * sin) * scale];
    const pairs = [...plan.masses.map((part, i) => [part, solids[i]?.bounds] as const), ...plan.fittings.map((part, i) => [part, fittings[i]] as const)];
    for (const [{ u0, u1, back, front }, solid] of pairs) {
      assert.ok(solid);
      const [ax, az] = drawn(u0, back), [bx, bz] = drawn(u1, front);
      for (const [stands, shown] of [[solid.minX, Math.min(ax, bx)], [solid.maxX, Math.max(ax, bx)], [solid.minZ, Math.min(az, bz)], [solid.maxZ, Math.max(az, bz)]] as const) {
        assert.ok(Math.abs(stands - shown) < 0.01, `${style} at ${x.toFixed(1)}, ${z.toFixed(1)}, scale ${scale.toFixed(3)}: solid at ${stands.toFixed(2)}, drawn at ${shown.toFixed(2)}`);
      }
      checked++;
    }
  }
  assert.ok(checked > 4000);
});

test('a back garden starts behind the house, however deep the house is', () => {
  for (const { style, garden, solids, scale } of lots) {
    assert.ok(garden.maxX - garden.minX > 1 && garden.maxZ - garden.minZ > 1);
    for (const { bounds } of solids) assert.ok(!boundsTouch(bounds, garden, -0.01), `${style} at scale ${scale.toFixed(3)} stands in its own garden`);
  }
});
