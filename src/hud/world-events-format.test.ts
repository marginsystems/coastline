import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WorldEventMarker } from '../../sim/world-events.ts';
import {
  formatWorldEventDistance,
  formatWorldEventHud,
  formatWorldEventTimer,
} from './world-events-format.ts';

test('formatWorldEventDistance and formatWorldEventTimer handle metres, kilometres, minutes, and edge values', () => {
  assert.equal(formatWorldEventDistance(0), '0m');
  assert.equal(formatWorldEventDistance(248.6), '249m');
  assert.equal(formatWorldEventDistance(999.4), '999m');
  assert.equal(formatWorldEventDistance(1250), '1.3km');
  assert.equal(formatWorldEventDistance(-40), '0m');
  assert.equal(formatWorldEventDistance(Number.NaN), '0m');

  assert.equal(formatWorldEventTimer(0), '0:00');
  assert.equal(formatWorldEventTimer(9.2), '0:10');
  assert.equal(formatWorldEventTimer(60), '1:00');
  assert.equal(formatWorldEventTimer(95), '1:35');
  assert.equal(formatWorldEventTimer(-5), '0:00');
  assert.equal(formatWorldEventTimer(Number.NaN), '0:00');
});

test('formatWorldEventHud hides banner when marker is null, cooldown, or resolved', () => {
  const hiddenNull = formatWorldEventHud(null, 0, 0);
  assert.equal(hiddenNull.visible, false);
  assert.equal(hiddenNull.progressPct, 0);

  const cooldownMarker: WorldEventMarker = {
    kind: 'king-of-the-pier',
    phase: 'cooldown',
    title: 'KING OF THE PIER',
    x: 700,
    z: 740,
    radius: 18,
    progress: 0,
    timeRemaining: 0,
    contested: false,
    convoyYaw: 0,
    convoyHpRatio: 1,
    convoyStalled: false,
  };
  assert.equal(formatWorldEventHud(cooldownMarker, 0, 0).visible, false);
  assert.equal(formatWorldEventHud({ ...cooldownMarker, phase: 'resolved' }, 0, 0).visible, false);
});

test('formatWorldEventHud formats announce phase with countdown, distance, and location subtitle', () => {
  const announceMarker: WorldEventMarker = {
    kind: 'king-of-the-pier',
    phase: 'announce',
    title: 'KING OF THE PIER',
    subtitle: 'Malibu Pier Deck',
    x: 700,
    z: 740,
    radius: 18,
    progress: 0,
    timeRemaining: 9.4,
    contested: false,
    convoyYaw: 0,
    convoyHpRatio: 1,
    convoyStalled: false,
  };

  const view = formatWorldEventHud(announceMarker, 700, 440);
  assert.equal(view.visible, true);
  assert.equal(view.tone, 'announce');
  assert.equal(view.kicker, 'WORLD EVENT INCOMING');
  assert.equal(view.title, 'KING OF THE PIER');
  assert.equal(view.statusText, 'INCOMING · MALIBU PIER DECK');
  assert.equal(view.distanceText, '300m S');
  assert.equal(view.timerText, '0:10');
  assert.equal(view.progressPct, 0);

  const fallbackSub = formatWorldEventHud({ ...announceMarker, subtitle: undefined }, 700, 740);
  assert.equal(fallbackSub.statusText, 'INCOMING · HEAD TO MARKER');
});

