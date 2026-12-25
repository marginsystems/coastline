import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cityLotPaved } from './city-lots.ts';
import { LAWN_TREES, plantLawnTrees } from './lawn-trees.ts';
import { MALIBU } from './malibu.ts';
import { onParkPath } from './park-paths.ts';
import { onAnyRoad } from './roads.ts';
import { obstacleBounds } from './street-scenery.ts';
import { inside } from './town-groves.ts';
import { inRampApproach } from './town-planting.ts';
import { blocksNear, buildWorld } from './world.ts';

const L = LAWN_TREES, world = buildWorld(MALIBU), { lawnTrees, groves, trees, obstacles } = world.scenery;
const first = trees.length - groves.length - lawnTrees.length, start = obstacles.length - groves.length - lawnTrees.length;

test('lawn trees stand beside gardens in both neighbourhoods', () => {
  assert.ok(lawnTrees.length > 1000 && lawnTrees.length < 1700, String(lawnTrees.length));
  assert.ok(lawnTrees.filter(({ x }) => x < -392).length > 150);
  for (const { x, z } of lawnTrees) assert.ok(world.houseLots.some(({ yard }) => inside(yard, x, z, L.yardReach)), `${x}, ${z}`);
});

test('lawn trees keep off sidewalks, gardens, paths, paving, jumps and buildings', () => {
  for (const { x, z } of lawnTrees) {
    const at = `${x}, ${z}`;
    assert.ok(!onAnyRoad(world.index, x, z, L.roadGap), at);
    assert.ok(!world.houseLots.some(({ yard }) => inside(yard, x, z, L.yardGap)), at);
    assert.ok(!onParkPath(world.trails, x, z, L.trailGap) && !cityLotPaved(world.cityLots, x, z, L.pavingGap) && !inRampApproach(world, x, z), at);
    for (const id of blocksNear(world, x, z, L.wallGap)) {
      const block = world.blocks[id];
      assert.ok(!block || !inside(block, x, z, L.wallGap), at);
    }
  }
});

test('lawn tree trunks stop cars, touch nothing that stood there first and leave room between all trees', () => {
  const trunks = obstacles.slice(start, start + lawnTrees.length), standing = obstacles.slice(0, start).map(obstacleBounds);
  assert.deepEqual(trunks.map(({ kind, x, z }) => [kind, x, z]), lawnTrees.map(({ x, z }) => ['tree', x, z]));
  assert.deepEqual(trees.slice(first, first + lawnTrees.length), lawnTrees);
  for (const tree of lawnTrees) {
    const { x, z } = tree;
    assert.ok(!standing.some((solid) => inside(solid, x, z, L.solidGap)), `${x}, ${z}`);
    for (const other of trees) assert.ok(other === tree || Math.hypot(other.x - x, other.z - z) >= L.trunkGap, `${x}, ${z}`);
  }
});

test('the same map always grows the same lawn trees', () => {
  const standing = trees.slice(0, first), solids = obstacles.slice(0, start).map(obstacleBounds), open = (): boolean => false;
  assert.deepEqual(plantLawnTrees(world, standing, solids, open), plantLawnTrees(world, standing, solids, open));
  assert.deepEqual(buildWorld(MALIBU).scenery.lawnTrees, lawnTrees);
});
