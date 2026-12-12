import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ACTIVE_RELOAD,
  GUNPLAY_TUNE,
  SHELL_RELOAD,
  availableFireModes,
  computeShotBallistics,
  createGunplayState,
  cycleFireMode,
  defaultFireMode,
  evaluateActiveReload,
  fireModeLabel,
  resetGunplayForWeapon,
  stepGunplay,
  stepShellReload,
} from './gunplay.ts';
import { mulberry32 } from './rng.ts';
import { WEAPON_IDS } from './weapons.ts';

test('fire modes expose weapon-specific options, defaults, cycling, and labels', () => {
  assert.deepEqual(availableFireModes('ar'), ['auto', 'burst', 'semi']);
  assert.deepEqual(availableFireModes('smg'), ['auto', 'burst']);
  assert.deepEqual(availableFireModes('shotgun'), ['semi']);
  assert.deepEqual(availableFireModes('sniper'), ['semi']);

  assert.equal(defaultFireMode('ar'), 'auto');
  assert.equal(defaultFireMode('smg'), 'auto');
  assert.equal(defaultFireMode('shotgun'), 'semi');
  assert.equal(defaultFireMode('sniper'), 'semi');

  assert.equal(cycleFireMode('ar', 'auto'), 'burst');
  assert.equal(cycleFireMode('ar', 'burst'), 'semi');
  assert.equal(cycleFireMode('ar', 'semi'), 'auto');

  assert.equal(cycleFireMode('smg', 'auto'), 'burst');
  assert.equal(cycleFireMode('smg', 'burst'), 'auto');
  assert.equal(cycleFireMode('smg', 'semi'), 'auto');

  assert.equal(cycleFireMode('shotgun', 'semi'), 'semi');
  assert.equal(cycleFireMode('shotgun', 'auto'), 'semi');
  assert.equal(cycleFireMode('sniper', 'semi'), 'semi');

  assert.equal(fireModeLabel('auto'), 'AUTO');
  assert.equal(fireModeLabel('burst'), 'BURST');
  assert.equal(fireModeLabel('semi'), 'SEMI');
});

test('progressive bloom climbs to cap, decays smoothly when idle, and tightens in burst and semi modes', () => {
  const autoState = createGunplayState('ar');
  const burstState = createGunplayState('ar');
  const semiState = createGunplayState('ar');
  const rngA = mulberry32(42);
  const rngB = mulberry32(42);
  const rngC = mulberry32(42);

  const firstAuto = computeShotBallistics(
    autoState,
    'ar',
    { ads: false, moving: false, crouched: false, airborne: false, fireMode: 'auto' },
    rngA,
  );
  const secondAuto = computeShotBallistics(
    autoState,
    'ar',
    { ads: false, moving: false, crouched: false, airborne: false, fireMode: 'auto' },
    rngA,
  );
  assert.ok(secondAuto.spreadRad > firstAuto.spreadRad, 'consecutive shots should widen spread via bloom');
  assert.equal(autoState.shotIndex, 2);

  computeShotBallistics(
    burstState,
    'ar',
    { ads: false, moving: false, crouched: false, airborne: false, fireMode: 'burst' },
    rngB,
  );
  computeShotBallistics(
    semiState,
    'ar',
    { ads: false, moving: false, crouched: false, airborne: false, fireMode: 'semi' },
    rngC,
  );
  assert.ok(semiState.bloom < burstState.bloom, 'semi bloom should stay tighter than burst');
  assert.ok(burstState.bloom < autoState.bloom / 2, 'burst bloom per shot should stay tighter than auto');

  for (let i = 0; i < 30; i++) {
    computeShotBallistics(
      autoState,
      'ar',
      { ads: false, moving: false, crouched: false, airborne: false, fireMode: 'auto' },
      rngA,
    );
  }
  assert.equal(autoState.bloom, GUNPLAY_TUNE.weapons.ar.maxBloom);

  const bloomBeforeFiringStep = autoState.bloom;
  stepGunplay(autoState, 'ar', 0.1, false, false, true);
  assert.equal(autoState.bloom, bloomBeforeFiringStep);

  stepGunplay(autoState, 'ar', 0.1, false, false, false);
  assert.ok(autoState.bloom < bloomBeforeFiringStep && autoState.bloom > 0);

  stepGunplay(autoState, 'ar', 2.0, false, false, false);
  assert.equal(autoState.bloom, 0);
  assert.equal(autoState.shotIndex, 0);
});

