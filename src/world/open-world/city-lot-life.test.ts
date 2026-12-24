import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { LOT_LIFE } from '../../../sim/world/city-lot-life.ts';
import { CITY_LOT } from '../../../sim/world/city-lots.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { onAnyRoad } from '../../../sim/world/roads.ts';
import { TOWN } from '../../../sim/world/town.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { LOT_LIFE_LOOK, castsLotShadow, lotPoleGeometry, lotPoolPoint, lotPoolReach, splitLotCars } from './city-lot-life.ts';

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

test('the light of a pole flattens towards the street and keeps its full reach on the other sides', () => {
  const half = LOT_LIFE_LOOK.pool.span / 2;
  const reaches = world.scenery.lotLife.lamps.map((lamp) => {
    const reach = lotPoolReach(world, lamp);
    for (let quarter = 0; quarter < 4; quarter++) for (let i = 0; i <= 12; i++) {
      const [dx, dz] = lotPoolPoint(reach, quarter, i / 12);
      assert.equal(onAnyRoad(world.index, lamp.x + dx, lamp.z + dz, TOWN.sidewalkWidth), null, `the light at ${lamp.x.toFixed(1)}, ${lamp.z.toFixed(1)} climbs the sidewalk`);
    }
    assert.ok(Math.min(...reach) > 2 && Math.max(...reach) <= half + 1e-9 && Math.max(...reach) > half * 0.9, reach.map((r) => r.toFixed(1)).join(' '));
    return reach;
  });
  assert.ok(reaches.filter((reach) => reach.every((r) => r > half - 0.1)).length > reaches.length * 0.65);
});

test('the four quarters of a light meet without a gap', () => {
  const reach = [17, 5, 12, 9] as const;
  for (let quarter = 0; quarter < 4; quarter++) {
    const [ax, az] = lotPoolPoint(reach, quarter, 1), [bx, bz] = lotPoolPoint(reach, (quarter + 1) % 4, 0);
    assert.ok(Math.hypot(ax - bx, az - bz) < 1e-9);
  }
  const drawn = new THREE.Vector3(0.5, 0, 0).applyMatrix4(new THREE.Matrix4().makeRotationY(Math.PI / 2).scale(new THREE.Vector3(reach[1] * 2, 1, reach[2] * 2)));
  const [x, z] = lotPoolPoint(reach, 1, 0);
  assert.ok(Math.hypot(drawn.x - x, drawn.z - z) < 1e-9);
});

test('a driver turning into a lot at night has light on the way in', () => {
  const lights = world.scenery.lotLife.lamps.map((lamp) => ({ lamp, reach: lotPoolReach(world, lamp) }));
  const strength = (x: number, z: number): number => Math.max(...lights.map(({ lamp, reach }) => {
    const dx = x - lamp.x, dz = z - lamp.z;
    return 1 - Math.hypot(dx / (dx > 0 ? reach[0] : reach[2]), dz / (dz > 0 ? reach[3] : reach[1]));
  }));
  for (const lot of world.cityLots) for (const { aisle, end, from, count } of lot.modules) {
    const inner = end < 0 ? from : from + count * CITY_LOT.stall.width, axis = lot.axis === 'z';
    const gate = lot.entries.find((entry) => Math.abs((axis ? entry.x : entry.z) - aisle) < 0.01 && ((axis ? entry.z : entry.x) - inner) * end > 0);
    assert.ok(gate);
    const outer = axis ? gate.z : gate.x;
    for (const [share, least] of [[0, 0.5], [0.25, 0.6], [0.5, 0.6], [0.75, 0.1]] as const) {
      const along = inner + (outer - inner) * share, [x, z] = axis ? [aisle, along] as const : [along, aisle] as const;
      assert.ok(strength(x, z) > least, `the drive at ${x.toFixed(1)}, ${z.toFixed(1)} is dark ${(share * 100).toFixed(0)}% of the way out, ${strength(x, z).toFixed(2)}`);
    }
  }
});
