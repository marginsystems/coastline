import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInventory, giveFreeroamLoadout } from '../../sim/inventory.ts';
import {
  formatBarScale,
  formatEliminatedBanner,
  formatEmptyMagPrompt,
  formatObjectiveDistance,
  formatOpacity,
  formatSupplyDropObjective,
  keyHintTimeLeft,
  ONFOOT_HUD_TUNE,
  selectQuickHealSuggestion,
  shouldShowSniperScope,
} from './onfoot-hud.ts';

test('formatEliminatedBanner and formatEmptyMagPrompt produce clear combat prompts', () => {
  assert.equal(formatEliminatedBanner(null, 2.4), 'ELIMINATED · RESPAWNING IN 2.4s');
  assert.equal(
    formatEliminatedBanner({ killerName: 'PCH_Drift', weapon: 'Sniper Rifle', distanceMetres: 64 }, 1.8),
    'ELIMINATED BY PCH_Drift · Sniper Rifle · 64m · RESPAWNING IN 1.8s',
  );
  assert.equal(
    formatEliminatedBanner({ killerName: 'The Storm', weapon: 'Storm' }, 0.02),
    'ELIMINATED BY The Storm · Storm · RESPAWNING IN 0.1s',
  );
  assert.equal(
    formatEliminatedBanner({ killerName: 'PCH_Drift', weapon: 'Pump Shotgun', distanceMetres: 18 }, null),
    'ELIMINATED BY PCH_Drift · Pump Shotgun · 18m',
  );
  assert.equal(formatEliminatedBanner(null, null), 'ELIMINATED');
  assert.equal(formatEmptyMagPrompt('Assault Rifle', 60), '[R] Reload Assault Rifle');
  assert.equal(formatEmptyMagPrompt('Pump Shotgun', 0), 'Pump Shotgun Empty · [Q] Switch Weapon');
  assert.equal(formatObjectiveDistance(0, 0, 0, -120), '120m N');
  assert.equal(formatObjectiveDistance(0, 0, 90, 90), '127m SE');
  assert.equal(formatObjectiveDistance(10, 10, 10, 10), '0m');
  assert.equal(
    formatSupplyDropObjective({ stage: 'falling', x: 100, z: 0 }, 0, 0, 250),
    'SUPPLY DROP · 100m E · $250',
  );
  assert.equal(
    formatSupplyDropObjective({ stage: 'landed', x: 0, z: 80 }, 0, 0, 250),
    'SUPPLY DROP LANDED · 80m S · $250',
  );
});

test('selectQuickHealSuggestion stays quiet on fresh spawn and mirrors pickQuickHeal when hurt', () => {
  const inv = createInventory();
  giveFreeroamLoadout(inv);

  assert.equal(selectQuickHealSuggestion(inv, 100, 50), null);

  assert.deepEqual(selectQuickHealSuggestion(inv, 100, 20), {
    heal: 'small_shield',
    slot: 6,
    stat: 'shield',
    label: '[U] MINI SHIELD',
  });

  inv.heals.small_shield = 0;
  assert.equal(selectQuickHealSuggestion(inv, 100, 20), null);

  assert.deepEqual(selectQuickHealSuggestion(inv, 65, 50), {
    heal: 'small_hp',
    slot: 3,
    stat: 'hp',
    label: '[U] BANDAGE',
  });

  inv.heals.medkit = 1;
  inv.heals.small_shield = 1;
  assert.deepEqual(selectQuickHealSuggestion(inv, 35, 10), {
    heal: 'medkit',
    slot: 5,
    stat: 'hp',
    label: '[U] MED KIT',
  });

  inv.using = { heal: 'medkit', remaining: 2, total: 3.5 };
  assert.equal(selectQuickHealSuggestion(inv, 35, 10), null);
  inv.using = null;
  assert.equal(selectQuickHealSuggestion(inv, 35, 10, false), null);

  assert.equal(shouldShowSniperScope('on-foot', 'sniper', true, null, true, false), true);
  assert.equal(shouldShowSniperScope('entering-vehicle', 'sniper', true, null, true, false), false);
  assert.equal(shouldShowSniperScope('exiting-vehicle', 'sniper', true, null, true, false), false);
  assert.equal(shouldShowSniperScope('driving', 'sniper', true, null, true, false), false);
  assert.equal(shouldShowSniperScope('on-foot', 'ar', true, null, true, false), false);
  assert.equal(shouldShowSniperScope('on-foot', 'sniper', true, 'wall', true, false), false);
});

test('formatBarScale and formatOpacity clamp bounds and quantize steady-state HUD values cleanly', () => {
  assert.equal(formatBarScale(100, 100), 'scaleX(1.000)');
  assert.equal(formatBarScale(50, 100), 'scaleX(0.500)');
  assert.equal(formatBarScale(-10, 100), 'scaleX(0.000)');
  assert.equal(formatBarScale(150, 100), 'scaleX(1.000)');
  assert.equal(formatBarScale(Number.NaN, 100), 'scaleX(0.000)');

  assert.equal(formatOpacity(0), '0');
  assert.equal(formatOpacity(0.0004), '0');
  assert.equal(formatOpacity(0.9995), '1');
  assert.equal(formatOpacity(1.4), '1');
  assert.equal(formatOpacity(0.45), '0.450');
  assert.equal(formatOpacity(Number.NaN), '0');
});

test('key hints run out on foot and get their full time back after driving or aiming', () => {
  const full = ONFOOT_HUD_TUNE.hintSeconds;
  assert.equal(keyHintTimeLeft(full, 1, false), full - 1);
  assert.equal(keyHintTimeLeft(0.5, 1, false), 0);
  assert.equal(keyHintTimeLeft(0, 1, true), full);
});