test('weapons produce distinct deterministic recoil curves for AR, SMG, shotgun, and sniper', () => {
  const arState = createGunplayState('ar');
  const arRng = mulberry32(101);
  const arShots = Array.from({ length: 8 }, () =>
    computeShotBallistics(
      arState,
      'ar',
      { ads: false, moving: false, crouched: false, airborne: false, fireMode: 'auto' },
      arRng,
    ),
  );
  const arEarlyPitch = (arShots[0]?.kickPitch ?? 0) + (arShots[1]?.kickPitch ?? 0);
  const arLatePitch = (arShots[6]?.kickPitch ?? 0) + (arShots[7]?.kickPitch ?? 0);
  assert.ok(arLatePitch > arEarlyPitch, 'AR vertical recoil should climb on sustained fire');
  const arLateYawAvg = arShots.slice(4).reduce((sum, s) => sum + s.kickYaw, 0) / 4;
  assert.ok(arLateYawAvg > 0.002, `AR sustained fire should pull right, got ${arLateYawAvg}`);

  const smgState = createGunplayState('smg');
  const smgRng = mulberry32(202);
  const smgShots = Array.from({ length: 6 }, () =>
    computeShotBallistics(
      smgState,
      'smg',
      { ads: false, moving: false, crouched: false, airborne: false, fireMode: 'auto' },
      smgRng,
    ),
  );
  for (let i = 0; i < smgShots.length; i++) {
    const yaw = smgShots[i]?.kickYaw ?? 0;
    if (i % 2 === 0) assert.ok(yaw > 0, `SMG even shot ${i} should kick right`);
    else assert.ok(yaw < 0, `SMG odd shot ${i} should kick left`);
  }

  const shotgunState = createGunplayState('shotgun');
  const sniperState = createGunplayState('sniper');
  const shotgunShot = computeShotBallistics(
    shotgunState,
    'shotgun',
    { ads: false, moving: false, crouched: false, airborne: false, fireMode: 'semi' },
    mulberry32(303),
  );
  const sniperShot = computeShotBallistics(
    sniperState,
    'sniper',
    { ads: false, moving: false, crouched: false, airborne: false, fireMode: 'semi' },
    mulberry32(303),
  );
  const firstArPitch = arShots[0]?.kickPitch ?? 0;
  const firstSmgPitch = smgShots[0]?.kickPitch ?? 0;
  assert.ok(firstSmgPitch < firstArPitch, 'SMG pitch kick should be lighter than AR');
  assert.ok(shotgunShot.kickPitch > firstArPitch * 3, 'shotgun should have strong vertical kick');
  assert.ok(sniperShot.kickPitch > shotgunShot.kickPitch, 'sniper should have sharpest vertical snap');

  const replayState = createGunplayState('ar');
  const replayShot = computeShotBallistics(
    replayState,
    'ar',
    { ads: false, moving: false, crouched: false, airborne: false, fireMode: 'auto' },
    mulberry32(101),
  );
  assert.deepEqual(replayShot, arShots[0]);
});

