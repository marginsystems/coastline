import assert from 'node:assert/strict';
import test from 'node:test';
import { MALIBU } from './malibu.ts';
import { boundsTouch, houseLotAt, type Bounds } from './neighborhoods.ts';
import { onAnyRoad } from './roads.ts';
import { obstacleBounds } from './street-scenery.ts';
import { buildWorld } from './world.ts';
import { padBounds, planYards, YARD_LIFE, YARD_SHAPES, yardFrame, yardSolids, type YardKind, type YardPiece } from './yard-life.ts';

const world = buildWorld(MALIBU), { yards } = world.scenery;

function plotOf({ kind, x, z, yaw }: YardPiece): Bounds {
  const [width, length] = YARD_SHAPES[kind].plot, quarter = Math.round(yaw / (Math.PI / 2)) * Math.PI / 2;
  return padBounds({ x, z, yaw: quarter, width, length });
}

test('most walled gardens get a patio and every kind of yard piece appears', () => {
  const walled = world.houseLots.filter(({ walls }) => walls.length > 0).length;
  const count = (kind: YardKind): number => yards.filter((piece) => piece.kind === kind).length;
  assert.ok(count('patio') > walled * 0.85, `${count('patio')} of ${walled}`);
  for (const kind of ['patio', 'grill', 'loungers', 'shed', 'swings', 'trampoline', 'beds', 'line', 'firepit'] as const) assert.ok(count(kind) > 100, `${kind} ${count(kind)}`);
});

test('yard solids never stand in a house, a pool, a road or another object', () => {
  const solids = new Set(yards.flatMap(yardSolids).map(({ x, z }) => `${x},${z}`));
  const own = world.scenery.obstacles.filter((obstacle) => obstacle.kind === 'fixture' && solids.has(`${obstacle.x},${obstacle.z}`));
  assert.equal(own.length, solids.size);
  const mine = new Set<unknown>(own), cell = 16, cells = new Map<string, Bounds[]>();
  const keys = ({ minX, maxX, minZ, maxZ }: Bounds): string[] => {
    const found: string[] = [];
    for (let i = Math.floor(minX / cell); i <= Math.floor(maxX / cell); i++) for (let j = Math.floor(minZ / cell); j <= Math.floor(maxZ / cell); j++) found.push(`${i},${j}`);
    return found;
  };
  const standing = [
    ...world.scenery.obstacles.filter((obstacle) => !mine.has(obstacle)).map(obstacleBounds), ...world.blocks,
    ...world.houseLots.flatMap((lot) => [...lot.solids.map(({ bounds }) => bounds), ...lot.pool ? [padBounds(lot.pool)] : []]),
  ];
  for (const bounds of standing) for (const key of keys(bounds)) cells.set(key, [...cells.get(key) ?? [], bounds]);
  for (const solid of own) {
    const bounds = obstacleBounds(solid);
    for (const key of keys(bounds)) for (const other of cells.get(key) ?? []) assert.ok(!boundsTouch(bounds, other, 0), `${solid.x.toFixed(1)}, ${solid.z.toFixed(1)}`);
    assert.equal(onAnyRoad(world.index, solid.x, solid.z, 1), null);
  }
});

test('pieces of one yard keep apart and stay inside their garden', () => {
  const byLot = new Map<unknown, YardPiece[]>();
  for (const piece of yards) {
    const lot = houseLotAt(world.houseLots, piece.x, piece.z, 0);
    assert.ok(lot, `${piece.kind} at ${piece.x}, ${piece.z}`);
    const plot = plotOf(piece), { garden } = lot;
    assert.ok(plot.minX > garden.minX - 0.01 && plot.maxX < garden.maxX + 0.01 && plot.minZ > garden.minZ - 0.01 && plot.maxZ < garden.maxZ + 0.01, `${piece.kind} at ${piece.x}, ${piece.z}`);
    byLot.set(lot, [...byLot.get(lot) ?? [], piece]);
  }
  for (const pieces of byLot.values()) for (const [i, piece] of pieces.entries()) for (const other of pieces.slice(i + 1)) {
    assert.ok(!boundsTouch(plotOf(piece), plotOf(other), YARD_LIFE.gaps.piece / 2), `${piece.kind} and ${other.kind} at ${piece.x}, ${piece.z}`);
  }
});

test('planning yards moves nothing that was already in the world and repeats exactly', () => {
  const solids = yards.flatMap(yardSolids), { groves, lawnTrees, trees } = world.scenery, later = groves.length + lawnTrees.length;
  const obstacles = world.scenery.obstacles.slice(0, -later);
  const before = obstacles.slice(0, obstacles.length - solids.length);
  assert.deepEqual(obstacles.slice(before.length), solids);
  assert.deepEqual(planYards(world, trees.slice(0, -later), before.map(obstacleBounds)), yards);
  assert.deepEqual(buildWorld(MALIBU).scenery.yards, yards);
});

test('a yard frame runs from the house towards the back wall', () => {
  for (const lot of world.houseLots.slice(0, 40)) {
    const frame = yardFrame(lot), garden = frame.span(lot.garden), house = lot.solids.map(({ bounds }) => frame.span(bounds));
    assert.ok(garden.d0 >= Math.max(...house.map(({ d0 }) => d0)) - 0.01);
    assert.ok(garden.d1 > garden.d0);
    const { x, z } = frame.at(garden.u0, garden.d1);
    assert.ok(boundsTouch({ minX: x, maxX: x, minZ: z, maxZ: z }, lot.garden, 0.01));
  }
});
