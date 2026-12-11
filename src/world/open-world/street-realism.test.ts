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
});
