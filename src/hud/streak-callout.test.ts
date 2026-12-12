import assert from 'node:assert/strict';
import { test } from 'node:test';
import { killConfirmBadge, streakCalloutFor } from './streak-callout.ts';

test('streakCalloutFor maps elimination streak tiers cleanly from double through unstoppable', () => {
  assert.equal(streakCalloutFor(0), null);
  assert.equal(streakCalloutFor(1), null);
  assert.equal(streakCalloutFor(2)?.tier, 'double');
  assert.equal(streakCalloutFor(3)?.tier, 'triple');
  assert.equal(streakCalloutFor(4)?.tier, 'rampage');
  assert.equal(streakCalloutFor(5)?.tier, 'unstoppable');
  assert.equal(streakCalloutFor(9)?.title, 'UNSTOPPABLE');
});

test('killConfirmBadge distinguishes longshots, sniper takedowns, and standard eliminations', () => {
  const longshot = killConfirmBadge('Surfer99', 'Sniper Rifle', 72.4);
  assert.equal(longshot.tier, 'elim');
  assert.equal(longshot.title, 'LONGSHOT · 72M');
  assert.ok(longshot.sub.includes('SURFER99'));

  const marksman = killConfirmBadge('WaveRider', 'Sniper Rifle', 28);
  assert.equal(marksman.title, 'MARKSMAN TAKEDOWN');
  assert.ok(marksman.sub.includes('28M'));

  const close = killConfirmBadge('MalibuKid', 'Pump Shotgun', 8);
  assert.equal(close.title, 'ELIMINATED');
  assert.equal(close.sub, 'MALIBUKID  ·  PUMP SHOTGUN');
});
