import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeBulletWhiz,
  computeDistanceFilter,
  computeMalibuAmbienceMix,
  computeStereoPan,
  SPATIAL_AUDIO,
} from './spatial-audio.ts';

test('computeStereoPan pans left/right cleanly relative to camera right axis and blends near center', () => {
  const rightShot = computeStereoPan(20, 0, 0, 0, 1, 0);
  const leftShot = computeStereoPan(-20, 0, 0, 0, 1, 0);
  const aheadShot = computeStereoPan(0, 20, 0, 0, 1, 0);
  const closeShot = computeStereoPan(0.5, 0, 0, 0, 1, 0);

  assert.ok(Math.abs(rightShot - SPATIAL_AUDIO.panMax) < 1e-6);
  assert.ok(Math.abs(leftShot + SPATIAL_AUDIO.panMax) < 1e-6);
  assert.equal(aheadShot, 0);
  assert.ok(closeShot > 0 && closeShot < rightShot * 0.4, 'very close sources fade smoothly toward center');
});

test('computeDistanceFilter rolls off highs over range and adds coastal gunshot slapback tail', () => {
  const close = computeDistanceFilter(8);
  const mid = computeDistanceFilter(75);
  const far = computeDistanceFilter(155);
  const beyond = computeDistanceFilter(240);

  assert.equal(close.cutoffHz, SPATIAL_AUDIO.distantCutoffNearHz);
  assert.equal(close.tailVol, 0);
  assert.ok(mid.cutoffHz < close.cutoffHz && far.cutoffHz < mid.cutoffHz);
  assert.ok(mid.tailVol > 0.08 && far.tailDelay > mid.tailDelay && far.tailDur > mid.tailDur);
  assert.equal(beyond.tailVol, 0);
});

test('computeBulletWhiz detects close pass-bys with stereo pan and ignores far or self shots', () => {
  const passRight = computeBulletWhiz(1.2, 1.55, -25, 1.2, 1.55, 25, 0, 0, 0, 1, 0, 'sniper');
  assert.ok(passRight && passRight.proximity > 0.5 && passRight.pan > 0.2 && passRight.supersonic);

  const passLeft = computeBulletWhiz(-1.5, 1.55, -25, -1.5, 1.55, 25, 0, 0, 0, 1, 0, 'smg');
  assert.ok(passLeft && passLeft.pan < -0.2 && !passLeft.supersonic);

  const tooFar = computeBulletWhiz(12, 1.55, -25, 12, 1.55, 25, 0, 0, 0, 1, 0, 'ar');
  assert.equal(tooFar, null);

  const selfOrigin = computeBulletWhiz(0.2, 1.55, 0.2, 0.2, 1.55, 30, 0, 0, 0, 1, 0, 'ar');
  assert.equal(selfOrigin, null);

  const shootingAway = computeBulletWhiz(0, 1.55, 10, 0, 1.55, 40, 0, 0, 0, 1, 0, 'ar');
  assert.equal(shootingAway, null);
});

test('computeMalibuAmbienceMix swells Pacific surf near shore, adds bluff breeze, and muffles indoors', () => {
  const beach = computeMalibuAmbienceMix(0, 1.5, 595, 600, 0, false, 2, 1, 0);
  const inland = computeMalibuAmbienceMix(0, 1.5, 220, 600, 0, false, 2, 1, 0);
  const bluff = computeMalibuAmbienceMix(0, 32, 300, 600, 0, false, 2, 1, 0);
  const indoor = computeMalibuAmbienceMix(0, 1.5, 595, 600, 1, false, 2, 1, 0);
  const driving = computeMalibuAmbienceMix(0, 1.5, 595, 600, 0, true, 2, 1, 0);

  assert.ok(beach.surfVol > 0.08 && inland.surfVol === 0);
  assert.ok(bluff.breezeVol > beach.breezeVol);
  assert.ok(inland.townVol > beach.townVol);
  assert.ok(indoor.surfVol < beach.surfVol * 0.4 && indoor.indoorCutoffHz <= SPATIAL_AUDIO.indoorCutoffHz + 1);
  assert.ok(driving.surfVol < beach.surfVol * 0.5);
});
