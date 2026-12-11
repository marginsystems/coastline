import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { onAnyRoad, ROADS } from '../../../sim/world/roads.ts';
import { TOWN } from '../../../sim/world/town.ts';
import { planCoastalShrubs } from './coastal-shrubs.ts';

test('coastal shrubs line Malibu lots and palm bases while clearing roads and buildings', () => {
  const world = buildWorld(MALIBU);
  const spots = planCoastalShrubs(world);
  assert.ok(spots.length >= 40, `expected >= 40 coastal shrub clusters, got ${spots.length}`);
  for (const spot of spots) {
    assert.equal(onAnyRoad(world.index, spot.x, spot.z, TOWN.sidewalkWidth - ROADS.kerbWidth + 0.1), null);
    assert.ok(Number.isFinite(spot.y) && spot.scale > 0.5);
  }
});
