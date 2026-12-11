import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { onAnyRoad, ROADS } from '../../../sim/world/roads.ts';
import { planShopStreet } from '../../../sim/world/shopfronts.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { planCoastalPlanters } from './coastal-props.ts';
import { planMalibuSurfRacks, SURF_RACK_PROPS } from './malibu-surf-props.ts';

test('Malibu cedar surfboard racks line surf shops, downtown sidewalks, and beaches while clearing roads, doors, and planters', () => {
  const world = buildWorld(MALIBU);
  const spots = planMalibuSurfRacks(world);
  const street = planShopStreet(world);
  const planters = planCoastalPlanters(world);
  assert.ok(spots.length >= 20, `expected >= 20 Malibu surf racks, got ${spots.length}`);
  assert.ok(spots.length <= SURF_RACK_PROPS.maxInstances, `expected <= ${SURF_RACK_PROPS.maxInstances} surf racks`);
  const downtown = spots.filter((spot) => Math.abs(spot.x) < 30 && spot.z > 120 && spot.z < 240);
  assert.ok(downtown.length >= 4, `expected >= 4 downtown Main Street surf racks near spawn, got ${downtown.length}`);
  const beach = spots.filter((spot) => spot.z > 500);
  assert.ok(beach.length >= 4, `expected >= 4 Malibu beach surf racks, got ${beach.length}`);
  for (const spot of spots) {
    assert.equal(onAnyRoad(world.index, spot.x, spot.z, -ROADS.kerbWidth + 0.4), null, 'surf racks stay off traffic lanes');
    assert.ok(
      street.doors.every((door) => Math.hypot(door.x - spot.x, door.z - spot.z) >= 1.7),
      'surf racks never block shop doorways',
    );
    assert.ok(
      planters.every((planter) => Math.hypot(planter.x - spot.x, planter.z - spot.z) >= 1.6),
      'surf racks never overlap terracotta planters',
    );
  }
});
