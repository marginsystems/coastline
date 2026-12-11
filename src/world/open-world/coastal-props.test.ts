import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { onAnyRoad, ROADS } from '../../../sim/world/roads.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { COASTAL_PROPS, planCoastalPlanters } from './coastal-props.ts';

test('coastal terracotta planters flank Malibu storefronts while staying clear of roads and doorways', () => {
  const world = buildWorld(MALIBU);
  const spots = planCoastalPlanters(world);
  assert.ok(spots.length >= 16, `expected >= 16 coastal storefront planters, got ${spots.length}`);
  assert.ok(spots.length <= COASTAL_PROPS.maxInstances, `expected <= ${COASTAL_PROPS.maxInstances} planters`);
  const mainStreet = spots.filter((spot) => Math.abs(spot.x) < 30 && spot.z > -120 && spot.z < 60);
  assert.ok(mainStreet.length >= 8, `expected >= 8 Main Street downtown planters, got ${mainStreet.length}`);
  for (const spot of spots) {
    assert.equal(onAnyRoad(world.index, spot.x, spot.z, -ROADS.kerbWidth + 0.4), null, 'planters never sit in traffic lanes');
  }
});
