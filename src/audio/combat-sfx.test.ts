import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COMBAT_SFX_TUNE, createCombatSfx, distanceAttenuation, lowAmmoCue } from './combat-sfx.ts';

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
  assert.doesNotThrow(() => sfx.playShot('ar', 0, 0.85, true));
  assert.doesNotThrow(() => sfx.playShot('sniper', 90, 0, false, -0.7));
  assert.doesNotThrow(() => sfx.playExplosion(55, 0.6));
  assert.doesNotThrow(() => sfx.playBulletWhiz?.(0.8, 0.55, true));
  assert.doesNotThrow(() => sfx.playBulletWhiz?.(0.6, -0.45, false));
  assert.doesNotThrow(() => sfx.triggerAdrenalineDuck?.(0.8));
  assert.doesNotThrow(() => sfx.playSuspensionThump?.(0.6, false));
  assert.doesNotThrow(() => sfx.playSuspensionThump?.(1, true));
  for (const style of [undefined, 'wood', 'glass', 'shutter', 'metal', 'elevator'] as const) {
    assert.doesNotThrow(() => sfx.playDoor(true, style, false));
    assert.doesNotThrow(() => sfx.playDoor(false, style, false));
    assert.doesNotThrow(() => sfx.playDoor(true, style, true));
  }
  assert.doesNotThrow(() => sfx.playGlassShatter?.(8, 0.25));
  assert.doesNotThrow(() => sfx.playGlassShatter?.(120, 0));
  assert.doesNotThrow(() => sfx.playFootstep('road', false, false, false));
  assert.doesNotThrow(() => sfx.playFootstep('road', true, false, true));
});

test('lowAmmoCue stays silent on healthy mags, scales across the final 25%, and flags empty bolt-lock', () => {
  assert.deepEqual(lowAmmoCue(20, 30), { intensity: 0, empty: false });
  assert.deepEqual(lowAmmoCue(8, 30), { intensity: 0, empty: false });
  const lowAr = lowAmmoCue(7, 30);
  const nearEmptyAr = lowAmmoCue(1, 30);
  const emptyAr = lowAmmoCue(0, 30);
  assert.ok(lowAr.intensity > 0 && lowAr.intensity < nearEmptyAr.intensity && !lowAr.empty);
  assert.ok(nearEmptyAr.intensity < emptyAr.intensity && !nearEmptyAr.empty);
  assert.deepEqual(emptyAr, { intensity: 1, empty: true });

  assert.deepEqual(lowAmmoCue(2, 5), { intensity: 0, empty: false });
  const lastShell = lowAmmoCue(1, 5);
  assert.equal(lastShell.intensity, 0.5);
  assert.equal(lastShell.empty, false);
  assert.deepEqual(lowAmmoCue(0, 5), { intensity: 1, empty: true });
  assert.deepEqual(lowAmmoCue(Number.NaN, 30), { intensity: 0, empty: false });
});
