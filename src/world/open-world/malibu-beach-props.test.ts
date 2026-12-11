import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { onAnyRoad } from '../../../sim/world/roads.ts';
import { buildWorld, sandStartAt, shoreAt } from '../../../sim/world/world.ts';
import { LIFEGUARD_PROPS, planLifeguardTowers } from './malibu-beach-props.ts';
import { planMalibuSurfRacks } from './malibu-surf-props.ts';

test('Malibu beach lifeguard towers sit along dry sand facing the ocean while clearing roads, buildings, and beach props', () => {
  const world = buildWorld(MALIBU);
  const spots = planLifeguardTowers(world);
  const racks = planMalibuSurfRacks(world);
  assert.ok(spots.length >= 4, `expected >= 4 Malibu beach lifeguard towers, got ${spots.length}`);
  assert.ok(spots.length <= LIFEGUARD_PROPS.maxInstances, `expected <= ${LIFEGUARD_PROPS.maxInstances} lifeguard towers`);
  for (const spot of spots) {
    assert.equal(onAnyRoad(world.index, spot.x, spot.z, 9), null, 'lifeguard towers clear roads and pier');
    assert.ok(spot.z > sandStartAt(world, spot.x) + 5 && spot.z < shoreAt(world.map, spot.x) - 10, 'lifeguard towers sit on dry beach sand');
    assert.ok(
      racks.every((rack) => Math.hypot(rack.x - spot.x, rack.z - spot.z) >= 6.4),
      'lifeguard towers never overlap beach surf racks',
    );
    assert.ok(
      world.scenery.beachSigns.every((sign) => Math.hypot(sign.x - spot.x, sign.z - spot.z) >= 5.4),
      'lifeguard towers clear beach signs',
    );
  }
});
