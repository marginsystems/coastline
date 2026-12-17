import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createRapierPhysics } from '../physics.ts';
import { malibuGroundAt } from '../world.ts';
import { COMMERCIAL_INTERIOR } from './commercial-layout.ts';
import { MALIBU } from './malibu.ts';
import { RESIDENCE_INTERIOR, lotLocalToWorld } from './residence-interiors.ts';
import { nearestRoad, roadSample, type Road } from './roads.ts';
import { faceToWorld } from './shopfronts.ts';
import { curbHeightAt, houseDrivewayHeightAt, STREET_EDGE_PROFILE, streetEdgeCuts } from './street-edge.ts';
import { TOWN } from './town.ts';
import { buildWorld, surfaceBelow } from './world.ts';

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

test('residential house driveways register curb cuts and lower curb height smoothly', () => {
  const cuts = streetEdgeCuts(world);
  const lotsWithDrive = world.houseLots.filter((lot) => lot.drive !== null);
  assert.ok(lotsWithDrive.length > 20, 'expected Malibu residential lots with driveways');
  let checked = 0;
  for (const lot of lotsWithDrive.slice(0, 25)) {
    const drive = lot.drive;
    if (!drive) continue;
    const hit = nearestRoad(world.index, drive.x, drive.z, 26);
    if (!hit || hit.road.kind !== 'street') continue;
    const side = hit.lateral < 0 ? -1 : 1;
    const roadCuts = cuts.get(hit.road)?.drives[side] ?? [];
    assert.ok(roadCuts.length > 0, `expected drive cut registered on ${hit.road.id}`);
    const pt = roadSample(hit.road, hit.index);
    const curbX = pt.x + pt.nx * side * (hit.road.halfWidth + 1.2);
    const curbZ = pt.z + pt.nz * side * (hit.road.halfWidth + 1.2);
    const curbY = curbHeightAt(world, curbX, curbZ);
    assert.ok(curbY <= 0.04, `expected lowered curb at house driveway (${curbY})`);
    assert.equal(houseDrivewayHeightAt(world, drive.x, drive.z), STREET_EDGE_PROFILE.houseDrivePadY);
    checked++;
  }
  assert.ok(checked >= 15, `expected to verify at least 15 house driveways (checked ${checked})`);
});

test('shops, lobbies, and residences expose matching interior floor heights and continuous curb colliders', async () => {
  await RAPIER.init();
  const phys = createRapierPhysics(RAPIER, world);
  try {
    assert.ok(world.commercialInteriors.shops.length > 0);
    for (const shop of world.commercialInteriors.shops.slice(0, 8)) {
      const inside = faceToWorld(shop, (shop.uMin + shop.uMax) * 0.5, -Math.min(2.0, shop.depth * 0.5));
      const g = malibuGroundAt(world, inside.x, inside.z);
      const surf = surfaceBelow(world, inside.x, 1.0, inside.z, 2.0);
      const ray = phys.groundRay(inside.x, 1.0, inside.z, 2.0);
      assert.ok(Math.abs(g - COMMERCIAL_INTERIOR.floorTopY) < 0.005, `shop ${shop.unit.name} groundAt=${g}`);
      assert.ok(surf !== null && Math.abs(surf - COMMERCIAL_INTERIOR.floorTopY) < 0.005, `shop ${shop.unit.name} surfaceBelow=${surf}`);
      assert.ok(ray !== null && Math.abs(ray - COMMERCIAL_INTERIOR.floorTopY) < 0.015, `shop ${shop.unit.name} rapier groundRay=${ray}`);
    }
    const house = world.residenceInteriors.lots.find((entry) => entry.lot.drive !== null);
    assert.ok(house, 'expected a residential lot with interior');
    const living = lotLocalToWorld(house.lot, -2.5, -5.0);
    const livingG = malibuGroundAt(world, living.x, living.z);
    const livingRay = phys.groundRay(living.x, 1.0, living.z, 2.0);
    assert.ok(Math.abs(livingG - RESIDENCE_INTERIOR.floorTopY) < 0.005, `residence floor groundAt=${livingG}`);
    assert.ok(livingRay !== null && Math.abs(livingRay - RESIDENCE_INTERIOR.floorTopY) < 0.015, `residence floor ray=${livingRay}`);

    const avenue = world.roads.find((r) => r.kind === 'street' && r.length > 100);
    assert.ok(avenue);
    for (let s = 20; s <= 64; s += 2) {
      const pt = roadSample(avenue, Math.round(s / avenue.spacing));
      const x = pt.x + pt.nx * (avenue.halfWidth + 1.2);
      const z = pt.z + pt.nz * (avenue.halfWidth + 1.2);
      const expected = curbHeightAt(world, x, z);
      if (expected < 0.14) continue;
      const hit = phys.groundRay(x, 1.0, z, 2.0);
      assert.ok(hit !== null && Math.abs(hit - expected) < 0.025, `sidewalk gap at s=${s}: expected=${expected} hit=${hit}`);
    }
  } finally {
    phys.dispose();
  }
});
