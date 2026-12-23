import assert from 'node:assert/strict';
import { test } from 'node:test';
import { daySkyFill } from './night-sky.ts';

test('cloud cover brightens the sky light by day, because the sky takes over from the sun', () => {
  assert.ok(daySkyFill(0.5, 0) > daySkyFill(0.13, 0));
  assert.ok(daySkyFill(0.98, 0) > daySkyFill(0.13, 0) * 1.5);
});

test('a cloudy sunset stays dim', () => {
  assert.ok(daySkyFill(0.98, 1) < daySkyFill(0.13, 0));
});
