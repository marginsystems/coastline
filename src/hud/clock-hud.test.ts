import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatCitizenDelay, formatPhaseLabel } from './clock-hud.ts';

test('clock HUD helpers format citizen lateness and solar phases cleanly', () => {
  assert.equal(formatCitizenDelay(0), 'ON TIME');
  assert.equal(formatCitizenDelay(1.2), 'ON TIME');
  assert.equal(formatCitizenDelay(25), '+25m LATE');
  assert.equal(formatCitizenDelay(120), '+2h LATE');
  assert.equal(formatCitizenDelay(135), '+2h 15m LATE');
  assert.equal(formatPhaseLabel('dawn'), 'DAWN');
  assert.equal(formatPhaseLabel('day'), 'DAY');
  assert.equal(formatPhaseLabel('dusk'), 'DUSK');
  assert.equal(formatPhaseLabel('night'), 'NIGHT');
});
