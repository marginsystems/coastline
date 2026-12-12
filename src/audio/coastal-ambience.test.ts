import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCoastalAmbience } from './coastal-ambience.ts';

test('coastal ambience handles unlock, mute, adrenaline duck, and frame updates safely without AudioContext', () => {
  const amb = createCoastalAmbience();
  assert.doesNotThrow(() => {
    amb.unlock();
    amb.setMuted(false, 0.8);
    amb.update({ x: 0, y: 2, z: 580, shoreZ: 600, shelter: 0.2, driving: false, elapsed: 4.5, rightX: 1, rightZ: 0 });
    amb.triggerAdrenalineDuck(0.85);
    amb.setMuted(true, 0);
  });
});
