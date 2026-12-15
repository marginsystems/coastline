import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GROCERY_STORE } from './grocery-store.ts';
import { MALIBU } from './malibu.ts';
import { bakeRoofHeightGrid, isUnderRoof, roofOverheadAt } from './roof-cover.ts';
import { crossingPoint, townBridge } from './town.ts';
import { buildWorld } from './world.ts';

test('isUnderRoof and bakeRoofHeightGrid detect roofs over homes, market, coffee shop, and viaduct while leaving open roads exposed', () => {
  const world = buildWorld(MALIBU);

  const gx = (GROCERY_STORE.footprint.minX + GROCERY_STORE.footprint.maxX) * 0.5;
  const gz = (GROCERY_STORE.footprint.minZ + GROCERY_STORE.footprint.maxZ) * 0.5;
  assert.equal(isUnderRoof(world, gx, 1.0, gz), true);
  assert.equal(isUnderRoof(world, gx, GROCERY_STORE.height + 1.5, gz), false);

  const home = [...world.homes.values()][0];
  assert.ok(home);
  assert.equal(isUnderRoof(world, home.x, 1.0, home.z), true);

  const bridge = townBridge(world);
  assert.ok(bridge);
  const underDeck = crossingPoint(bridge, 0, 0);
  assert.equal(isUnderRoof(world, underDeck.x, 1.0, underDeck.z), true);
  assert.equal(isUnderRoof(world, underDeck.x, 8.0, underDeck.z), false);

  assert.ok(world.latigoCoffee);
  assert.equal(isUnderRoof(world, world.latigoCoffee.lot.x, 1.0, world.latigoCoffee.lot.z), true);

  const openRoad = world.loop.samples[10];
  assert.ok(openRoad);
  assert.equal(roofOverheadAt(world, openRoad.x, 1.0, openRoad.z), null);

  const grid = bakeRoofHeightGrid(world, 256);
  assert.equal(grid.data.length, 256 * 256 * 4);
  const sampleGrid = (wx: number, wz: number): number => {
    const gxIdx = Math.max(0, Math.min(grid.size - 1, Math.floor(((wx - grid.minX) / grid.spanX) * grid.size)));
    const gzIdx = Math.max(0, Math.min(grid.size - 1, Math.floor(((wz - grid.minZ) / grid.spanZ) * grid.size)));
    const o = (gzIdx * grid.size + gxIdx) * 4;
    const enc = ((grid.data[o] ?? 0) << 8) | (grid.data[o + 1] ?? 0);
    return (enc / 65535) * grid.maxHeight;
  };
  assert.ok(sampleGrid(gx, gz) >= GROCERY_STORE.height - 0.3);
  assert.ok(sampleGrid(home.x, home.z) >= 3.0);
});
