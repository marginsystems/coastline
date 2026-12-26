import assert from 'node:assert/strict';
import test from 'node:test';
import { hillsHeightAt } from '../../../sim/world/mound-height.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { onAnyRoad } from '../../../sim/world/roads.ts';
import { inPark } from '../../../sim/world/town-planting.ts';
import { buildWorld, sandStartAt } from '../../../sim/world/world.ts';
import { OPEN_LAND, openLandMap, openLandUniforms, openStand, planOpenBrush, surveyOpenLand, wildnessAt } from './open-land.ts';

const world = buildWorld(MALIBU), land = surveyOpenLand(world), shrubs = planOpenBrush(world);

test('gardens, blocks and parks stay lawn and the land beyond the last street goes wild', () => {
  for (const { yard } of world.houseLots) assert.equal(wildnessAt(land, (yard.minX + yard.maxX) / 2, (yard.minZ + yard.maxZ) / 2), 0);
  for (const block of world.blocks) assert.equal(wildnessAt(land, (block.minX + block.maxX) / 2, (block.minZ + block.maxZ) / 2), 0);
  for (const [x, z] of world.map.parks) assert.equal(wildnessAt(land, x, z), 0);
  assert.equal(wildnessAt(land, -480, -690), 1);
  assert.equal(wildnessAt(land, world.map.bounds.minX - 3000, world.map.bounds.minZ - 3000), 1);
});

test('lawn turns wild gradually', () => {
  const { cell, wild: [near, far] } = OPEN_LAND, steepest = 1.5 / (far - near) * cell * Math.SQRT2 * 1.1;
  for (let j = 1; j < land.rows; j++) for (let i = 1; i < land.columns; i++) {
    const here = land.wild[j * land.columns + i] ?? 0;
    assert.ok(Math.abs(here - (land.wild[j * land.columns + i - 1] ?? 0)) <= steepest);
    assert.ok(Math.abs(here - (land.wild[(j - 1) * land.columns + i] ?? 0)) <= steepest);
  }
});

test('open brush keeps to wild flat ground off roads, parks and sand', () => {
  assert.ok(shrubs.length > 5000 && shrubs.length < 16000, `${shrubs.length} shrubs`);
  for (const { x, z } of shrubs) {
    assert.ok(wildnessAt(land, x, z) >= OPEN_LAND.brush.leastWild);
    assert.ok(!onAnyRoad(world.index, x, z, OPEN_LAND.brush.roadMargin) && !inPark(world, x, z));
    assert.ok(z <= sandStartAt(world, x) - OPEN_LAND.brush.sandMargin);
    assert.ok(hillsHeightAt(world.mounds, x, z) <= OPEN_LAND.brush.moundRise);
  }
  assert.deepEqual(planOpenBrush(world), shrubs);
});

test('most open brush grows in stands with clear ground between them', () => {
  const standing = shrubs.filter(({ x, z }) => openStand(x, z) > 0.3).length;
  assert.ok(standing / shrubs.length > 0.8);
  let covered = 0, spots = 0;
  for (let x = -1400; x < 1400; x += 23) for (let z = -700; z < 300; z += 23) { spots++; covered += openStand(x, z) > 0.3 ? 1 : 0; }
  assert.ok(covered / spots > 0.08 && covered / spots < 0.35, `${covered / spots}`);
});

test('the ground and the grass blades read one shared survey', () => {
  assert.equal(openLandUniforms(world).uOpenLand.value, openLandMap(world));
  const pixels = openLandMap(world).image.data;
  assert.equal(pixels?.length, land.columns * land.rows * 2);
});
