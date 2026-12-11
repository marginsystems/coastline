import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { onAnyRoad } from '../../../sim/world/roads.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { planPalmSpots } from './town-palms.ts';

test('California fan palms line Malibu streets while clearing roads and buildings', () => {
  const world = buildWorld(MALIBU);
  const spots = planPalmSpots(world);
  assert.ok(spots.length >= 24, `expected at least 24 Malibu palm spots, got ${spots.length}`);
  for (const spot of spots) {
    assert.equal(onAnyRoad(world.index, spot.x, spot.z, 1.5), null, 'palm must not stand on asphalt');
  }
});