test('formatWorldEventHud reflects active, capturing, and contested tones for pier and vault heist events', () => {
  const pier: WorldEventMarker = {
    kind: 'king-of-the-pier',
    phase: 'active',
    title: 'KING OF THE PIER',
    x: 700,
    z: 740,
    radius: 18,
    progress: 0.42,
    timeRemaining: 74,
    contested: false,
    convoyYaw: 0,
    convoyHpRatio: 1,
    convoyStalled: false,
  };

  const farPier = formatWorldEventHud(pier, 0, 0);
  assert.equal(farPier.visible, true);
  assert.equal(farPier.tone, 'active');
  assert.equal(farPier.kicker, 'WORLD EVENT');
  assert.equal(farPier.statusText, 'RETURN TO PIER · 42%');
  assert.equal(farPier.distanceText, '1.0km SE');
  assert.equal(farPier.timerText, '1:14');
  assert.equal(farPier.progressPct, 42);

  const capturingPier = formatWorldEventHud(pier, 706, 742);
  assert.equal(capturingPier.tone, 'capturing');
  assert.equal(capturingPier.kicker, 'CAPTURING PIER');
  assert.equal(capturingPier.statusText, 'HOLDING ZONE · 42%');

  const contestedPier = formatWorldEventHud({ ...pier, contested: true }, 706, 742);
  assert.equal(contestedPier.tone, 'contested');
  assert.equal(contestedPier.kicker, 'ZONE CONTESTED');
  assert.equal(contestedPier.statusText, 'CLEAR RIVALS · 42%');

  const heist: WorldEventMarker = {
    kind: 'street-heist',
    phase: 'active',
    title: 'MALIBU VAULT HEIST',
    x: 100,
    z: 20,
    radius: 12,
    progress: 0,
    timeRemaining: 98,
    contested: false,
    convoyYaw: 0,
    convoyHpRatio: 1,
    convoyStalled: false,
  };

  const idleHeist = formatWorldEventHud(heist, 300, 20);
  assert.equal(idleHeist.tone, 'active');
  assert.equal(idleHeist.statusText, 'REACH VAULT & CRACK SAFE');
  assert.equal(idleHeist.distanceText, '200m W');

  const crackingHeist = formatWorldEventHud({ ...heist, progress: 0.65 }, 105, 22);
  assert.equal(crackingHeist.tone, 'capturing');
  assert.equal(crackingHeist.kicker, 'CRACKING VAULT');
  assert.equal(crackingHeist.statusText, 'BREACHING SAFE · 65%');
  assert.equal(crackingHeist.progressPct, 65);

  const contestedHeist = formatWorldEventHud({ ...heist, progress: 0.65, contested: true }, 105, 22);
  assert.equal(contestedHeist.tone, 'contested');
  assert.equal(contestedHeist.kicker, 'VAULT CONTESTED');
  assert.equal(contestedHeist.statusText, 'CLEAR AMBUSH · 65%');
});

test('formatWorldEventHud reflects active, in-range, and EMP-stalled armored convoy states', () => {
  const convoy: WorldEventMarker = {
    kind: 'armored-convoy',
    phase: 'active',
    title: 'ARMORED CONVOY',
    x: 120,
    z: 523,
    radius: 16,
    progress: 0.35,
    timeRemaining: 84,
    contested: false,
    convoyYaw: 1.57,
    convoyHpRatio: 0.65,
    convoyStalled: false,
  };

  const farConvoy = formatWorldEventHud(convoy, -80, 523);
  assert.equal(farConvoy.visible, true);
  assert.equal(farConvoy.tone, 'active');
  assert.equal(farConvoy.kicker, 'ARMORED TARGET');
  assert.equal(farConvoy.statusText, 'ARMOR 65% · INTERCEPT ON PCH');
  assert.equal(farConvoy.distanceText, '200m E');
  assert.equal(farConvoy.timerText, '1:24');
  assert.equal(farConvoy.progressPct, 65);

  const closeConvoy = formatWorldEventHud(convoy, 112, 520);
  assert.equal(closeConvoy.tone, 'active');
  assert.equal(closeConvoy.statusText, 'ARMOR 65% · IN INTERCEPT RANGE');

  const stalledConvoy = formatWorldEventHud({ ...convoy, convoyStalled: true, convoyHpRatio: 0.38 }, 112, 520);
  assert.equal(stalledConvoy.tone, 'stalled');
  assert.equal(stalledConvoy.kicker, 'CONVOY EMP STALLED');
  assert.equal(stalledConvoy.statusText, 'ARMOR 38% · STRIKE TARGET');
  assert.equal(stalledConvoy.progressPct, 38);
});
