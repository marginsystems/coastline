import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from './malibu.ts';
import { boundsTouch, NEIGHBORHOOD, type GardenStrip, type HouseLot } from './neighborhoods.ts';
import { indexRoads, nearestRoad } from './roads.ts';
import { obstacleBounds } from './street-scenery.ts';
import { buildWorld } from './world.ts';
import { closeYards, openYardSides, YARD_FENCES } from './yard-fences.ts';
import { padBounds, yardFrame } from './yard-life.ts';

const world = buildWorld(MALIBU), lots = world.houseLots, walls = lots.flatMap((lot) => lot.walls);
const added = lots.flatMap((lot) => {
  const frame = yardFrame(lot), start = frame.span(lot.garden).d0 - YARD_FENCES.beside;
  const strips = lot.walls.filter((wall) => Math.abs(frame.span(wall).d0 - start) < 1e-6);
  return strips.length > 0 ? [{ lot, strips }] : [];
});
const withoutAdded = (lot: HouseLot, strips: readonly GardenStrip[]): HouseLot => ({ ...lot, walls: lot.walls.filter((wall) => !strips.includes(wall)) });

test('no walled back yard is left open where no neighbour stands beside it', () => {
  assert.ok(added.length > 80, `${added.length}`);
  for (const lot of lots) assert.deepEqual(openYardSides(lot, lots), [], `${lot.x}, ${lot.z}`);
  for (const { lot, strips } of added) assert.ok(openYardSides(withoutAdded(lot, strips), lots).length > 0, `${lot.x}, ${lot.z}`);
});

test('each added fence joins the back wall and its return piece meets the house', () => {
  for (const { lot, strips } of added) {
    const frame = yardFrame(lot), back = lot.walls.filter((wall) => !strips.includes(wall));
    for (const strip of strips) {
      const { u0, u1, d0, d1 } = frame.span(strip), at = `${lot.x}, ${lot.z}`;
      if (d1 - d0 > u1 - u0) assert.ok(back.some((wall) => boundsTouch(strip, wall, 0.01)), at);
      else {
        assert.ok(lot.solids.some(({ bounds }) => boundsTouch(strip, bounds, 0.01)), at);
        assert.ok(strips.some((other) => other !== strip && boundsTouch(strip, other, 0.01)), at);
      }
    }
  }
});

test('a house almost as wide as its garden still gets the piece that closes the last gap', () => {
  const entry = added.find(({ lot, strips }) => strips.length === 2 && openYardSides(withoutAdded(lot, strips), lots).length === 1);
  const run = entry?.strips[0], solid = entry?.lot.solids[0];
  assert.ok(entry && run && solid);
  const { lot, strips } = entry, frame = yardFrame(lot), { u0, u1, d0 } = frame.span(run), side = u0 + u1 < 0 ? -1 : 1;
  const face = side < 0 ? u1 + 0.2 : u0 - 0.2, wide = { ...solid, bounds: frame.box(Math.min(0, face), Math.max(0, face), d0 - 5, d0 + 0.5) };
  const closed = closeYards(world.index, [{ ...withoutAdded(lot, strips), solids: [...lot.solids, wide] }, ...lots.filter((other) => other !== lot)], [])[0];
  assert.ok(closed);
  assert.ok(closed.walls.some((wall) => boundsTouch(wall, wide.bounds, 0.01) && boundsTouch(wall, run, 0.01)));
});

test('added fences keep off sidewalks, drives, paths, pools, houses and standing scenery', () => {
  const standing = world.scenery.obstacles.map((thing) => thing.kind === 'signal-mast' || thing.kind === 'beach-sign' ? { minX: thing.x, maxX: thing.x, minZ: thing.z, maxZ: thing.z } : obstacleBounds(thing));
  for (const { lot, strips } of added) for (const strip of strips) {
    const at = `${strip.minX}, ${strip.minZ}`;
    for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
      const hit = nearestRoad(world.index, strip.minX + (strip.maxX - strip.minX) * i / 10, strip.minZ + (strip.maxZ - strip.minZ) * j / 10, 20);
      assert.ok(!hit || hit.distance > hit.road.halfWidth + NEIGHBORHOOD.sidewalk, at);
    }
    for (const pad of [lot.drive, lot.path, lot.pool]) assert.ok(!pad || !boundsTouch(strip, padBounds(pad), 0), at);
    for (const { solids } of lots) for (const { bounds } of solids) assert.ok(!boundsTouch(strip, bounds, -0.02), at);
    for (const thing of standing) {
      if (!boundsTouch(strip, thing, -0.02)) continue;
      assert.ok(walls.some((wall) => Math.abs(wall.minX - thing.minX) + Math.abs(wall.minZ - thing.minZ) + Math.abs(wall.maxX - thing.maxX) + Math.abs(wall.maxZ - thing.maxZ) < 0.01), at);
    }
  }
});

test('closing the yards twice adds nothing more', () => {
  assert.deepEqual(closeYards(world.index, lots, world.blocks.filter(({ kind }) => kind !== 'house')), lots);
});

test('a yard whose fence line would cross a building, a pool or a road stays open', () => {
  const entry = added.find(({ lot, strips }) => openYardSides(withoutAdded(lot, strips), lots).length === 1), strip = entry?.strips[0], street = world.roads[0];
  assert.ok(entry && strip && street);
  const open = withoutAdded(entry.lot, entry.strips), others = lots.filter((other) => other !== entry.lot), x = (strip.minX + strip.maxX) / 2, z = (strip.minZ + strip.maxZ) / 2;
  const fences = (lot: HouseLot, blocks: readonly GardenStrip[], index = world.index): number => (closeYards(index, [lot, ...others], blocks)[0]?.walls.length ?? 0) - open.walls.length;
  assert.equal(fences(open, []), entry.strips.length);
  assert.equal(fences(open, [strip]), 0);
  assert.equal(fences({ ...open, pool: { x, z, yaw: 0, width: 2, length: 2 } }, []), 0);
  const from = street.samples[Math.floor(street.samples.length / 2)];
  assert.ok(from);
  const across = { ...street, samples: street.samples.map((sample) => ({ ...sample, x: sample.x - from.x + x, z: sample.z - from.z + z })) };
  assert.equal(fences(open, [], indexRoads([across])), 0);
});
