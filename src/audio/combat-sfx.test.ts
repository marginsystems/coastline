import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMBAT_SFX_TUNE, distanceAttenuation } from './combat-sfx.ts';

test('distanceAttenuation stays 1 at zero distance, decays smoothly with range, and culls to 0 at or beyond maxDistance', () => {
  assert.equal(distanceAttenuation(0, COMBAT_SFX_TUNE.shotMaxDistance), 1);
  assert.equal(distanceAttenuation(-5, COMBAT_SFX_TUNE.shotMaxDistance), 1);

  const mid = distanceAttenuation(COMBAT_SFX_TUNE.shotMaxDistance * 0.5, COMBAT_SFX_TUNE.shotMaxDistance);
  const far = distanceAttenuation(COMBAT_SFX_TUNE.shotMaxDistance * 0.85, COMBAT_SFX_TUNE.shotMaxDistance);
  assert.ok(mid > 0.2 && mid < 0.6, `expected smooth midrange attenuation, got ${mid}`);
  assert.ok(far > 0 && far < mid);

  assert.equal(distanceAttenuation(COMBAT_SFX_TUNE.shotMaxDistance, COMBAT_SFX_TUNE.shotMaxDistance), 0);
  assert.equal(distanceAttenuation(900, COMBAT_SFX_TUNE.shotMaxDistance), 0);
  assert.equal(distanceAttenuation(COMBAT_SFX_TUNE.explosionMaxDistance + 20, COMBAT_SFX_TUNE.explosionMaxDistance), 0);
  assert.equal(distanceAttenuation(Number.NaN, COMBAT_SFX_TUNE.explosionMaxDistance), 0);
});
