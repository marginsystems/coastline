import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorld, WORLD_PHYS } from '../../sim/world.ts';
import { roadSample } from '../../sim/world/roads.ts';
import { curbHeightAt, streetEdgeCuts } from '../../sim/world/street-edge.ts';
import { groundProbeFor } from './ground-probe.ts';

test('a missing sidewalk box and an over-high crossing box both resolve to the rendered street profile', () => {
  const world = createWorld();
  const road = world.malibu.roads.find((r) => r.id === 'street-120');
  assert.ok(road);
  const junction = streetEdgeCuts(world.malibu).get(road)?.junctions.find(([s]) => s > 100 && s < road.length - 100);
  assert.ok(junction);
  const sample = (s: number, hit: number) => {
    const p = roadSample(road, Math.round(s / road.spacing));
    const x = p.x + p.nx * (road.halfWidth + 0.15), z = p.z + p.nz * (road.halfWidth + 0.15);
    const probe = groundProbeFor({ ...world, groundBelow: () => hit });
    const actual = probe(x, 0.7, z);
    assert.ok(actual !== null);
    return { actual, rendered: curbHeightAt(world.malibu, x, z) };
  };
  const curb = sample(60, 0);
  assert.equal(curb.actual, curb.rendered);
  assert.ok(curb.actual > 0.15);
  assert.ok(sample(junction[0], WORLD_PHYS.sidewalkCurbHeight).actual < 0.025);
  const lowered = sample(junction[0] + junction[1] - 0.5, WORLD_PHYS.sidewalkCurbHeight);
  assert.equal(lowered.actual, lowered.rendered);
  assert.ok(lowered.actual < 0.03);
  assert.equal(sample(60, 0.46).actual, 0.46);
});

test('the collision mesh beneath Main Street does not bury the soles or the boot shadows after leaving the coupe', () => {
  const world = createWorld();
  const probe = groundProbeFor({ ...world, groundBelow: () => -0.029 });
  for (const x of [-4.52, -4.24]) {
    const y = probe(x, 0.55, 217.69);
    assert.ok(y !== null && y >= 0 && y <= 0.012);
  }
});
