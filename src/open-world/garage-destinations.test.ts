import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DRIFT_ZONES } from '../../sim/drift-zones.ts';
import { SPEED_TRAPS } from '../../sim/speed-traps.ts';
import { buildGraph, findRoute, spotNear } from '../../sim/world/gps.ts';
import { createWorld } from '../../sim/world.ts';
import { buildGarageDestinations, withOffRoadLeg } from './garage-destinations.ts';

test('buildGarageDestinations exposes every speed trap, drift zone, and ramp with valid GPS routes', () => {
  const world = createWorld().malibu;
  const graph = buildGraph(world);
  const destinations = buildGarageDestinations(world);

  const ids = destinations.map((d) => (d.kind === 'garage' ? d.garage.id : d.id));
  assert.equal(new Set(ids).size, ids.length, 'all GPS destination IDs must be unique');

  for (const trap of SPEED_TRAPS) {
    assert.ok(ids.includes(`trap-${trap.id}`), `missing GPS destination for speed trap ${trap.id}`);
  }
  for (const zone of DRIFT_ZONES) {
    assert.ok(ids.includes(`dz-${zone.id}`), `missing GPS destination for drift zone ${zone.id}`);
  }
  for (const ramp of world.ramps) {
    assert.ok(ids.includes(ramp.id), `missing GPS destination for stunt ramp ${ramp.id}`);
  }

  const start = spotNear(world, 0, 220);
  assert.ok(start);
  for (const dest of destinations) {
    const pt = dest.kind === 'garage' ? { x: dest.garage.x, z: dest.garage.z } : { x: dest.x, z: dest.z };
    const goal = spotNear(world, pt.x, pt.z);
    assert.ok(goal, `GPS destination ${dest.kind === 'garage' ? dest.garage.id : dest.id} must resolve on road graph`);
    const route = withOffRoadLeg(findRoute(graph, start, goal), 0, 220, pt);
    assert.ok(route && route.points.length >= 2, `route to ${dest.kind === 'garage' ? dest.garage.id : dest.id} must have >= 2 points`);
  }

  const offRoad = withOffRoadLeg({ points: [[0, 0], [10, 0]], metres: 10 }, 0, 0, { x: 10, z: 60 });
  assert.ok(offRoad);
  assert.deepEqual(offRoad.points[offRoad.points.length - 1], [10, 60]);
});
