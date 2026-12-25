import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { planShopStreet } from '../../../sim/world/shopfronts.ts';
import { PROP_RESPONSE } from '../../../sim/world/breakables.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import type { SceneryModel } from '../scenery-models.ts';
import { loosePlacement, streetProps } from './street-props.ts';

const MODEL_ROLE = {
  'mountain-road': 'landscape', 'beacon-reef': 'landscape', 'night-building': 'building', 'abandoned-building': 'building',
  'brick-shop': 'building', 'brno-saucer': 'landscape', 'parked-sedan': 'sim-fixture', pine: 'tree',
  'ponderosa-mature': 'tree', 'ponderosa-young': 'tree', 'ponderosa-seedling': 'tree',
  hydrant: 'sim-obstacle', 'refuse-bin': 'sim-loose', cone: 'unplaced', 'delivery-box': 'sim-loose', register: 'indoor',
} as const satisfies Record<SceneryModel, 'landscape' | 'building' | 'tree' | 'indoor' | 'unplaced' | 'sim-obstacle' | 'sim-loose' | 'sim-fixture'>;

const SIM_RENDERED = new Set(['street-props.ts']);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [path] : [];
  });
}

test('no street prop model is placed only in render code', () => {
  const props = Object.entries(MODEL_ROLE).filter(([, role]) => role === 'sim-loose' || role === 'unplaced').map(([model]) => model);
  for (const path of sources('src')) {
    const name = path.split('/').pop() ?? path;
    if (SIM_RENDERED.has(name)) continue;
    const text = readFileSync(path, 'utf8');
    for (const model of props) assert.ok(!text.includes(`model: '${model}'`), `${path} places ${model} without a sim collider`);
  }
});

test('every rendered street placement is a building, and each street collider has a view', () => {
  const world = buildWorld(MALIBU);
  for (const spot of streetProps(world)) assert.equal(MODEL_ROLE[spot.model], 'building', `${spot.model} is rendered without a collider`);
  const loose = world.scenery.obstacles.flatMap((obstacle) => obstacle.kind === 'loose' ? [obstacle] : []);
  for (const model of ['delivery-box', 'refuse-bin', 'cafe-chair', 'cafe-table', 'lot-bin'] as const) assert.ok(loose.some((prop) => prop.model === model), `no ${model} placed`);
  const s = world.scenery.sidewalk;
  const { street } = s;
  const registered = new Set(loose);
  for (const prop of world.scenery.furniture.loose) {
    assert.ok(loosePlacement(prop) || world.scenery.furniture.coffee.some(item => item.prop === prop), prop.model);
  }
  const placed = new Set([
    ...(world.grocery?.bodies.values() ?? []), ...world.scenery.furniture.loose,
    ...world.scenery.furniture.coffee.map(item => item.prop),
    ...world.scenery.beachLots.flatMap(lot => lot.bin ?? []),
    ...world.scenery.cafePatios.flatMap(({ umbrellas }) => umbrellas.map(item => item.prop)),
    ...world.scenery.beds, ...world.scenery.furniture.fixtures,
    ...world.scenery.lotLife.cars.map(({ prop }) => prop), ...world.scenery.lotLife.lamps, ...world.scenery.lotLife.benches,
    ...world.scenery.parkSeating.benches, ...world.scenery.parkSeating.lamps,
    ...world.scenery.logs.map((spot) => spot.prop), ...world.scenery.camps.items.map((item) => item.prop),
    ...world.scenery.stands.map((spot) => spot.prop), ...world.scenery.pier,
    ...world.scenery.access.map(({ sign }) => sign), ...world.scenery.cafePanels,
    ...world.scenery.cafePatios.flatMap(({ parts }) => parts.map((part) => part.prop)),
    ...world.scenery.beachLots.flatMap(({ panels, planter }) => [...panels, planter]),
    ...s.timing.flatMap(pair => [...pair.a, ...pair.b]), ...s.signals.flat(), ...s.cameras, ...s.bollards, ...s.guides,
    ...[...street.signs, ...street.pedSigns, ...street.flags, ...street.benches, ...street.meters,
      ...street.mailboxes, ...street.fencePosts, ...street.aFrames, ...street.newsboxes, ...street.utilities,
      ...s.rails, ...s.delineators, ...s.racks, ...s.planters, ...planShopStreet(world).patio].map((item) => item.prop),
  ]);
  for (const prop of placed) assert.ok(registered.has(prop), `${prop.model} at ${prop.x},${prop.z} has no collision body`);
  for (const prop of loose) assert.ok(placed.has(prop), `${prop.model} has a collider but no view`);
  assert.equal(registered.size, loose.length, 'an item was registered twice');
  for (const obstacle of world.scenery.obstacles) assert.ok(obstacle.kind in PROP_RESPONSE);
  assert.ok(world.scenery.furniture.fixtures.some((fixture) => fixture.model === 'parked-sedan'));
});