test('crouch, ADS, movement, and airborne modifiers tighten or widen spread and recoil cleanly', () => {
  for (const weaponId of WEAPON_IDS) {
    const mode = defaultFireMode(weaponId);
    const standing = computeShotBallistics(
      createGunplayState(weaponId),
      weaponId,
      { ads: false, moving: false, crouched: false, airborne: false, fireMode: mode },
      () => 0.5,
    );
    const crouched = computeShotBallistics(
      createGunplayState(weaponId),
      weaponId,
      { ads: false, moving: false, crouched: true, airborne: false, fireMode: mode },
      () => 0.5,
    );
    const ads = computeShotBallistics(
      createGunplayState(weaponId),
      weaponId,
      { ads: true, moving: false, crouched: false, airborne: false, fireMode: mode },
      () => 0.5,
    );
    const moving = computeShotBallistics(
      createGunplayState(weaponId),
      weaponId,
      { ads: false, moving: true, crouched: false, airborne: false, fireMode: mode },
      () => 0.5,
    );
    const airborne = computeShotBallistics(
      createGunplayState(weaponId),
      weaponId,
      { ads: false, moving: false, crouched: false, airborne: true, fireMode: mode },
      () => 0.5,
    );

    assert.ok(crouched.spreadRad < standing.spreadRad, `${weaponId} crouch should tighten spread`);
    assert.ok(ads.spreadRad < standing.spreadRad, `${weaponId} ADS should tighten spread`);
    assert.ok(moving.spreadRad > standing.spreadRad, `${weaponId} movement should widen spread`);
    assert.ok(airborne.spreadRad > standing.spreadRad, `${weaponId} airborne should widen spread`);
    assert.ok(crouched.kickPitch < standing.kickPitch, `${weaponId} crouch should reduce pitch recoil`);
    assert.ok(ads.kickPitch < standing.kickPitch, `${weaponId} ADS should reduce pitch recoil`);
  }
});

test('resetGunplayForWeapon clears bloom and shotIndex while keeping breath stamina intact', () => {
  const state = createGunplayState('ar');
  computeShotBallistics(
    state,
    'ar',
    { ads: false, moving: false, crouched: false, airborne: false, fireMode: 'burst' },
    () => 0.5,
  );
  state.breathStamina = 0.45;
  state.swayPhase = 2.5;

  resetGunplayForWeapon(state, 'sniper');
  assert.equal(state.weaponId, 'sniper');
  assert.equal(state.fireMode, 'semi');
  assert.equal(state.bloom, 0);
  assert.equal(state.shotIndex, 0);
  assert.equal(state.swayPhase, 0);
  assert.equal(state.breathStamina, 0.45);
});

test('sniper hold breath reduces sway, drains into exhaustion, and recovers after threshold', () => {
  const freeState = createGunplayState('sniper');
  const heldState = createGunplayState('sniper');

  const nonAds = stepGunplay(freeState, 'sniper', 0.25, false, true, false);
  assert.equal(nonAds.swayPitch, 0);
  assert.equal(nonAds.swayYaw, 0);
  assert.equal(nonAds.breathActive, false);
  assert.equal(nonAds.breathStamina, 1);

  const freeStep = stepGunplay(freeState, 'sniper', 0.25, true, false, false);
  const heldStep = stepGunplay(heldState, 'sniper', 0.25, true, true, false);
  assert.equal(freeStep.breathActive, false);
  assert.equal(heldStep.breathActive, true);
  assert.ok(heldStep.breathStamina < 1);
  assert.ok(Math.abs(freeStep.swayYaw) > 0 && Math.abs(freeStep.swayPitch) > 0);
  assert.ok(
    Math.abs(heldStep.swayYaw) < Math.abs(freeStep.swayYaw) * 0.2,
    'holding breath should strongly damp yaw sway',
  );
  assert.ok(
    Math.abs(heldStep.swayPitch) < Math.abs(freeStep.swayPitch) * 0.2,
    'holding breath should strongly damp pitch sway',
  );

  let exhaustedStep = heldStep;
  for (let i = 0; i < 60; i++) {
    exhaustedStep = stepGunplay(heldState, 'sniper', 0.1, true, true, false);
    if (exhaustedStep.breathExhausted) break;
  }
  assert.equal(exhaustedStep.breathExhausted, true);
  assert.equal(exhaustedStep.breathActive, false);
  assert.equal(exhaustedStep.breathStamina, 0);

  const lowRecover = stepGunplay(heldState, 'sniper', 0.2, true, false, false);
  assert.ok(lowRecover.breathStamina > 0 && lowRecover.breathStamina < GUNPLAY_TUNE.breathExhaustedThreshold);
  assert.equal(lowRecover.breathExhausted, true);

  const cleared = stepGunplay(heldState, 'sniper', 0.8, true, false, false);
  assert.ok(cleared.breathStamina >= GUNPLAY_TUNE.breathExhaustedThreshold);
  assert.equal(cleared.breathExhausted, false);

  const reHeld = stepGunplay(heldState, 'sniper', 0.1, true, true, false);
  assert.equal(reHeld.breathActive, true);
});

