import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createFootMotionTracker, FOOT_MOTION_TUNE, type FootMotionSnapshot } from './foot-motion-sfx.ts';

function baseSnap(overrides: Partial<FootMotionSnapshot> = {}): FootMotionSnapshot {
  return {
    onFoot: true,
    alive: true,
    ragdoll: false,
    x: 0,
    z: 0,
    vy: 0,
    grounded: true,
    sprinting: false,
    crouched: false,
    sliding: false,
    mantling: false,
    swimming: false,
    surface: 'road',
    activeSlot: 1,
    weapon: 'ar',
    ...overrides,
  };
}

test('foot motion tracker emits footsteps by actual travel, jump/land, slide, mantle, and weapon draws cleanly', () => {
  const log: string[] = [];
  const tracker = createFootMotionTracker({
    onStep(surface, sprinting, crouched, sheltered) {
      log.push(`step:${surface}:${sprinting ? 'sprint' : crouched ? 'crouch' : 'walk'}${sheltered ? ':in' : ''}`);
    },
    onJump() { log.push('jump'); },
    onLand(intensity) { log.push(`land:${intensity > 0.3 ? 'hard' : 'soft'}`); },
    onSlideStart() { log.push('slide'); },
    onMantleStart() { log.push('mantle'); },
    onWeaponDraw(w) { log.push(`draw:${w}`); },
  });

  tracker.update(baseSnap({ x: 0 }));
  assert.equal(log.length, 0, 'initial frame must not emit weapon draw or movement cues');

  tracker.update(baseSnap({ x: 0.9 }));
  tracker.update(baseSnap({ x: 1.85 }));
  assert.deepEqual(log, ['step:road:walk']);

  tracker.update(baseSnap({ x: 1.85, activeSlot: 2, weapon: 'shotgun' }));
  assert.equal(log[log.length - 1], 'draw:shotgun');

  tracker.update(baseSnap({ x: 2.0, sliding: true, crouched: true, activeSlot: 2, weapon: 'shotgun' }));
  assert.equal(log[log.length - 1], 'slide');

  tracker.update(baseSnap({ x: 2.2, sliding: false, grounded: false, vy: FOOT_MOTION_TUNE.jumpMinVy + 2, activeSlot: 2, weapon: 'shotgun' }));
  assert.equal(log[log.length - 1], 'jump');

  tracker.update(baseSnap({ x: 2.4, grounded: false, vy: -9.5, activeSlot: 2, weapon: 'shotgun' }));
  tracker.update(baseSnap({ x: 2.6, grounded: true, vy: 0, activeSlot: 2, weapon: 'shotgun' }));
  assert.equal(log[log.length - 1], 'land:hard');

  tracker.update(baseSnap({ x: 2.65, grounded: false, vy: -8, activeSlot: 2, weapon: 'shotgun' }));
  tracker.update(baseSnap({ x: 2.7, mantling: true, grounded: false, vy: 0, activeSlot: 2, weapon: 'shotgun' }));
  assert.equal(log[log.length - 1], 'mantle');
  const countAfterMantle = log.length;
  tracker.update(baseSnap({ x: 2.8, mantling: false, grounded: true, vy: 0, activeSlot: 2, weapon: 'shotgun' }));
  assert.equal(log.length, countAfterMantle, 'completing a mantle after a fall must not play a hard landing thud');

  const countBeforeTeleport = log.length;
  tracker.update(baseSnap({ x: 80, grounded: true, mantling: false, activeSlot: 2, weapon: 'shotgun' }));
  assert.equal(log.length, countBeforeTeleport, 'discontinuous teleport must not emit phantom footsteps');

  tracker.update(baseSnap({ onFoot: false, x: 80, activeSlot: 1, weapon: 'ar' }));
  tracker.update(baseSnap({ onFoot: true, x: 80, activeSlot: 1, weapon: 'ar' }));
  assert.equal(log.length, countBeforeTeleport, 'exiting a vehicle back to on-foot must not spam weapon draw');

  tracker.update(baseSnap({ x: 80.5, grounded: false, vy: -1.4 }));
  const beforeCoyote = log.length;
  tracker.update(baseSnap({ x: 80.8, grounded: false, vy: FOOT_MOTION_TUNE.jumpMinVy + 3 }));
  assert.equal(log[log.length - 1], 'jump', 'coyote-time jump right after stepping off a ledge must emit jump cue');
  tracker.update(baseSnap({ x: 81.1, grounded: false, vy: FOOT_MOTION_TUNE.jumpMinVy + 1.5 }));
  assert.equal(log.length, beforeCoyote + 1, 'continued upward ascent after jump must not double-trigger jump cue');

  tracker.update(baseSnap({ x: 81.2, grounded: true, vy: 0, sheltered: true }));
  tracker.update(baseSnap({ x: 83.2, grounded: true, vy: 0, sheltered: true }));
  assert.equal(log[log.length - 1], 'step:road:walk:in', 'sheltered footsteps must forward indoor acoustic flag');
});
