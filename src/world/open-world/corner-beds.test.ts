import assert from 'node:assert/strict';
import test from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { boundsTouch, NEIGHBORHOOD } from '../../../sim/world/neighborhoods.ts';
import { onAnyRoad } from '../../../sim/world/roads.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { cornerBeds, onCornerBed } from './corner-beds.ts';
import { clearGrass } from './grass-verge.ts';
import { bakeGrassField } from './lush-grass.ts';
import { cornerBorder } from './yard-borders.ts';

const world = buildWorld(MALIBU), planted = cornerBeds(world), beds = [...planted].flatMap(([lot, held]) => held.map((bed) => ({ lot, ...bed })));
const spots = beds.map(({ lot, bounds }) => ({ lot, bounds, points: [[bounds.minX, bounds.minZ], [bounds.maxX, bounds.minZ], [bounds.minX, bounds.maxZ], [bounds.maxX, bounds.maxZ]] as const }));

test('corner beds lie against a wall of their own house or its fence', () => {
  assert.ok(planted.size > 100, `${planted.size}`);
  for (const { lot, bounds } of beds) {
    const backing = [...lot.solids.map((solid) => solid.bounds), ...lot.walls];
    assert.ok(backing.some((wall) => boundsTouch(bounds, wall, 0.01)), `${lot.x}, ${lot.z}`);
    assert.ok(!backing.some((wall) => boundsTouch(bounds, wall, -0.02)), `${lot.x}, ${lot.z}`);
  }
});

test('no corner bed reaches a sidewalk, another garden or a building block', () => {
  for (const { lot, bounds, points } of spots) {
    for (const [x, z] of points) assert.equal(onAnyRoad(world.index, x, z, NEIGHBORHOOD.sidewalk), null, `${x}, ${z}`);
    assert.ok(!world.houseLots.some((other) => other !== lot && boundsTouch(bounds, other.yard, -0.01)));
    assert.ok(!world.blocks.some((block) => boundsTouch(bounds, block, -0.01)));
  }
});

test('nearly every corner bed grows shrubs, all inside the bed and no taller than planned', () => {
  let bare = 0;
  for (const [lot, held] of planted) {
    const crowns = cornerBorder(world, lot);
    if (crowns.length < 2) bare++;
    for (const { matrix } of crowns) {
      const x = matrix.elements[12], z = matrix.elements[14], spot = { minX: x, maxX: x, minZ: z, maxZ: z };
      assert.ok(held.some(({ bounds, tall }) => boundsTouch(spot, bounds, 0) && matrix.elements[5] <= tall[1]), `${x}, ${z}`);
    }
  }
  assert.ok(bare < planted.size * 0.05, `${bare} bare corners`);
});

test('neither the verge nor the tall grass field grows inside a bed', () => {
  const { width, height, minX, minZ, spanX, spanZ, halfData } = bakeGrassField(world), wide = spanX / (width - 1), long = spanZ / (height - 1);
  for (const { bounds } of beds) {
    for (const x of [bounds.minX + 0.01, (bounds.minX + bounds.maxX) / 2, bounds.maxX - 0.01]) for (const z of [bounds.minZ + 0.01, (bounds.minZ + bounds.maxZ) / 2, bounds.maxZ - 0.01]) {
      assert.ok(!clearGrass(world, x, z), `${x}, ${z}`);
      const col = Math.floor((x - minX) / wide), row = Math.floor((z - minZ) / long);
      for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) assert.equal(halfData[((row + j) * width + col + i) * 4 + 1], 0, `${x}, ${z}`);
      assert.ok(row + 1 < height);
    }
  }
});

test('the bed lookup agrees with the beds themselves on and around every one', () => {
  for (const { bounds } of beds) for (const [dx, dz] of [[0, 0], [1.4, 0], [-1.4, 0], [0, 1.4], [0, -1.4], [5, 5], [30, 0]] as const) for (const margin of [0, 1, 7]) {
    const x = (bounds.minX + bounds.maxX) / 2 + dx, z = (bounds.minZ + bounds.maxZ) / 2 + dz;
    const expected = beds.some((bed) => boundsTouch({ minX: x, maxX: x, minZ: z, maxZ: z }, bed.bounds, margin));
    assert.equal(onCornerBed(world, x, z, margin), expected, `${x}, ${z}`);
  }
});
