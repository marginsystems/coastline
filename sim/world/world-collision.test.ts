import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from './malibu.ts';
import { buildWorld, indexLoose, obstaclesNear } from './world.ts';
import { blockCellKey, OBSTACLE_GRID, pushOutOfBlocks } from './world-collision.ts';

test('moving obstacles cross negative and positive grid edges without stale or duplicate candidates', () => {
  const world = buildWorld(MALIBU);
  const prop = world.scenery.obstacles.find((o) => o.kind === 'bin');
  assert.ok(prop?.kind === 'bin');
  const index = world.scenery.obstacles.indexOf(prop);
  const size = OBSTACLE_GRID.cellMetres;
  let previous = prop.x;
  let previousZ = prop.z;
  for (const x of [-size * 12, size * 12, 0]) {
    const z = -x;
    indexLoose(world, prop, { x, z, yaw: 0, vx: 0, vz: 0, spin: 0, fallX: 0, fallZ: 1, topples: false, elapsed: 0, grade: 0, revision: 1 });
    assert.equal(obstaclesNear(world, previous, previousZ, 0).includes(index), false);
    assert.equal(obstaclesNear(world, x, z, 1).filter((i) => i === index).length, 1);
    for (const offset of [-0.01, 0.01]) assert.ok(obstaclesNear(world, x + offset, z - offset, 0).includes(index));
    previous = x;
    previousZ = z;
  }
});

test('multi-cell collision checks preserve first contact and revisit changed cell contents', () => {
  const world = buildWorld(MALIBU);
  const bin = world.scenery.obstacles.find((piece) => piece.kind === 'bin');
  assert.ok(bin && bin.kind === 'bin');
  const a = { ...bin, x: -0.1, z: 0, y: 0, yaw: 0 };
  const b = { ...a, x: 0.1 };
  const cells = new Map([[blockCellKey(-1, -1), [0, 1]], [blockCellKey(0, 0), [1, 0]]]);
  const scene = { ...world, scenery: { ...world.scenery, obstacles: [a, b] }, obstacleCells: cells };
  const query = () => pushOutOfBlocks(scene, 0, 0, 0.35, 0, 1, undefined, undefined, true);
  const first = query();
  assert.ok(first);
  assert.deepEqual(query(), first);
  cells.delete(blockCellKey(-1, -1));
  const second = query();
  assert.ok(second);
  assert.notDeepEqual(second, first);
  assert.deepEqual(query(), second);
});
