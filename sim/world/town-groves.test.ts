import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cityLotPaved } from './city-lots.ts';
import { MALIBU } from './malibu.ts';
import { onParkPath } from './park-paths.ts';
import { onAnyRoad } from './roads.ts';
import { obstacleBounds } from './street-scenery.ts';
import { plantTownGroves, TOWN_GROVES } from './town-groves.ts';
import { inRampApproach } from './town-planting.ts';
import { blocksNear, buildWorld } from './world.ts';

const G = TOWN_GROVES, world = buildWorld(MALIBU), { groves, trees, obstacles } = world.scenery;
const touches = ({ minX, maxX, minZ, maxZ }: { minX: number; maxX: number; minZ: number; maxZ: number }, x: number, z: number, gap: number): boolean =>
  x > minX - gap && x < maxX + gap && z > minZ - gap && z < maxZ + gap;

test('groves stand in the parks and on the leftover land behind the houses', () => {
  assert.ok(groves.length > 600 && groves.length < 900, String(groves.length));
  const within = (minX: number, maxX: number, minZ: number, maxZ: number): number => groves.filter(({ x, z }) => x > minX && x < maxX && z > minZ && z < maxZ).length;
  for (const [x, z] of MALIBU.parks) assert.ok(within(x - 92, x + 92, z - 92, z + 92) > 30, `park at ${x}, ${z}`);
  for (const [name, count] of [['garage block', within(-192, -8, 128, 312)], ['shop block', within(-392, -208, 328, 508)], ['east field', within(1108, 1372, 12, 124)], ['west field', within(408, 632, 12, 130)]] as const) {
    assert.ok(count >= 8, `${name} has ${count}`);
  }
});

test('grove trees keep off roads, paths, paving, jumps, buildings and gardens', () => {
  for (const { x, z } of groves) {
    const at = `${x}, ${z}`;
    assert.ok(!onAnyRoad(world.index, x, z, G.roadGap), at);
    assert.ok(!onParkPath(world.trails, x, z, G.trailGap) && !cityLotPaved(world.cityLots, x, z, G.pavingGap) && !inRampApproach(world, x, z), at);
    for (const id of blocksNear(world, x, z, G.wallGap)) {
      const block = world.blocks[id];
      assert.ok(!block || !touches(block, x, z, G.wallGap), at);
    }
    assert.ok(!G.courts.some((court) => touches(court, x, z, 0)), at);
    assert.ok(!world.houseLots.some(({ yard }) => touches(yard, x, z, G.yardGap)), at);
  }
});

test('grove trunks stop cars, touch nothing that stood there first and leave room between them', () => {
  const trunks = obstacles.slice(-groves.length), standing = obstacles.slice(0, -groves.length).map(obstacleBounds);
  assert.deepEqual(trunks.map(({ kind, x, z }) => [kind, x, z]), groves.map(({ x, z }) => ['tree', x, z]));
  assert.deepEqual(trees.slice(-groves.length), groves);
  for (const [i, { x, z }] of groves.entries()) {
    assert.ok(!standing.some((solid) => touches(solid, x, z, G.solidGap)), `${x}, ${z}`);
    for (const other of groves.slice(i + 1)) assert.ok(Math.hypot(other.x - x, other.z - z) >= G.trunkGap);
  }
});

test('each park keeps an open meadow in the middle', () => {
  for (const [px, pz] of MALIBU.parks) assert.ok(groves.every(({ x, z }) => Math.hypot(x - px, z - pz) >= G.meadow));
});

test('the same map always grows the same groves', () => {
  const standing = trees.slice(0, -groves.length), solids = obstacles.slice(0, -groves.length).map(obstacleBounds), open = (): boolean => false;
  assert.deepEqual(plantTownGroves(world, standing, solids, open), plantTownGroves(world, standing, solids, open));
  assert.deepEqual(buildWorld(MALIBU).scenery.groves, groves);
});
