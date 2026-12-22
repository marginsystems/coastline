import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { citizenVoice, dogVoice, lineGain, LINES, linesFor, type Moment, type Voice } from './citizen-lines.ts';

const noon = { hour: 13, daylight: 1, rain: 0 }, night = { hour: 23, daylight: 0, rain: 0 }, storm = { hour: 13, daylight: 0.6, rain: 0.8 };
const people: readonly Voice[] = ['surfer', 'valley', 'casual', 'warm', 'elder-m', 'elder-f', 'harbor'];
const texts = (voice: Voice, moment: Moment, around = noon, dog = true, harbor = true): string[] => linesFor(voice, moment, around, dog, harbor).map(({ text }) => text);

test('every line has a clip and every clip has a line', () => {
  const clips = readdirSync('public/audio/npc').map((file) => file.replace('.ogg', '')).sort();
  assert.deepEqual([...new Set(LINES.map(({ id }) => id))].sort(), clips);
});

test('every voice greets on a sunny afternoon and answers danger', () => {
  for (const voice of people) {
    assert.ok(texts(voice, 'greet').length > 0, voice);
    assert.ok(texts(voice, 'honk').length > 0, voice);
    assert.ok(texts(voice, 'miss').length > 0, voice);
    assert.ok(texts(voice, 'threat').length + texts(voice, 'struck').length > 0, voice);
  }
});

test('nobody praises the sun at night or in the rain', () => {
  for (const around of [night, storm]) {
    for (const voice of people) {
      for (const text of texts(voice, 'greet', around)) assert.doesNotMatch(text, /sunshine|gorgeous|lovely day|clean today/i);
    }
  }
  for (const voice of people) for (const text of texts(voice, 'greet', night)) assert.doesNotMatch(text, /afternoon/i);
  for (const voice of people) for (const text of texts(voice, 'greet', storm)) assert.doesNotMatch(text, /afternoon|great weather|breeze/i);
});

test('dog lines need the dog, dock lines need the docks, horn lines need a horn', () => {
  assert.ok(texts('warm', 'greet', noon, true).some((text) => /pup/.test(text)));
  for (const moment of ['greet', 'honk', 'miss'] as const) assert.ok(texts('warm', moment, noon, false).every((text) => !/pup|my dog/.test(text)));
  assert.ok(texts('harbor', 'greet', noon, false, false).every((text) => !/docks/.test(text)));
  for (const voice of people) for (const text of texts(voice, 'miss')) assert.doesNotMatch(text, /the horn/);
});

test('a voice fits the citizen', () => {
  assert.equal(citizenVoice({ age: 'elder', body: 'woman', wardrobe: 'elder' }, true), 'elder-f');
  assert.equal(citizenVoice({ age: 'elder', body: 'man', wardrobe: 'elder' }, false), 'elder-m');
  assert.equal(citizenVoice({ age: 'adult', body: 'man', wardrobe: 'harbor' }, false), 'harbor');
  assert.equal(citizenVoice({ age: 'adult', body: 'woman', wardrobe: 'harbor' }, true), 'warm');
  assert.equal(citizenVoice({ age: 'young', body: 'man', wardrobe: 'park' }, false), 'surfer');
  assert.equal(citizenVoice({ age: 'adult', body: 'man', wardrobe: 'downtown' }, true), 'casual');
  assert.equal(dogVoice('corgi'), 'small-dog');
  assert.equal(dogVoice('husky'), 'big-dog');
});

test('loud clips are turned down to the same level as quiet ones', () => {
  for (const { level } of LINES) assert.ok(Math.abs(level + 20 * Math.log10(lineGain(level)) + 18) < 1e-9);
});
