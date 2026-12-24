import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { LOT_LIFE } from '../../../sim/world/city-lot-life.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { TOWN } from '../../../sim/world/town.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { LOT_LIFE_LOOK, castsLotShadow, lotPoleGeometry, lotPoolSpan, splitLotCars } from './city-lot-life.ts';

const world = buildWorld(MALIBU), cars = world.scenery.lotLife.cars;

test('only a handful of close cars are drawn in full detail', () => {
  for (const { prop } of cars.filter((_, i) => i % 25 === 0)) {
    const { near, far } = splitLotCars(cars, prop.x, prop.z);
    assert.ok(near.length > 0 && near.length <= LOT_LIFE_LOOK.mostNear);
    assert.equal(new Set([...near, ...far]).size, near.length + far.length);
    for (const car of near) assert.ok(Math.hypot(car.prop.x - prop.x, car.prop.z - prop.z) < LOT_LIFE_LOOK.nearMetres);
    assert.equal(near.length + far.length, cars.filter((car) => Math.hypot(car.prop.x - prop.x, car.prop.z - prop.z) < LOT_LIFE_LOOK.reach).length);
  }
});

test('a car that was pushed away is sorted by where it is now', () => {
  const [moved] = cars;
  assert.ok(moved);
  const { near, far } = splitLotCars(cars, moved.prop.x, moved.prop.z, (car) => car === moved ? { x: 9000, z: 9000 } : car.prop);
  assert.ok(!near.includes(moved) && !far.includes(moved));
});

function materialNames(path: string): string[] {
  const file = readFileSync(`public/${path}`), json: unknown = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)));
  assert.ok(typeof json === 'object' && json !== null && 'materials' in json && Array.isArray(json.materials));
  return json.materials.map((material: { readonly name: string }) => material.name);
}

test('every lot car casts one shadow from its shell and tyres, not from hidden parts', () => {
  for (const { near, far } of Object.values(LOT_LIFE_LOOK.models)) {
    for (const path of [near, far]) assert.ok(materialNames(path).some(castsLotShadow), `${path} casts no shadow`);
  }
  assert.deepEqual(materialNames(LOT_LIFE_LOOK.models.sedan.far).filter(castsLotShadow).sort(), ['Body', 'Tyre']);
  for (const part of ['Glass', 'Interior', 'Lamps', 'Trim']) assert.equal(castsLotShadow(part), false);
});

test('the lot lights stand as tall as their solid pole with the lens under the head', () => {
  const { post, foot, lens } = lotPoleGeometry();
  for (const geometry of [post, foot, lens]) geometry.computeBoundingBox();
  assert.ok(Math.abs((post.boundingBox?.max.y ?? 0) - LOT_LIFE.pole.height) < 0.05);
  assert.ok(Math.abs(foot.boundingBox?.min.y ?? 1) < 1e-6);
  assert.ok((lens.boundingBox?.max.y ?? 9) < LOT_LIFE.pole.height - 0.06);
});

test('the light on the ground covers the stalls between two poles', () => {
  assert.ok(LOT_LIFE_LOOK.pool.span > LOT_LIFE.pole.every && LOT_LIFE_LOOK.pool.span < LOT_LIFE.pole.every * 1.6);
});

test('every pool of light stops before the sloping sidewalk and still reaches the stalls', () => {
  const spans = world.scenery.lotLife.lamps.map((lamp) => {
    const span = lotPoolSpan(world, lamp);
    for (const road of world.roads) for (const sample of road.samples) assert.ok(Math.hypot(sample.x - lamp.x, sample.z - lamp.z) - road.halfWidth - TOWN.sidewalkWidth > span / 2, `the pool at ${lamp.x.toFixed(1)}, ${lamp.z.toFixed(1)} reaches ${road.id}`);
    assert.ok(span > 16 && span <= LOT_LIFE_LOOK.pool.span);
    return span;
  });
  assert.ok(spans.filter((span) => span === LOT_LIFE_LOOK.pool.span).length > spans.length * 0.75);
});
