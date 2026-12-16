import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectNearestCitizenHud } from './citizen-activity.ts';

test('selectNearestCitizenHud picks closest citizen inside inspect radius and returns null outside', () => {
  const candidates = [
    { name: 'Maya Vega', activity: 'Driving home from work', moodTag: 'aggressive' as const, energy: 55, stress: 70, aggression: 76, delayMinutes: 120, x: 10, z: 0 },
    { name: 'Liam Chen', activity: 'Heading to car', moodTag: 'calm' as const, energy: 94, stress: 10, aggression: 12, delayMinutes: 0, x: 5, z: 0 },
  ];
  const near = selectNearestCitizenHud(candidates, 0, 0, 22);
  assert.ok(near);
  assert.equal(near.name, 'Liam Chen');
  assert.equal(selectNearestCitizenHud(candidates, 100, 100, 22), null);
});
