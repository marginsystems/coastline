import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createRadio,
  currentStation,
  currentTrack,
  nextStation,
  nextTrack,
  RADIO_STATIONS,
  radioBroadcastOffset,
  stationDisplay,
} from './radio.ts';

function deterministicRng(seed = 1337): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test('Rainline FM opens with Labubu, plays different songs after it without back-to-back repeats, and cycles the full playlist', () => {
  const radio = createRadio('rainline-fm', deterministicRng(42));
  const station = currentStation(radio);
  assert.equal(station.id, 'rainline-fm');
  assert.equal(stationDisplay(station), '98.7 FM · Rainline FM');
  assert.ok(station.tracks.length >= 6);

  const opening = currentTrack(radio);
  assert.equal(opening?.id, 'labubu');

  const firstCycle = new Set<string>([opening.id]);
  let prevId = opening.id;
  for (let i = 1; i < station.tracks.length; i++) {
    const next = nextTrack(radio);
    assert.ok(next);
    assert.notEqual(next.id, prevId, 'must never replay the same song back-to-back');
    firstCycle.add(next.id);
    prevId = next.id;
  }
  assert.equal(firstCycle.size, station.tracks.length, 'must play every distinct song before repeating');

  for (let i = 0; i < station.tracks.length * 2; i++) {
    const next = nextTrack(radio);
    assert.ok(next);
    assert.notEqual(next.id, prevId, 'reshuffle boundary must never repeat the track that just ended');
    prevId = next.id;
  }
});

test('Night Drive cycles varied tracks without immediate repeats and Radio Off stays silent', () => {
  const radio = createRadio('rainline-fm', deterministicRng(99));
  const nightDrive = nextStation(radio);
  assert.equal(nightDrive.id, 'night-drive');
  assert.equal(stationDisplay(nightDrive), '104.3 FM · Night Drive');
  const first = currentTrack(radio);
  assert.ok(first);
  let prev = first.id;
  const seen = new Set<string>([prev]);
  for (let i = 1; i < nightDrive.tracks.length; i++) {
    const next = nextTrack(radio);
    assert.ok(next);
    assert.notEqual(next.id, prev);
    seen.add(next.id);
    prev = next.id;
  }
  assert.equal(seen.size, nightDrive.tracks.length);

  const off = nextStation(radio);
  assert.equal(off.id, 'off');
  assert.equal(stationDisplay(off), 'Radio Off');
  assert.equal(currentTrack(radio), null);
  assert.equal(nextTrack(radio), null);

  assert.ok(RADIO_STATIONS.length >= 3);
  assert.ok(radioBroadcastOffset(1, 2, 12.5) > 12.5);
});
