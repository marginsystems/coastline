import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SPEECH, usedToday } from './resident-speech.ts';

test('voice limits renew daily and ignore invalid counter values', () => {
  assert.equal(usedToday('2026-12-27/20', '2026-12-27'), SPEECH.turns);
  assert.equal(usedToday('2026-12-27/20', '2026-12-28'), 0);
  assert.equal(usedToday('2026-12-27/-5', '2026-12-27'), 0);
});
