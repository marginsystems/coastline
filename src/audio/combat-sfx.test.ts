import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMBAT_SFX_TUNE, createCombatSfx, distanceAttenuation } from './combat-sfx.ts';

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
  assert.equal(distanceAttenuation(COMBAT_SFX_TUNE.impactMaxDistance + 5, COMBAT_SFX_TUNE.impactMaxDistance), 0);
});

test('combat sfx handles surface bullet impacts and shell clinks safely without AudioContext', () => {
  const sfx = createCombatSfx();
  for (const surface of ['concrete', 'metal', 'sand', 'grass', 'water', 'wood', 'shield', 'flesh'] as const) {
    assert.doesNotThrow(() => sfx.playBulletImpact?.(surface, 12));
  }
  assert.doesNotThrow(() => sfx.playShellClink?.('road'));
  assert.doesNotThrow(() => sfx.playShellClink?.('sand'));
});
