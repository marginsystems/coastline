import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seededRandom } from '../../src/world/random.ts';
import { MALIBU } from './malibu.ts';
import { cellKey, nearestRoad, onAnyRoad, ROADS, type Road, type RoadIndex } from './roads.ts';
import { buildWorld } from './world.ts';

function scanEveryCell(index: RoadIndex, x: number, z: number, reach: number): { road: Road; index: number } | null {
  const cx = Math.floor(x / ROADS.cellMetres), cz = Math.floor(z / ROADS.cellMetres);
  const rings = Math.ceil(reach / ROADS.cellMetres);
  let best: { road: Road; index: number; d2: number } | null = null;
  for (let dx = -rings; dx <= rings; dx++) {
    for (let dz = -rings; dz <= rings; dz++) {
      for (const [r, i] of index.cells.get(cellKey(cx + dx, cz + dz)) ?? []) {
        const road = index.roads[r], sample = road?.samples[i];
        if (!road || !sample) continue;
        const d2 = (sample.x - x) ** 2 + (sample.z - z) ** 2;
        if (d2 > reach * reach) continue;
        if (!best || d2 < best.d2 - ROADS.tieMetres2 || (Math.abs(d2 - best.d2) <= ROADS.tieMetres2 && road.halfWidth > best.road.halfWidth)) best = { road, index: i, d2 };
      }
    }
  }
  return best;
}

test('nearestRoad picks the same road and sample as a full scan, ties between cells included', () => {
  const { index } = buildWorld(MALIBU);
  const random = seededRandom(51);
  const samples = index.roads.flatMap((road) => road.samples);
  let compared = 0;
  for (let i = 0; i < 6000; i++) {
    const at = Math.floor(random() * (samples.length - 1));
    const a = samples[at], b = samples[at + 1];
    if (!a || !b) continue;
    const jitter = i % 3 === 0 ? 40 : 0;
    const x = i % 2 ? a.x : (a.x + b.x) / 2, z = i % 2 ? a.z : (a.z + b.z) / 2;
    const px = x + (random() - 0.5) * jitter, pz = z + (random() - 0.5) * jitter;
    const expected = scanEveryCell(index, px, pz, 30), actual = nearestRoad(index, px, pz, 30);
    assert.equal(actual?.road.id, expected?.road.id);
    assert.equal(actual?.index, expected?.index);
    compared++;
  }
  assert.ok(compared > 5000);
});

test('nearestRoad keeps the first cell when two equal roads are exactly as far away', () => {
  const { index } = buildWorld(MALIBU);
  const source = index.roads[0];
  const sample = source?.samples[0];
  assert.ok(source && sample);
  const at = (x: number, z: number, id: string): Road => ({ ...source, id, samples: [{ ...sample, x, z }] });
  const edge = ROADS.cellMetres;
  const east = at(edge + 5, 2, 'east'), west = at(edge - 5, 2, 'west');
  const pair: RoadIndex = { roads: [east, west], cells: new Map([[cellKey(1, 0), [[0, 0]]], [cellKey(0, 0), [[1, 0]]]]) };
  assert.equal(scanEveryCell(pair, edge, 2, 30)?.road.id, 'west');
  assert.equal(nearestRoad(pair, edge, 2, 30)?.road.id, 'west');
  assert.equal(onAnyRoad(pair, edge, 2)?.id, 'west');
});

test('onAnyRoad finds a road at any margin, also when it lies several cells away', () => {
  const { index } = buildWorld(MALIBU), random = seededRandom(77);
  const samples = index.roads.flatMap((road) => road.samples);
  let hits = 0, misses = 0;
  for (let i = 0; i < 400; i++) {
    const from = samples[Math.floor(random() * samples.length)];
    if (!from) continue;
    const x = from.x + (random() - 0.5) * 160, z = from.z + (random() - 0.5) * 160, margin = random() * 60;
    const near = index.roads.some((road) => road.samples.some((sample) => (sample.x - x) ** 2 + (sample.z - z) ** 2 <= (road.halfWidth + ROADS.kerbWidth + margin) ** 2));
    assert.equal(onAnyRoad(index, x, z, margin) !== null, near, `${x}, ${z} at ${margin}`);
    if (near) hits++;
    else misses++;
  }
  assert.ok(hits > 40 && misses > 40, `${hits} hits, ${misses} misses`);
});
