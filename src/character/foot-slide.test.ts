import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorld } from '../../sim/world.ts';
import { loadCharacterAssetsFromDisk } from '../../test/character-rig.ts';
import { directionCases, FOOT_SLIDE, formatFootSlideReport, measureFootSlide, sprintAndCrouchCases, switchingCases, type FootSlideReport } from './foot-slide.ts';

const STRAFE_BACK_DIAGONAL = /strafe|backpedal|diagonal/;
const SPAM = /A\/D spam/;
const SPRINT = /^sprint/;

function assertPlanted(r: FootSlideReport): void {
  assert.ok(r.planted.frames >= FOOT_SLIDE.minPlantedFrames, `${r.name}: only ${r.planted.frames} planted frames`);
  assert.ok(r.planted.mean < FOOT_SLIDE.plantedSlideLimitMS, `${r.name}: planted feet slide ${r.planted.mean.toFixed(3)} m/s`);
  assert.ok(r.planted.p95 < FOOT_SLIDE.plantedSlideP95LimitMS, `${r.name}: planted feet slide ${r.planted.p95.toFixed(3)} m/s at the 95th percentile`);
  assert.ok(r.plantedMoving.mean < FOOT_SLIDE.plantedSlideLimitMS, `${r.name}: planted feet slide ${r.plantedMoving.mean.toFixed(3)} m/s while moving`);
  if (!SPAM.test(r.name)) {
    assert.ok(r.plantedMoving.frames >= FOOT_SLIDE.minPlantedFrames, `${r.name}: only ${r.plantedMoving.frames} planted frames while moving`);
    assert.ok(r.meanChestOffAim < FOOT_SLIDE.chestOffAimLimitRadians, `${r.name}: chest turned ${r.meanChestOffAim.toFixed(3)} rad off the aim`);
    assert.ok(r.clip.mean < FOOT_SLIDE.clipSlideLimitMS, `${r.name}: the animation itself skates ${r.clip.mean.toFixed(3)} m/s before foot planting`);
  }
  if (!SPRINT.test(r.name)) {
    assert.ok(r.plantedMoving.p95 < FOOT_SLIDE.plantedSlideP95LimitMS, `${r.name}: planted feet slide ${r.plantedMoving.p95.toFixed(3)} m/s at the 95th percentile while moving`);
  }
  assert.ok(r.worstLegsOffTravel < FOOT_SLIDE.legsOffTravelLimitRadians, `${r.name}: legs ${r.worstLegsOffTravel.toFixed(3)} rad off the travel line`);
}

for (const weapon of [null, 'ar'] as const) {
  test(`planted feet hold while strafing, backpedalling and moving diagonally at walk and jog${weapon ? ' with a rifle' : ''}`, async () => {
    const assets = await loadCharacterAssetsFromDisk();
    const world = createWorld();
    const rows = directionCases(weapon).map((c) => measureFootSlide(assets, world, c));
    console.log(formatFootSlideReport(rows));
    assert.equal(rows.filter((r) => STRAFE_BACK_DIAGONAL.test(r.name)).length, 14);
    for (const r of rows) assertPlanted(r);
  });

  test(`planted feet hold through direction switches and turning${weapon ? ' with a rifle' : ''}`, async () => {
    const assets = await loadCharacterAssetsFromDisk();
    const world = createWorld();
    const rows = switchingCases(weapon).map((c) => measureFootSlide(assets, world, c));
    console.log(formatFootSlideReport(rows));
    for (const r of rows) assertPlanted(r);
  });
}

test('planted feet hold while sprinting and crouch walking', async () => {
  const assets = await loadCharacterAssetsFromDisk();
  const world = createWorld();
  const rows = sprintAndCrouchCases().map((c) => measureFootSlide(assets, world, c));
  console.log(formatFootSlideReport(rows));
  for (const r of rows) {
    assertPlanted(r);
    if (SPRINT.test(r.name)) {
      assert.ok(r.planted.worst / FOOT_SLIDE.renderHz < 0.01, r.name + ' shifts a planted toe more than one centimetre');
    }
  }
});
