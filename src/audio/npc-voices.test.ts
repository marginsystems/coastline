import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { createNpcVoiceDirector, NPC_VOICE_CLIPS, pickVoiceClip, voiceSpatialMix, type SpeechCue, type VoiceSpeaker } from './npc-voices.ts';

test('every cataloged NPC voice clip exists on disk in public/audio/npc', () => {
  assert.ok(NPC_VOICE_CLIPS.length >= 39);
  for (const c of NPC_VOICE_CLIPS) {
    assert.ok(existsSync(join('public', c.url)), `missing audio file public/${c.url}`);
  }
});

test('voiceSpatialMix attenuates smoothly with distance and silences far speakers', () => {
  const close = voiceSpatialMix(2, false, false);
  const mid = voiceSpatialMix(12, false, false);
  const far = voiceSpatialMix(30, false, false);
  assert.ok(close.volume > mid.volume && mid.volume > 0);
  assert.equal(far.volume, 0);
  assert.ok(close.cutoffHz > mid.cutoffHz);
});

test('horn reactions pick a bystander the listener can actually hear', () => {
  const played: string[] = [];
  const director = createNpcVoiceDirector({ playUrl: (url) => { played.push(url); } });
  const speakers: VoiceSpeaker[] = [
    { id: 1, seed: 1, x: 100, z: 0, voice: 'warm', label: 'Far Bystander' },
    { id: 2, seed: 2, x: 8, z: 0, voice: 'surfer', label: 'Near Bystander' },
  ];
  const listener = { x: 0, z: 0, speed: 0, driving: false, axes: { rightX: 1, rightZ: 0 } };
  const cue = director.triggerEvent(speakers, 99, 0, 'horn', listener, 5);
  assert.equal(cue, null);
  const heard = director.triggerEvent(speakers, 4, 0, 'horn', listener, 6);
  assert.ok(heard);
  assert.equal(heard.speaker, 'Near Bystander');
  assert.equal(played.length, 1);
});

test('createNpcVoiceDirector greets nearby players, reacts to horns and panic, and respects cooldowns', () => {
  const played: string[] = [];
  const cues: SpeechCue[] = [];
  const director = createNpcVoiceDirector(
    { playUrl: (url) => { played.push(url); } },
    (cue) => { cues.push(cue); },
  );
  const speakers: VoiceSpeaker[] = [
    { id: 1, seed: 42, x: 2, z: 0, voice: 'warm', label: 'Dog Walker', dogBreed: 'golden', dogX: 2.5, dogZ: 0.4 },
    { id: 2, seed: 99, x: 4, z: 0, voice: 'surfer', label: 'Malibu Surfer' },
  ];
  const listener = { x: 0, z: 0, speed: 0, driving: false, axes: { rightX: 1, rightZ: 0 } };
  const first = director.stepProximity(speakers, listener, 10);
  assert.ok(first);
  assert.equal(played.length, 1);
  assert.equal(cues.length, 1);
  assert.equal(director.stepProximity(speakers, listener, 11), null);
  const hornCue = director.triggerEvent(speakers, 0, 0, 'horn', listener, 12);
  assert.ok(hornCue);
  assert.ok(played.some((u) => u.includes('horn')));
  const nextGreet = pickVoiceClip('surfer', 'greet', 1);
  assert.ok(nextGreet && nextGreet.id === 'surfer-greet-2');
});
