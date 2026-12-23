import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CITY_LOT, cityLotPaved, overlapsRect, planCityLots } from './city-lots.ts';
import { insideRect } from './grocery.ts';
import { MALIBU } from './malibu.ts';
import { onAnyRoad } from './roads.ts';
import { curbHeightAt } from './street-edge.ts';
import { TOWN } from './town.ts';
import { buildWorld, surfaceAt } from './world.ts';

const world = buildWorld(MALIBU);

test('the middle of the city blocks is parking and courts, not lawn', () => {
  assert.ok(world.cityLots.length >= 18, `${world.cityLots.length} lots`);
  assert.ok(world.cityLots.some((lot) => lot.beds.length > 0) && world.cityLots.some((lot) => lot.beds.length === 0));
  for (const lot of world.cityLots) {
    assert.ok(lot.stalls.length >= 20);
    for (const { x, z } of lot.stalls) assert.equal(surfaceAt(world, x, z), 'road');
  }
});

test('lots stay clear of buildings and streets, and their pieces never overlap', () => {
  for (const lot of world.cityLots) {
    const pieces = lot.paved.map(({ rect }) => rect);
    for (const [i, rect] of pieces.entries()) {
      for (const block of world.blocks) assert.ok(!overlapsRect(rect, block));
      for (const other of pieces.slice(i + 1)) assert.ok(!overlapsRect(rect, other), JSON.stringify([rect, other]));
    }
    for (const { x, z } of lot.stalls) assert.equal(onAnyRoad(world.index, x, z, TOWN.sidewalkWidth), null);
  }
});

test('only parked cars stand on the paving, and only in the stalls', () => {
  const parked = new Set<unknown>(world.scenery.lotLife.cars.map(({ prop }) => prop));
  const stalls = world.cityLots.flatMap((lot) => lot.stalls);
  for (const obstacle of world.scenery.obstacles) {
    const { x, z, kind } = obstacle;
    if (parked.has(obstacle)) assert.ok(stalls.some((stall) => Math.hypot(stall.x - x, stall.z - z) < 0.3));
    else assert.ok(!cityLotPaved(world.cityLots, x, z), `${kind} at ${x.toFixed(1)}, ${z.toFixed(1)}`);
  }
});

test('every drive reaches a street through an open curb', () => {
  for (const lot of world.cityLots) {
    assert.ok(lot.entries.length >= 2);
    for (const entry of lot.entries) {
      const road = world.roads.find(({ id }) => id === entry.road);
      assert.ok(road);
      const dx = lot.axis === 'x' ? Math.sign(entry.x - (lot.site.minX + lot.site.maxX) / 2) : 0;
      const dz = lot.axis === 'z' ? Math.sign(entry.z - (lot.site.minZ + lot.site.maxZ) / 2) : 0;
      for (let step = -4; step < 6; step += 0.25) {
        for (const side of [-1, 0, 1]) {
          const across = side * (CITY_LOT.aisle / 2 - 0.6);
          const x = entry.x + dx * step + dz * across, z = entry.z + dz * step + dx * across;
          assert.ok(curbHeightAt(world, x, z) < 0.06, `${entry.road} curb ${curbHeightAt(world, x, z)} at ${x.toFixed(1)}, ${z.toFixed(1)}`);
          for (const o of world.scenery.obstacles) {
            if (o.kind === 'tree' || !('halfWidth' in o)) continue;
            assert.ok(Math.hypot(o.x - x, o.z - z) > Math.min(o.halfWidth, o.halfLength) + 0.05, `${o.kind} ${'model' in o ? o.model : ''} blocks ${entry.road} at ${x.toFixed(1)}, ${z.toFixed(1)}`);
          }
        }
      }
    }
  }
});

test('a row with stalls at one end only opens onto the street at that end', () => {
  const shop = world.blocks.find((block) => block.kind === 'shop' && !block.residence && !block.streetBuilding);
  assert.ok(shop);
  const [west = 0, east = 0] = [...world.map.avenues].sort((a, b) => a - b), [street = 0, south = 0] = [...world.map.streets].sort((a, b) => a - b);
  const corner = 14, middle = street + 25, north = 2 * middle - south;
  const columns = [{ minX: west + corner, maxX: west + corner + 12 }, { minX: east - corner - 12, maxX: east - corner }];
  const rows = [{ minZ: street + corner, maxZ: street + corner + 1 }, { minZ: middle + 1, maxZ: south - corner }];
  const blocks = columns.flatMap((column) => rows.map((row) => ({ ...shop, ...column, ...row })));
  const [lot] = planCityLots({ ...world.map, streets: [north, south] }, world.index, blocks, TOWN.sidewalkWidth);
  assert.ok(lot && lot.axis === 'z' && lot.modules.length > 0);
  assert.equal(lot.entries.length, lot.modules.length);
  for (const { x, z } of lot.entries) {
    assert.ok(z > middle && lot.paved.some(({ surface, rect }) => surface === 'asphalt' && insideRect(rect, x, z, 0.01)), `${x.toFixed(1)}, ${z.toFixed(1)}`);
  }
});
