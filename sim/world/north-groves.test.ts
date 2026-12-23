import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from './malibu.ts';
import { NORTH_GROVES, plantNorthGroves } from './north-groves.ts';
import { onAnyRoad } from './roads.ts';
import { blocksNear, buildWorld } from './world.ts';

const world = buildWorld(MALIBU), trees = plantNorthGroves(world);

test('groves fill the land behind the last street without long bare stretches', () => {
  assert.ok(trees.length > 120 && trees.length < 320, String(trees.length));
  const across = trees.map(({ x }) => x).sort((a, b) => a - b);
  for (let i = 1; i < across.length; i++) assert.ok((across[i] ?? 0) - (across[i - 1] ?? 0) < 90);
  assert.ok(trees.every(({ z }) => z < -640));
  assert.ok(trees.every((tree) => world.scenery.trees.some(({ x, z }) => x === tree.x && z === tree.z)));
});

test('grove trees keep off the road and give each trunk room', () => {
  for (const [index, tree] of trees.entries()) {
    assert.ok(!onAnyRoad(world.index, tree.x, tree.z, NORTH_GROVES.roadGap));
    assert.equal([...blocksNear(world, tree.x, tree.z, NORTH_GROVES.blockGap)].length, 0);
    for (const other of trees.slice(index + 1)) assert.ok(Math.hypot(other.x - tree.x, other.z - tree.z) >= NORTH_GROVES.trunkGap);
  }
});

test('the same map always grows the same groves', () => {
  assert.deepEqual(plantNorthGroves(buildWorld(MALIBU)), trees);
});
