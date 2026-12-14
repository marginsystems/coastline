import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from './malibu.ts';
import { junctionsOf, streetMeetings } from './street-meetings.ts';
import { buildWorld } from './world.ts';

const { roads } = buildWorld(MALIBU);

const road = (id: string) => roads.find((candidate) => candidate.id === id) ?? assert.fail(id);

test('streets meet where their lines cross, with or without a shared point', () => {
  const met = (a: string, b: string): number => streetMeetings(roads).filter((pair) => [a, b].every((id) => pair.some((one) => one.road.id === id))).length;
  assert.equal(met('avenue-0', 'street--80'), 1);
  assert.equal(met('harbor', 'heron'), 1);
  assert.equal(met('seaview', 'avenue-400'), 1);
  assert.equal(met('seaview', 'cliffside'), 0);
});

test('a side street opens one side of the street it ends on and a crossing opens both', () => {
  const open = (id: string, near: readonly [number, number]) => junctionsOf(roads, road(id)).find(({ at }) => {
    const sample = road(id).samples[Math.round(at / road(id).spacing)];
    return sample && Math.hypot(sample.x - near[0], sample.z - near[1]) < 3;
  })?.sides.length;
  assert.equal(open('avenue-0', [0, -80]), 2);
  assert.equal(open('avenue--400', [-400, -280]), 1);
  assert.equal(open('avenue-400', [400, 12]), 1);
});
