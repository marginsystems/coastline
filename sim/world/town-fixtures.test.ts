import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from './malibu.ts';
import { lampProfile, TOWN_FIXTURES } from './town-fixtures.ts';
import { buildWorld } from './world.ts';

test('every lamp on a street has the same colour, and streets differ from each other', () => {
  const colours = buildWorld(MALIBU).lampRows.map(({ road, lamps }) => {
    const seen = new Set(lamps.map((lamp) => lamp.profile.colour.join()));
    assert.equal(seen.size, 1, road.id);
    return [...seen][0];
  });
  assert.equal(new Set(colours).size, TOWN_FIXTURES.hues.length);
});

test('lamps that belong to no street still vary by their own number', () => {
  assert.notDeepEqual(lampProfile(0).colour, lampProfile(1).colour);
  assert.deepEqual(lampProfile(5, 2).colour, lampProfile(6, 2).colour);
});
