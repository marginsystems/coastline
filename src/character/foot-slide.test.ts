import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorld } from '../../sim/world.ts';
import { loadCharacterAssetsFromDisk } from '../../test/character-rig.ts';
import {
  combatStrafeCases,
  FOOT_SLIDE,
  formatLocomotionReport,
  measureLocomotion,
  transitionCases,
  unarmedExplorationCases,
} from './foot-slide.ts';

test('unarmed exploration orients toward travel and preserves natural toe roll and spine motion', async () => {
  const assets = await loadCharacterAssetsFromDisk();
  const world = createWorld();
  const rows = unarmedExplorationCases().map((c) => measureLocomotion(assets, world, c));
  console.log(formatLocomotionReport(rows));
  for (const r of rows) {
    assert.ok(r.travelled > 4, `${r.name}: insufficient travel ${r.travelled}`);
    assert.ok(r.meanFacingOffTravel < FOOT_SLIDE.unarmedFacingOffTravelLimitRadians, `${r.name}: body did not orient to travel (${r.meanFacingOffTravel.toFixed(3)} rad)`);
    assert.ok(r.toeFlexRange > FOOT_SLIDE.minToeFlexRadians, `${r.name}: toe bone looks frozen (${r.toeFlexRange.toFixed(3)} rad)`);
    assert.ok(r.spineMotionRange > FOOT_SLIDE.minSpineMotionRadians, `${r.name}: spine looks locked/overwritten (${r.spineMotionRange.toFixed(3)} rad)`);
    assert.ok(r.minSoleY > FOOT_SLIDE.minSoleClearanceM, `${r.name}: sole penetrated ground (${r.minSoleY.toFixed(3)} m)`);
    assert.ok(r.maxAnkleJump < FOOT_SLIDE.maxBoneStepM, `${r.name}: ankle snapped ${r.maxAnkleJump.toFixed(3)} m in one frame`);
  }
});

test('combat aiming strafes cleanly across all eight directions while keeping the chest on aim', async () => {
  const assets = await loadCharacterAssetsFromDisk();
  const world = createWorld();
  const rows = combatStrafeCases().map((c) => measureLocomotion(assets, world, c));
  console.log(formatLocomotionReport(rows));
  for (const r of rows) {
    assert.ok(r.travelled > 2, `${r.name}: insufficient travel ${r.travelled}`);
    assert.ok(r.meanChestOffAim < FOOT_SLIDE.combatChestOffAimLimitRadians, `${r.name}: chest drifted off aim (${r.meanChestOffAim.toFixed(3)} rad)`);
    assert.ok(r.clipSlide.mean < FOOT_SLIDE.naturalSlideLimitMS, `${r.name}: excessive raw foot slide (${r.clipSlide.mean.toFixed(3)} m/s)`);
    assert.ok(r.minSoleY > FOOT_SLIDE.minSoleClearanceM, `${r.name}: sole penetrated ground (${r.minSoleY.toFixed(3)} m)`);
    assert.ok(r.maxAnkleJump < FOOT_SLIDE.maxBoneStepM, `${r.name}: ankle snapped ${r.maxAnkleJump.toFixed(3)} m in one frame`);
  }
});

test('sprinting, crouching and rapid direction reversals stay grounded and continuous without bone pops', async () => {
  const assets = await loadCharacterAssetsFromDisk();
  const world = createWorld();
  const rows = transitionCases().map((c) => measureLocomotion(assets, world, c));
  console.log(formatLocomotionReport(rows));
  for (const r of rows) {
    assert.ok(r.minSoleY > FOOT_SLIDE.minSoleClearanceM, `${r.name}: sole penetrated ground (${r.minSoleY.toFixed(3)} m)`);
    assert.ok(r.maxAnkleJump < FOOT_SLIDE.maxBoneStepM, `${r.name}: ankle snapped ${r.maxAnkleJump.toFixed(3)} m in one frame`);
  }
});
