import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CITIZEN_VOICES, createCitizenVoices, voiceMix, type VoiceSpeaker } from './citizen-voices.ts';
import { createSpeechChannel, SPEECH } from './speech-channel.ts';

const person = (id: number, x: number, z: number, more: Partial<VoiceSpeaker> = {}): VoiceSpeaker => ({
  id, seed: id * 977, name: `Citizen ${id}`, voice: 'casual', x, z, yaw: Math.atan2(-x, -z), calm: true, withDog: false, atHarbor: false, ...more,
});

function street(people: VoiceSpeaker[]) {
  const said: { at: number; url: string; pan: number; volume: number }[] = [], captions: { at: number; speaker: string; text: string }[] = [], spoke: number[] = [];
  let time = 0, busy = 0;
  const channel = createSpeechChannel({ show: (speaker, text) => { captions.push({ at: time, speaker, text }); }, hide: () => undefined, dispose: () => undefined });
  const voices = createCitizenVoices({
    say: (url, { pan, volume, rate }, onStart) => {
      assert.ok(rate >= 0.96 && rate <= 1.04);
      assert.ok(time >= busy, `${url} talks over the last line`);
      busy = time + 1.35;
      said.push({ at: time, url, pan, volume });
      onStart();
    },
  }, channel, (speaker) => { spoke.push(speaker.id); });
  const run = (seconds: number, { speed = 0, driving = false, talking = false, x = 0, z = 0 } = {}) => {
    for (let i = 0; i < seconds * 30; i++) {
      channel.step(time += 1 / 30);
      voices.step(people, time, { x, z, speed, driving, rightX: -1, rightZ: 0 }, { hour: 14, daylight: 1, rain: 0 }, talking);
    }
  };
  return { said, captions, spoke, voices, channel, run, people };
}

test('a calm citizen who faces you greets once, with a caption that names them', () => {
  const { said, captions, run } = street([person(1, 0, 4)]);
  run(40);
  assert.equal(said.length, 1);
  assert.match(said[0]?.url ?? '', /casual-greet/);
  assert.equal(captions[0]?.speaker, 'Citizen 1');
});

test('nobody greets from behind, from far away, upset, or a car that drives past', () => {
  for (const [who, how] of [
    [person(1, 0, 4, { yaw: 0 }), {}], [person(1, 0, CITIZEN_VOICES.greetReach + 0.5), {}],
    [person(1, 0, 4, { calm: false }), {}], [person(1, 0, 4), { driving: true, speed: 8 }],
  ] as const) {
    const { said, run } = street([who]);
    run(20, how);
    assert.equal(said.length, 0);
  }
});

test('a crowd greets one at a time, with pauses, and does not repeat a line', () => {
  const voices = ['casual', 'valley', 'surfer', 'elder-m', 'harbor', 'elder-f'] as const;
  const { said, run } = street(voices.map((voice, i) => person(i, Math.sin(i) * 3, Math.cos(i) * 3, { voice })));
  run(60);
  assert.ok(said.length >= 4 && said.length <= 6, String(said.length));
  said.forEach((line, i) => { if (i > 0) assert.ok(line.at - (said[i - 1]?.at ?? 0) >= CITIZEN_VOICES.greetGap - 0.05); });
  assert.equal(new Set(said.map(({ url }) => url)).size, said.length);
});

test('gunfire gets one shocked line at a time and ends the small talk', () => {
  const { said, voices, run, people } = street([person(1, 4, 0), person(2, -5, 0), person(3, 0, 8)]);
  run(0.1, { x: 0, z: 90 });
  for (let i = 0; i < 40; i++) {
    voices.react('threat', 0, 1, people);
    run(0.1);
  }
  assert.equal(said.length, 1);
  assert.match(said[0]?.url ?? '', /panic/);
  run(CITIZEN_VOICES.uneasy - 5);
  assert.equal(said.length, 1);
});

test('a near miss at speed is shouted, a slow pass is not', () => {
  const slow = street([person(1, 3, 0, { yaw: 0, calm: false })]);
  slow.run(5, { driving: true, speed: 9 });
  assert.equal(slow.said.length, 0);
  const fast = street([person(1, 3, 0, { yaw: 0 })]);
  fast.run(1, { driving: true, speed: 16 });
  assert.equal(fast.said.length, 1);
  assert.ok((fast.said[0]?.pan ?? 0) < -0.5);
});

test('only the robbed driver protests, and talking to someone gets an answer', () => {
  const { said, spoke, voices, run, people } = street([person(1, 1, 0, { calm: false }), person(2, 3, 0, { calm: false, voice: 'warm' })]);
  run(0.1);
  assert.ok(voices.react('robbed', 1, 0, people, 2));
  assert.deepEqual(spoke, [2]);
  assert.match(said[0]?.url ?? '', /warm-panic/);
  const quiet = street([person(4, 0, 6, { yaw: 0 })]);
  quiet.run(3);
  assert.equal(quiet.said.length, 0);
  quiet.run(2, { talking: true });
  assert.deepEqual(quiet.spoke, [4]);
});

test('dogs pulling at each other bark once from the nearer dog without starting a panic', () => {
  const { said, spoke, run } = street([
    person(1, -9, 1, { voice: 'big-dog', barking: true, calm: false }),
    person(2, 6, 1, { voice: 'small-dog', barking: true, calm: false }),
    person(3, 0, 3),
  ]);
  run(4);
  assert.deepEqual(spoke, [2]);
  assert.match(said[0]?.url ?? '', /dog-alert-1/);
  assert.ok((said[0]?.pan ?? 0) < 0);
  run(0.1, { talking: true });
  assert.deepEqual(spoke, [2, 3]);
});

test('voices fade and dull with distance', () => {
  const near = voiceMix(2, 'greet', false), far = voiceMix(15, 'greet', false);
  assert.ok(near.volume > far.volume * 3 && near.cutoffHz > far.cutoffHz);
  assert.equal(voiceMix(CITIZEN_VOICES.silence, 'threat', false).volume, 0);
  assert.ok(voiceMix(2, 'threat', false).volume > near.volume && voiceMix(2, 'greet', true).volume < near.volume);
});

test('a line that loads too slowly gives the street back, one that starts holds it to the end', () => {
  let start = (): void => undefined, shown = 0, time = 0;
  const channel = createSpeechChannel({ show: () => { shown++; }, hide: () => undefined, dispose: () => undefined });
  const voices = createCitizenVoices({ say: (_url, _sound, onStart) => { start = onStart; } }, channel);
  const run = (seconds: number): void => {
    channel.step(time += seconds);
    voices.step([], time, { x: 0, z: 0, speed: 0, driving: false, rightX: -1, rightZ: 0 }, { hour: 14, daylight: 1, rain: 0 });
  };
  run(1);
  assert.ok(voices.react('honk', 0, 1, [person(1, 0, 4)]));
  assert.equal(channel.quietFor(0), false);
  run(SPEECH.loadWait + SPEECH.breath);
  assert.ok(channel.quietFor(0));
  assert.equal(shown, 0);
  run(CITIZEN_VOICES.urgentAgain + CITIZEN_VOICES.lineAgain.urgent);
  assert.ok(voices.react('honk', 0, 1, [person(1, 0, 4)]));
  run(SPEECH.loadWait - 0.1);
  start();
  run(1.5);
  assert.equal(shown, 1);
  assert.equal(channel.quietFor(0), false);
  run(1);
  assert.ok(channel.quietFor(0));
});
