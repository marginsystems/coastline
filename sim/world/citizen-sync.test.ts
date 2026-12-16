import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeCitizenSnapshot, encodeCitizenTuple, phaseActivityLabel } from './citizen-sync.ts';

test('citizen snapshot tuple encodes and decodes mood, delay, and flags losslessly', () => {
  const tuple = encodeCitizenTuple({
    id: 42,
    phase: 'driving-home',
    x: 612.345,
    z: -118.765,
    yaw: 1.572,
    speed: 14.32,
    paint: 0x2b4468,
    moodTag: 'aggressive',
    energy: 54,
    stress: 71,
    aggression: 78,
    inVehicle: true,
    braking: true,
    wrecked: false,
    walking: false,
    delayMinutes: 120,
  });
  const decoded = decodeCitizenSnapshot(tuple);
  assert.ok(decoded);
  assert.equal(decoded.id, 42);
  assert.equal(decoded.phase, 'driving-home');
  assert.equal(decoded.moodTag, 'aggressive');
  assert.equal(decoded.energy, 54);
  assert.equal(decoded.stress, 71);
  assert.equal(decoded.aggression, 78);
  assert.equal(decoded.inVehicle, true);
  assert.equal(decoded.braking, true);
  assert.equal(decoded.wrecked, false);
  assert.equal(decoded.walking, false);
  assert.equal(decoded.delayMinutes, 120);
  assert.equal(phaseActivityLabel(decoded.phase), 'Driving home from work');
  assert.equal(decodeCitizenSnapshot([1, 2, 3]), null);

  for (const lunchPhase of ['walking-to-lunch', 'at-lunch', 'walking-from-lunch'] as const) {
    const lunchTuple = encodeCitizenTuple({
      id: 77, phase: lunchPhase, x: 10, z: 20, yaw: 0.5, speed: lunchPhase === 'at-lunch' ? 0 : 1.5,
      paint: 0x1c1e21, moodTag: 'calm', energy: 85, stress: 10, aggression: 12,
      inVehicle: false, braking: false, wrecked: false, walking: lunchPhase !== 'at-lunch', delayMinutes: 0,
    });
    const decodedLunch = decodeCitizenSnapshot(lunchTuple);
    assert.ok(decodedLunch);
    assert.equal(decodedLunch.phase, lunchPhase);
    assert.ok(lunchTuple[1] >= 12);
    assert.ok(phaseActivityLabel(lunchPhase).length > 0);
  }
});
