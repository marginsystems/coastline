import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classifyShiftAcoustic,
  createDriveAcousticsTracker,
  DRIVE_ACOUSTICS,
  evaluateSuspensionCue,
  type DriveAcousticsStep,
} from './drive-acoustics.ts';

function step(over: Partial<DriveAcousticsStep> = {}): DriveAcousticsStep {
  return {
    gearBefore: 2,
    gearAfter: 2,
    rpm: 0.5,
    throttle: 0.4,
    speed: 22,
    boosting: false,
    onRoad: true,
    surface: 'road',
    wetness: 0,
    curbStrike: 0,
    landed: 0,
    hadCrashImpact: false,
    dt: 1 / 60,
    ...over,
  };
}

test('evaluateSuspensionCue distinguishes curb hops, hard jump landings, and tiny noise', () => {
  assert.equal(evaluateSuspensionCue(0.1, 0.4), null);
  const curb = evaluateSuspensionCue(1.2, 0);
  assert.ok(curb && curb.intensity > 0 && !curb.hardLanding);
  const hard = evaluateSuspensionCue(0, DRIVE_ACOUSTICS.landHardSpeed + 2);
  assert.ok(hard && hard.hardLanding && hard.intensity > curb.intensity && hard.shake > curb.shake);
});

test('classifyShiftAcoustic differentiates normal upshifts, hot upshift crackles, and sporty downshift burbles', () => {
  assert.equal(classifyShiftAcoustic(0, 1, 0.65, 0.5, 14, false), 'upshift');
  assert.equal(classifyShiftAcoustic(0, 1, 0.9, 1, 14, true), 'upshift-crackle');
  assert.equal(classifyShiftAcoustic(1, 2, 0.88, 0.95, 25, false), 'upshift-crackle');
  assert.equal(classifyShiftAcoustic(2, 1, 0.55, 0, 20, false), 'downshift-burble');
  assert.equal(classifyShiftAcoustic(1, 0, 0.5, 0, 6, false), 'none');
  assert.equal(classifyShiftAcoustic(-1, 0, 0.9, 1, 10, true), 'none');
  assert.equal(classifyShiftAcoustic(0, 1, 0.9, 1, 14, true, true), 'none');
});

test('drive acoustics tracker plays curb/landing thumps, skips dry road water splashes, and triggers shift crackles/burbles', () => {
  const varied: string[] = [];
  const sounds: string[] = [];
  const thumps: { readonly intensity: number; readonly hard: boolean }[] = [];
  const shakes: number[] = [];
  let shifts = 0;

  const tracker = createDriveAcousticsTracker({
    playVaried(group) { varied.push(group); return true; },
    playSound(name) { sounds.push(name); },
    playSuspensionThump(intensity, hard) { thumps.push({ intensity, hard }); },
    onShift() { shifts++; },
    shakeCar(amount) { shakes.push(amount); },
    random: () => 0.1,
  });

  tracker.step(step({ onRoad: false, surface: 'sand', speed: 20 }));
  tracker.step(step({ onRoad: true, surface: 'road', speed: 20, wetness: 0 }));
  assert.ok(!sounds.includes('splash'), 'sunny dry asphalt re-entry must never play a water splash');
  assert.ok(varied.includes('chirp'), 'snapping from sand onto dry asphalt at speed should chirp');

  tracker.step(step({ onRoad: false, surface: 'water', speed: 12 }));
  assert.ok(sounds.includes('splash'), 'entering actual ocean water at speed should splash');

  tracker.step(step({ onRoad: true, surface: 'road', curbStrike: 1.8, landed: 0, hadCrashImpact: false }));
  assert.equal(thumps.length, 1);
  assert.equal(thumps[0]?.hard, false);
  assert.equal(shakes.length, 1);

  tracker.step(step({ onRoad: true, surface: 'road', landed: 7.5, hadCrashImpact: true, dt: 0.2 }));
  assert.equal(thumps.length, 2);
  assert.equal(thumps[1]?.hard, true);
  assert.equal(shakes.length, 1, 'crash impact already shook camera so landing skips duplicate shake');

  tracker.step(step({ gearBefore: 2, gearAfter: 3, rpm: 0.9, throttle: 1, boosting: true, dt: 0.2 }));
  assert.ok(varied.includes('gear') && varied.includes('backfire'));
  assert.equal(shifts, 1);

  varied.length = 0;
  tracker.step(step({ gearBefore: 3, gearAfter: 2, rpm: 0.55, throttle: 0, speed: 24, dt: 1.0 }));
  assert.deepEqual(varied, ['backfire']);
  assert.equal(shifts, 2);
});
