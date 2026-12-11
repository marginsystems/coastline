import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { planStreetRealism } from './street-realism.ts';

test('street realism places crooked signs, storm drains, waving flags, benches, and cafe umbrellas', () => {
  const world = buildWorld(MALIBU);
  const plan = planStreetRealism(world);
  assert.ok(plan.signs.length >= 12, `expected >= 12 crooked signs, got ${plan.signs.length}`);
  assert.ok(plan.drains.length >= 16, `expected >= 16 storm drains, got ${plan.drains.length}`);
  assert.ok(plan.flags.length >= 8, `expected >= 8 waving coastal flags, got ${plan.flags.length}`);
  assert.ok(plan.benches.length >= 8, `expected >= 8 street benches, got ${plan.benches.length}`);
  for (const sign of plan.signs) {
    assert.ok(Math.hypot(sign.tiltX, sign.tiltZ) >= 0.02, 'every street sign carries subtle natural tilt');
  }
  assert.ok(plan.meters.length >= 12, `expected >= 12 parking meters, got ${plan.meters.length}`);
  assert.ok(plan.mailboxes.length >= 4, `expected >= 4 USPS mailboxes, got ${plan.mailboxes.length}`);
  assert.ok(plan.pedSigns.length >= 4, `expected >= 4 PED XING signs, got ${plan.pedSigns.length}`);
  assert.ok(plan.treeWells.length >= 6, `expected >= 6 sidewalk tree wells, got ${plan.treeWells.length}`);
  for (const mb of plan.mailboxes) {
    for (const bench of plan.benches) {
      assert.ok(Math.hypot(mb.x - bench.x, mb.z - bench.z) >= 3.3, 'mailboxes stay clear of street benches');
    }
  }
});
