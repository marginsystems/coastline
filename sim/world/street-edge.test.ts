import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from './malibu.ts';
import { roadSample, type Road } from './roads.ts';
import { curbHeightAt, streetEdgeCuts } from './street-edge.ts';
import { TOWN } from './town.ts';
import { buildWorld } from './world.ts';

const world = buildWorld(MALIBU);

function streetPoint(road: Road, s: number, out: number, side = 1): { x: number; z: number } {
  const sample = roadSample(road, Math.round(s / road.spacing));
  const lateral = side * (road.halfWidth + out);
  return { x: sample.x + sample.nx * lateral, z: sample.z + sample.nz * lateral };
}

function firstStreet(): Road {
  const road = [...streetEdgeCuts(world).keys()].find((candidate) => candidate.id === 'street-120');
  assert.ok(road);
  return road;
}

test('a full-height curb rises from the gutter to the sidewalk and ends at the verge', () => {
  const road = firstStreet();
  const height = (out: number, side = 1): number => {
    const { x, z } = streetPoint(road, 60, out, side);
    return curbHeightAt(world, x, z);
  };
  assert.equal(height(-0.5), 0);
  assert.ok(height(0.02) < height(0.06));
  assert.ok(Math.abs(height(0.15) - TOWN.curbHeight) < 1e-6);
  for (const side of [-1, 1]) assert.ok(height(1.5, side) > 0.11 && height(1.5, side) <= TOWN.curbHeight);
  assert.equal(height(TOWN.sidewalkWidth + 0.2), 0);
});

test('the curb drops to a rolled lip at junctions and crossings', () => {
  const road = firstStreet();
  const cuts = streetEdgeCuts(world).get(road);
  assert.ok(cuts);
  const junction = cuts.junctions.find(([at]) => at > 100 && at < road.length - 100);
  assert.ok(junction);
  const lowered = streetPoint(road, junction[0] + junction[1] - 0.5, 0.15);
  assert.ok(curbHeightAt(world, lowered.x, lowered.z) < 0.03);
  const crossingRoad = [...streetEdgeCuts(world)].find(([, edge]) => edge.crossings.length > 0);
  assert.ok(crossingRoad);
  const [crossed, edge] = crossingRoad;
  const crossing = edge.crossings[0];
  assert.ok(crossing);
  const ramp = streetPoint(crossed, crossing[0], 0.15);
  assert.ok(curbHeightAt(world, ramp.x, ramp.z) < 0.03);
});

test('only streets carry curbs', () => {
  for (const road of world.roads) {
    if (road.kind === 'street') continue;
    const sample = roadSample(road, Math.round(road.samples.length / 3));
    const lateral = road.halfWidth + 1;
    assert.equal(curbHeightAt(world, sample.x + sample.nx * lateral, sample.z + sample.nz * lateral), 0, road.id);
  }
});
