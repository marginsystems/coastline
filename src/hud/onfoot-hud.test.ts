import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatEliminatedBanner, formatEmptyMagPrompt } from './onfoot-hud.ts';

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
});
