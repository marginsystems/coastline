import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRadio, currentStation, currentTrack, nextStation, nextTrack, stationDisplay } from './radio.ts';

test('radio ignores track skip on single-track and off stations while cycling multi-track stations', () => {
  const radio = createRadio('rainline-fm');
  assert.equal(currentStation(radio).id, 'rainline-fm');
  assert.equal(nextTrack(radio), null, 'single-track station must not fake-skip and restart same track');

  const nightDrive = nextStation(radio);
  assert.equal(nightDrive.id, 'night-drive');
  assert.equal(stationDisplay(nightDrive), '104.3 FM · Night Drive');
  const first = currentTrack(radio);
  const second = nextTrack(radio);
  const third = nextTrack(radio);
  const wrapped = nextTrack(radio);
  assert.ok(first && second && third && wrapped);
  assert.notEqual(second.id, first.id);
  assert.notEqual(third.id, second.id);
  assert.equal(wrapped.id, first.id);

  const off = nextStation(radio);
  assert.equal(off.id, 'off');
  assert.equal(stationDisplay(off), 'Radio Off');
  assert.equal(currentTrack(radio), null);
  assert.equal(nextTrack(radio), null);
});