test('evaluateActiveReload validates sweet spot bounds, jam penalty zone, and single-attempt guard', () => {
  assert.equal(ACTIVE_RELOAD.windowStart, 0.48);
  assert.equal(ACTIVE_RELOAD.windowEnd, 0.66);
  assert.equal(ACTIVE_RELOAD.perfectRemainScale, 0.15);
  assert.equal(ACTIVE_RELOAD.jamPenaltySec, 0.45);

  assert.equal(evaluateActiveReload(0.48, false), 'perfect');
  assert.equal(evaluateActiveReload(0.57, false), 'perfect');
  assert.equal(evaluateActiveReload(0.66, false), 'perfect');

  assert.equal(evaluateActiveReload(0.2, false), 'jam');
  assert.equal(evaluateActiveReload(0.479, false), 'jam');
  assert.equal(evaluateActiveReload(0.661, false), 'jam');
  assert.equal(evaluateActiveReload(0.9, false), 'jam');

  assert.equal(evaluateActiveReload(0.55, true), 'ignored');
  assert.equal(evaluateActiveReload(0.2, true), 'ignored');
  assert.equal(evaluateActiveReload(0, false), 'ignored');
  assert.equal(evaluateActiveReload(1, false), 'ignored');
  assert.equal(evaluateActiveReload(-0.1, false), 'ignored');
  assert.equal(evaluateActiveReload(Number.NaN, false), 'ignored');
});

test('stepShellReload loads shotgun shells one by one with deterministic timing and stops at cap or empty reserve', () => {
  assert.equal(SHELL_RELOAD.firstShellSec, 0.52);
  assert.equal(SHELL_RELOAD.perShellSec, 0.36);

  let timer: number = SHELL_RELOAD.firstShellSec;
  let mag = 2;
  let reserve = 10;
  const cap = 5;

  const midFirst = stepShellReload(timer, mag, cap, reserve, 0.3);
  assert.equal(midFirst.shellsLoaded, 0);
  assert.equal(midFirst.done, false);
  assert.ok(Math.abs(midFirst.timer - 0.22) < 1e-9);
  timer = midFirst.timer;

  const firstDone = stepShellReload(timer, mag, cap, reserve, 0.22);
  assert.equal(firstDone.shellsLoaded, 1);
  assert.equal(firstDone.done, false);
  assert.ok(Math.abs(firstDone.timer - SHELL_RELOAD.perShellSec) < 1e-9);
  mag += firstDone.shellsLoaded;
  reserve -= firstDone.shellsLoaded;
  timer = firstDone.timer;

  const secondDone = stepShellReload(timer, mag, cap, reserve, 0.4);
  assert.equal(secondDone.shellsLoaded, 1);
  assert.equal(secondDone.done, false);
  assert.ok(Math.abs(secondDone.timer - (SHELL_RELOAD.perShellSec - 0.04)) < 1e-9);
  mag += secondDone.shellsLoaded;
  reserve -= secondDone.shellsLoaded;
  timer = secondDone.timer;

  const thirdDone = stepShellReload(timer, mag, cap, reserve, 0.36);
  assert.equal(thirdDone.shellsLoaded, 1);
  assert.equal(thirdDone.done, true);
  assert.equal(thirdDone.timer, 0);
  assert.equal(mag + thirdDone.shellsLoaded, cap);

  const reserveLimited = stepShellReload(SHELL_RELOAD.firstShellSec, 0, 5, 2, 2.0);
  assert.deepEqual(reserveLimited, { timer: 0, shellsLoaded: 2, done: true });

  const alreadyFull = stepShellReload(SHELL_RELOAD.firstShellSec, 5, 5, 10, 0.5);
  assert.deepEqual(alreadyFull, { timer: 0, shellsLoaded: 0, done: true });

  const noReserve = stepShellReload(SHELL_RELOAD.firstShellSec, 1, 5, 0, 0.5);
  assert.deepEqual(noReserve, { timer: 0, shellsLoaded: 0, done: true });
});
