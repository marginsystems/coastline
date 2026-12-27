import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseOwaGameEvent, parseOwaWorld } from './owa-realtime.ts';
import { readResidentDecision, readRoomDeaths } from './resident-wire.ts';

test('resident decisions are server messages and ordinary events cannot forge one', () => {
  const raw = { t: 'resident', result: [42, 2, -5, 0] };
  assert.equal(parseOwaGameEvent({ k: raw.t, ...raw }), null);
  assert.deepEqual(readResidentDecision(raw.result), { id: 42, status: 'home', vx: -5, vz: 0 });
  assert.equal(readResidentDecision([-1, 2]), undefined);
  assert.equal(readResidentDecision([0, 99]), undefined);
  assert.equal(readResidentDecision([0, 1, 120, 0]), undefined);
  assert.equal(readRoomDeaths([[0, 99]]), undefined);
  const base = { layout: 'test', props: [] };
  assert.deepEqual(parseOwaWorld(base), base);
  assert.deepEqual(parseOwaWorld({ ...base, deaths: [[0, 2]] })?.deaths, [{ id: 0, status: 'home', vx: 0, vz: 0 }]);
});

test('room baselines skip living residents without losing casualties or room support', () => {
  assert.deepEqual(readRoomDeaths([[0, 0]]), []);
  const mixed = { layout: 'test', props: [], deaths: [[42, 2], [3, 0], [7, 4]] };
  assert.deepEqual(parseOwaWorld(mixed)?.deaths, [
    { id: 42, status: 'home', vx: 0, vz: 0 },
    { id: 7, status: 'leisure-park', vx: 0, vz: 0 },
  ]);
});
