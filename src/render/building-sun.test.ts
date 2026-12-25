import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import { Vector3 } from 'three';
import { LATIGO_LOTS, openingFrontPoint } from '../../sim/world/latigo-opening.ts';
import { MALIBU } from '../../sim/world/malibu.ts';
import { TOWN_SUN } from '../../sim/world/town-weather.ts';
import { buildWorld } from '../../sim/world/world.ts';
import { BUILDING_SUN, BUILDING_SUN_DIRECTION, BUILDING_SUN_RIGHT, BUILDING_SUN_UP, unpackBuildingSun } from './building-sun.ts';

const encodedParts = BUILDING_SUN.files.map((file) => readFileSync(new URL(`../../public/${file}`, import.meta.url)));
const payload = gunzipSync(Buffer.concat(encodedParts));
const { atlas, depth } = unpackBuildingSun(Uint8Array.from(payload).buffer);
const slots = new Map(atlas.pages.map((page) => [page.slice(0, 2).join(','), page]));

const project = (p: Vector3): readonly [number, number] =>
  [p.dot(BUILDING_SUN_RIGHT) / BUILDING_SUN.metres, p.dot(BUILDING_SUN_UP) / BUILDING_SUN.metres];

function occluderDistance(point: Vector3): number {
  const [x, y] = project(point);
  const col = Math.floor(x), row = Math.floor(y);
  const page = slots.get(`${col},${row}`);
  assert.ok(page, 'the building is in a Cycles atlas page');
  const size = BUILDING_SUN.tile - BUILDING_SUN.guard * 2;
  const px = page[2] + Math.floor((x - col) * size) + BUILDING_SUN.guard;
  const py = page[3] + Math.floor((y - row) * size) + BUILDING_SUN.guard;
  const index = (py * atlas.width + px) * 2;
  const encoded = (depth[index] ?? 0) * 256 + (depth[index + 1] ?? 0);
  return encoded === 0 ? 0 : page[4] + (encoded - 1) * atlas.depthStep - point.dot(BUILDING_SUN_DIRECTION);
}

test('the fixed sun bake covers every Malibu building at the runtime sun angle', () => {
  assert.deepEqual(atlas.basis[2], TOWN_SUN);
  assert.ok(atlas.width <= 4096 && atlas.height <= 4096);
  assert.ok(atlas.depthStep < BUILDING_SUN.comparisonBias);
  for (const block of buildWorld(MALIBU).blocks) {
    const centre = new Vector3((block.minX + block.maxX) / 2, Math.min(1, block.height / 2), (block.minZ + block.maxZ) / 2);
    const page = project(centre).map(Math.floor).join(',');
    assert.ok(slots.has(page), `${block.kind} at ${centre.x}, ${centre.z} is missing its Cycles page`);
  }
});

test('the Latigo Coffee awning casts a baked shadow down the wall with a sunlit strip below', () => {
  const { x, z } = openingFrontPoint(LATIGO_LOTS[0], -5, 0.052);
  const upper = occluderDistance(new Vector3(x, 2.58, z));
  const lower = occluderDistance(new Vector3(x, 1.4, z));
  assert.ok(upper > 1.5 && upper < 2.2);
  assert.ok(lower < BUILDING_SUN.comparisonBias);
});

test('the opening crosswalk catches low sun before the first block of shade', () => {
  for (const z of [220, 212, 204]) {
    assert.ok(occluderDistance(new Vector3(-2.7, 0.1, z)) < BUILDING_SUN.comparisonBias);
  }
  assert.ok(occluderDistance(new Vector3(-2.7, 0.1, 190)) > 20);
});

test('low sun along a blank side wall lights it evenly instead of in stripes', () => {
  const { x, z, width, depth: reach } = LATIGO_LOTS[0], wall = new Vector3(0, 0, 1);
  const steepness = -wall.dot(BUILDING_SUN_RIGHT) / wall.dot(BUILDING_SUN_DIRECTION);
  const slope = Math.max(-BUILDING_SUN.planeSlopeLimit, Math.min(BUILDING_SUN.planeSlopeLimit, steepness));
  const texel = BUILDING_SUN.metres / (BUILDING_SUN.tile - BUILDING_SUN.guard * 2);
  for (let along = -reach / 2 + 1; along < reach / 2 - 1; along += 0.1) {
    const point = new Vector3(x + along, 1.8, z + width / 2 + 0.01);
    const column = point.dot(BUILDING_SUN_RIGHT) / texel, fromCentre = Math.floor(column) + 0.5 - column;
    const shade = occluderDistance(point) - fromCentre * slope * texel;
    assert.ok(shade < BUILDING_SUN.comparisonBias, `${along.toFixed(1)} m along the wall is ${shade.toFixed(2)} m in shade`);
  }
});
