import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRng } from '../rng.ts';
import { assignParkingStall, buildLeisureStrollLoop, buildParkingIndex, sampleStrollLoop } from './citizen-parking.ts';
import { MALIBU } from './malibu.ts';
import { townCrossings } from './town.ts';
import { buildWorld, pushOutOfBlocks } from './world.ts';

const world = buildWorld(MALIBU);
const crossings = townCrossings(world);
const index = buildParkingIndex(world, crossings);

test('buildParkingIndex creates hundreds of collision-free grocery lot and curbside stalls clear of intersections', () => {
  const lotCount = index.stalls.filter((s) => s.kind === 'lot').length;
  const curbCount = index.stalls.filter((s) => s.kind === 'curb').length;
  assert.ok(lotCount >= 40, `expected >= 40 open grocery lot stalls, got ${lotCount}`);
  assert.ok(curbCount >= 800, `expected >= 800 curbside stalls, got ${curbCount}`);

  for (let i = 0; i < index.stalls.length; i += 7) {
    const st = index.stalls[i];
    if (!st) continue;
    assert.equal(pushOutOfBlocks(world, st.x, st.z, 1.0, 0, 1.8), null, `stall ${st.id} overlaps solid building`);
  }
});

test('assignParkingStall spreads citizens into distinct nearby stalls before sharing', () => {
  const usage = new Map<number, number>();
  const picked = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const st = assignParkingStall(index, 0, 240, usage, 0, 240, 0);
    assert.ok(st.id >= 0);
    picked.add(st.id);
  }
  assert.equal(picked.size, 12, 'expected 12 nearby citizens to spread across 12 distinct parking stalls');
});

test('buildLeisureStrollLoop creates a closed walking loop starting and ending beside the parked stall', () => {
  const usage = new Map<number, number>();
  const park = assignParkingStall(index, 0, 240, usage, 0, 240, 0);
  const loop = buildLeisureStrollLoop(world, park, 12, 260, createRng(42));
  assert.ok(loop.totalLength > 35, `expected stroll loop > 35 m, got ${loop.totalLength}`);

  const start = sampleStrollLoop(loop, 0);
  const mid = sampleStrollLoop(loop, 0.5);
  const pause = sampleStrollLoop(loop, 0.32);
  const end = sampleStrollLoop(loop, 1);

  assert.equal(start.walking, true);
  assert.equal(mid.walking, true);
  assert.equal(pause.walking, false);
  assert.equal(pause.speed, 0);
  assert.ok(Math.hypot(end.x - start.x, end.z - start.z) < 0.25, 'loop must return to parked stall');
  assert.ok(Math.hypot(mid.x - start.x, mid.z - start.z) > 8, 'loop must actually walk out away from car');

  for (const center of [0.32, 0.68]) {
    const before = sampleStrollLoop(loop, center - 0.062);
    const during = sampleStrollLoop(loop, center);
    const after = sampleStrollLoop(loop, center + 0.062);
    assert.ok(Math.hypot(during.x - before.x, during.z - before.z) < 1.0, 'pause entry must stay continuous with walk');
    assert.ok(Math.hypot(after.x - during.x, after.z - during.z) < 1.0, 'pause exit must stay continuous with walk');
  }
});
