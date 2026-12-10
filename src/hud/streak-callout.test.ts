import assert from 'node:assert/strict';
import { test } from 'node:test';
import { streakCalloutFor } from './streak-callout.ts';

test('streakCalloutFor maps elimination streak tiers cleanly from double through unstoppable', () => {
  assert.equal(streakCalloutFor(0), null);
  assert.equal(streakCalloutFor(1), null);
  assert.equal(streakCalloutFor(2)?.tier, 'double');
  assert.equal(streakCalloutFor(3)?.tier, 'triple');
  assert.equal(streakCalloutFor(4)?.tier, 'rampage');
  assert.equal(streakCalloutFor(5)?.tier, 'unstoppable');
  assert.equal(streakCalloutFor(9)?.title, 'UNSTOPPABLE');
});
