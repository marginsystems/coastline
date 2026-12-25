import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mulberry32 } from '../rng.ts';
import { blockSolidsFor } from './building-colliders.ts';
import { MALIBU } from './malibu.ts';
import { circleOutOfBox, pushFromOverlap, pushOutOfObstacle } from './push-geometry.ts';
import { obbOverlap, type Footprint } from './vehicle-contact.ts';
import { interiorRoomFor } from './world-doors.ts';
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

test('skipping walls and props out of reach finds the same deepest push as testing every one of them', () => {
  const built = buildWorld(MALIBU);
  const empty = new Map<number, number[]>();
  const bare = {
    ...built, map: { ...built.map, bounds: { minX: -Infinity, maxX: Infinity, minZ: -Infinity, maxZ: Infinity } }, mounds: [], overpassSupports: [], lampPosts: [], lampCells: empty,
    doors: { ...built.doors, defs: [], states: [], cells: empty }, interiorGlass: { ...built.interiorGlass, panes: [], cells: empty },
    structures: { ...built.structures, ramps: [], solidCells: empty, roofCells: empty },
  };
  const walls = { ...bare, scenery: { ...bare.scenery, obstacles: [] }, obstacleCells: empty };
  const random = mulberry32(90210);
  const standing = built.scenery.obstacles.flatMap((piece) =>
    piece.kind === 'tree' || piece.kind === 'building-trim' || (piece.kind === 'fixture' && !piece.mountable) ? [piece] : []);
  const places = new Map<object, number>(standing.map((piece, i) => [piece, i]));
  const standingCells = new Map([...built.obstacleCells].map(([key, list]) => [key, list.flatMap((i) => places.get(built.scenery.obstacles[i] ?? list) ?? [])]));
  const props = { ...bare, blocks: [], blockCells: empty, scenery: { ...bare.scenery, obstacles: standing }, obstacleCells: standingCells };
  const parts = built.blocks.map((block) => {
    const interior = interiorRoomFor(built, block);
    const plain = !interior && !built.structures.towers.upperSolids.has(block);
    return { block, boxes: plain ? [{ ...block, minY: -Infinity, maxY: Infinity }]
      : [...blockSolidsFor(block, interior, built.structures), ...built.storefronts.get(block)?.panes ?? []] };
  });
  const near = (from: number, to: number, margin: number) => from - margin + random() * (to - from + margin * 2);
  let wallHits = 0, propHits = 0;
  for (let i = 0; i < 6000; i++) {
    const body: Footprint | undefined = i % 2 ? { yaw: random() * 7 - 3.5, halfWidth: 0.95, halfLength: 2.35 } : undefined;
    const radius = body ? 2.6 : 0.35, height = body ? 1.4 : 1.78, bottom = i % 5 === 0 ? 3.4 : 0.1;
    const extent = body ? Math.max(radius, body.halfWidth + body.halfLength) : radius;
    const target = parts[Math.floor(random() * parts.length)]?.block;
    assert.ok(target);
    const x = near(target.minX, target.maxX, 3), z = near(target.minZ, target.maxZ, 3);
    let deepest = 0;
    for (const { block, boxes } of parts) {
      if (block.height <= bottom || x + 12 < block.minX || x - 12 > block.maxX || z + 12 < block.minZ || z - 12 > block.maxZ) continue;
      for (const box of boxes) {
        if (bottom >= box.maxY || bottom + height <= box.minY) continue;
        const push = body
          ? pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength, (box.minX + box.maxX) / 2, (box.minZ + box.maxZ) / 2, 0, (box.maxX - box.minX) / 2, (box.maxZ - box.minZ) / 2))
          : circleOutOfBox(box, x, z, radius);
        deepest = Math.max(deepest, push?.depth ?? 0);
      }
    }
    assert.equal(pushOutOfBlocks(walls, x, z, radius, bottom, height, body)?.depth ?? 0, deepest);
    if (deepest > 0) wallHits++;

    const prop = standing[Math.floor(random() * standing.length)];
    assert.ok(prop);
    const px = near(prop.x, prop.x, extent + 1), pz = near(prop.z, prop.z, extent + 1), foot = prop.y;
    let deepestProp = 0;
    for (const piece of standing) {
      if (foot >= piece.y + piece.height || foot + height < piece.y) continue;
      deepestProp = Math.max(deepestProp, pushOutOfObstacle(piece, px, pz, radius, body)?.depth ?? 0);
    }
    assert.equal(pushOutOfBlocks(props, px, pz, radius, foot, height, body)?.depth ?? 0, deepestProp);
    if (deepestProp > 0) propHits++;
  }
  assert.ok(wallHits > 1500 && propHits > 1500, `${wallHits} wall and ${propHits} prop contacts`);
});

test('a bin knocked far away blocks where it came to rest and no longer where it stood', () => {
  const built = buildWorld(MALIBU);
  const bin = built.scenery.obstacles.find((piece) => piece.kind === 'bin');
  assert.ok(bin?.kind === 'bin');
  const world = { ...built, scenery: { ...built.scenery, obstacles: [bin] }, obstacleCells: new Map<number, number[]>() };
  const cells = (x: number, z: number) => blockCellKey(Math.floor(x / OBSTACLE_GRID.cellMetres), Math.floor(z / OBSTACLE_GRID.cellMetres));
  world.obstacleCells.set(cells(bin.x, bin.z), [0]);
  const blockedBy = (x: number, z: number) => pushOutOfBlocks(world, x, z, 0.35, bin.y + 0.1, 1, { yaw: 0, halfWidth: 0.4, halfLength: 0.4 }, undefined, true)?.loose;
  assert.equal(blockedBy(bin.x, bin.z), bin);
  const rest = { x: bin.x + 9, z: bin.z - 7, yaw: 0.4, vx: 0, vz: 0, spin: 0, fallX: 0, fallZ: 1, topples: false, elapsed: 0, grade: 0, revision: 1 };
  indexLoose(world, bin, rest);
  world.looseMotions.set(bin, rest);
  try {
    assert.equal(blockedBy(rest.x, rest.z), bin);
    assert.equal(blockedBy(bin.x, bin.z), undefined);
  } finally {
    world.looseMotions.delete(bin);
  }
});
