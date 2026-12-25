import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  archetypeBurstTiming,
  archetypeForBot,
  archetypeLoadoutFor,
  beginBotRetreat,
  BOT_ARCHETYPE_ORDER,
  BOT_ARCHETYPES,
  BOT_TACTICS,
  clearBotRetreat,
  computeBotThrowAim,
  createBotTacticalState,
  decideBotThrowable,
  noteBotDamaged,
  pickStrollGoal,
  pickTacticalRetreatSpot,
  recordBotThrow,
  shouldBotRetreatToHeal,
  standsOnRoad,
  wayOffRoad,
  tickBotTacticalState,
  tuneWeaponRangeForArchetype,
  type BotThrowableDecisionInput,
} from './bot-tactics.ts';
import { M } from './dmath.ts';
import { isClearBotSpot, provokeBot } from './bots.ts';
import { collectCityLocalAnchors } from './city-locals.ts';
import { createCoastlineSim } from './game.ts';
import { placePlayerOnFoot } from './player.ts';
import { createRng, type Rng } from './rng.ts';
import {
  computeThrowVelocity,
  createThrowableState,
  sampleThrowArc,
  spawnThrowable,
  stepThrowables,
  THROWABLE_DEFS,
  type ThrowableWorldQuery,
} from './throwables.ts';
import { overPanel, vehicleSurfaces } from './vehicle-surfaces.ts';
import { createWorld } from './world.ts';

function fixedRng(value: number): Rng {
  return {
    next: () => value,
    range: (low, high) => low + (high - low) * value,
    int: (low, highExclusive) => low + Math.floor(value * (highExclusive - low)),
    pick: <T>(items: readonly T[]) => items[Math.floor(value * items.length)],
    fork: () => fixedRng(value),
  };
}

function flatWorld(groundY = 0): ThrowableWorldQuery {
  return {
    groundAt: () => groundY,
    pushCircleOut: () => null,
    shotRayDist: (_origin, _dir, maxDist) => maxDist,
  };
}

function baseThrowableInput(overrides: Partial<BotThrowableDecisionInput> = {}): BotThrowableDecisionInput {
  return {
    archetype: 'enforcer',
    botX: 0,
    botY: 0,
    botZ: 0,
    botHp: 100,
    botMaxHp: 100,
    stock: { frag: 2, smoke: 2, emp: 2 },
    throwCooldown: 0,
    globalCooldown: 0,
    targetX: 0,
    targetY: 0,
    targetZ: 20,
    targetVx: 0,
    targetVz: 0,
    targetInVehicle: false,
    targetMovingSpeed: 0,
    hasLineOfSight: true,
    targetHasBuildCover: false,
    rng: fixedRng(0.05),
    ...overrides,
  };
}

test('BOT_TACTICS exposes expected tuning constants and deterministic archetype assignment spans all four roles', () => {
  assert.equal(BOT_TACTICS.throwCooldownSeconds, 13);
  assert.equal(BOT_TACTICS.globalThrowCooldownSeconds, 5.5);
  assert.equal(BOT_TACTICS.smokeHpThreshold, 54);
  assert.equal(BOT_TACTICS.smokeMinEnemyDist, 10);
  assert.equal(BOT_TACTICS.smokeMaxEnemyDist, 55);
  assert.equal(BOT_TACTICS.empMinDist, 9);
  assert.equal(BOT_TACTICS.empMaxDist, 28);
  assert.equal(BOT_TACTICS.fragMinDist, 12);
  assert.equal(BOT_TACTICS.fragMaxDist, 32);
  assert.equal(BOT_TACTICS.fragSelfSafeDist, 9.5);
  assert.equal(BOT_TACTICS.fragChance, 0.42);
  assert.equal(BOT_TACTICS.empChance, 0.65);
  assert.equal(BOT_TACTICS.smokeChance, 0.72);
  assert.equal(BOT_TACTICS.throwUpwardBias, 0.14);
  assert.equal(BOT_TACTICS.throwLeadScale, 0.45);
  assert.equal(BOT_TACTICS.healHpThreshold, 48);
  assert.equal(BOT_TACTICS.healSafeDist, 26);
  assert.equal(BOT_TACTICS.retreatDurationSeconds, 2.2);
  assert.equal(BOT_TACTICS.coverSearchRadius, 14);
  assert.equal(BOT_TACTICS.coverMinOffset, 3.5);

  const seen = new Set<string>();
  for (let id = 100; id < 108; id++) {
    const first = archetypeForBot(id);
    const second = archetypeForBot(id);
    assert.equal(first, second);
    seen.add(first);
  }
  assert.equal(seen.size, BOT_ARCHETYPE_ORDER.length);
  assert.equal(archetypeForBot(100), 'rusher');
  assert.equal(archetypeForBot(101), 'marksman');
  assert.equal(archetypeForBot(102), 'tactician');
  assert.equal(archetypeForBot(103), 'enforcer');
  assert.equal(archetypeForBot(-1), 'enforcer');
  assert.equal(archetypeForBot(Number.NaN), 'rusher');

  const state = createBotTacticalState(102);
  assert.equal(state.archetype, 'tactician');
  assert.equal(state.throwCooldown, 0);
  assert.equal(state.retreatTimer, 0);
  assert.equal(state.coverGoalX, null);
  assert.equal(state.coverGoalZ, null);
  assert.ok(state.lastDamagedAge >= BOT_TACTICS.recentDamageWindowSeconds);

  assert.deepEqual(archetypeLoadoutFor('rusher'), {
    primary: 'shotgun',
    secondary: 'smg',
    throwables: { frag: 1, smoke: 1, emp: 0 },
  });
  assert.deepEqual(archetypeLoadoutFor('marksman'), {
    primary: 'sniper',
    secondary: 'ar',
    throwables: { frag: 0, smoke: 1, emp: 0 },
  });
  assert.deepEqual(archetypeLoadoutFor('tactician'), {
    primary: 'ar',
    secondary: 'smg',
    throwables: { frag: 2, smoke: 2, emp: 2 },
  });
  assert.deepEqual(archetypeLoadoutFor('enforcer'), {
    primary: 'ar',
    secondary: 'shotgun',
    throwables: { frag: 1, smoke: 1, emp: 1 },
  });
});

test('tuneWeaponRangeForArchetype and archetypeBurstTiming reflect each archetype identity', () => {
  const rusherAr = tuneWeaponRangeForArchetype('rusher', 14, 34);
  const marksmanAr = tuneWeaponRangeForArchetype('marksman', 14, 34);
  const tacticianAr = tuneWeaponRangeForArchetype('tactician', 14, 34);
  const enforcerAr = tuneWeaponRangeForArchetype('enforcer', 14, 34);

  assert.ok(Math.abs(rusherAr.min - 14 * 0.72) < 1e-9);
  assert.ok(Math.abs(rusherAr.max - 34 * 0.72) < 1e-9);
  assert.ok(Math.abs(marksmanAr.min - 14 * 1.28) < 1e-9);
  assert.ok(Math.abs(marksmanAr.max - 34 * 1.28) < 1e-9);
  assert.ok(rusherAr.max < enforcerAr.max);
  assert.ok(enforcerAr.max < tacticianAr.max);
  assert.ok(tacticianAr.max < marksmanAr.max);

  const degenerate = tuneWeaponRangeForArchetype('rusher', 0, 0);
  assert.ok(degenerate.min >= BOT_TACTICS.minWeaponRange);
  assert.ok(degenerate.max >= degenerate.min + BOT_TACTICS.minWeaponRangeSpan);

  const rusherTiming = archetypeBurstTiming('rusher', 0.6, 1.0, 1.4);
  const marksmanTiming = archetypeBurstTiming('marksman', 0.6, 1.0, 1.4);
  const enforcerTiming = archetypeBurstTiming('enforcer', 0.6, 1.0, 1.4);

  assert.ok(rusherTiming.strafeFlipSeconds < marksmanTiming.strafeFlipSeconds);
  assert.equal(marksmanTiming.preferCrouch, true);
  assert.equal(BOT_ARCHETYPES.marksman.preferCrouch, true);
  assert.equal(rusherTiming.preferCrouch, false);
  assert.ok(Math.abs(enforcerTiming.burstMax - 1.15) < 1e-9);
});

test('decideBotThrowable enforces per-bot and global cooldown gating as well as alive check', () => {
  const ready = decideBotThrowable(baseThrowableInput({ targetInVehicle: true }));
  assert.ok(ready !== null);
  assert.equal(ready.kind, 'emp');

  assert.equal(decideBotThrowable(baseThrowableInput({ targetInVehicle: true, throwCooldown: 0.1 })), null);
  assert.equal(decideBotThrowable(baseThrowableInput({ targetInVehicle: true, globalCooldown: 0.25 })), null);
  assert.equal(decideBotThrowable(baseThrowableInput({ targetInVehicle: true, botHp: 0 })), null);
});

test('decideBotThrowable prioritizes EMP against vehicles in range, leads moving targets, and rejects out-of-range', () => {
  const stationary = decideBotThrowable(baseThrowableInput({
    targetInVehicle: true,
    botHp: 40,
    targetX: 0,
    targetZ: 18,
    targetVx: 0,
    targetVz: 0,
    targetMovingSpeed: 0,
  }));
  assert.ok(stationary !== null);
  assert.equal(stationary.kind, 'emp');
  assert.equal(stationary.cookSeconds, 0);
  assert.ok(Math.abs(stationary.aimYaw) < 1e-6);

  const movingRight = decideBotThrowable(baseThrowableInput({
    targetInVehicle: true,
    targetX: 0,
    targetZ: 18,
    targetVx: 14,
    targetVz: 0,
    targetMovingSpeed: 14,
  }));
  assert.ok(movingRight !== null);
  assert.equal(movingRight.kind, 'emp');
  assert.ok(movingRight.aimYaw > 0.15);

  const tooClose = decideBotThrowable(baseThrowableInput({
    targetInVehicle: true,
    targetZ: BOT_TACTICS.empMinDist - 0.5,
    targetMovingSpeed: 10,
  }));
  assert.equal(tooClose, null);

  const tooFar = decideBotThrowable(baseThrowableInput({
    targetInVehicle: true,
    targetZ: BOT_TACTICS.empMaxDist + 0.5,
    targetMovingSpeed: 10,
  }));
  assert.equal(tooFar, null);

  const noEmpStock = decideBotThrowable(baseThrowableInput({
    targetInVehicle: true,
    stock: { frag: 0, smoke: 0, emp: 0 },
    targetZ: 18,
    targetMovingSpeed: 10,
  }));
  assert.equal(noEmpStock, null);

  const failedRoll = decideBotThrowable(baseThrowableInput({
    targetInVehicle: true,
    targetZ: 18,
    targetMovingSpeed: 10,
    rng: fixedRng(0.99),
  }));
  assert.equal(failedRoll, null);
});

test('decideBotThrowable deploys defensive smoke at low HP under LOS and aims between bot and threat', () => {
  const smokeDecision = decideBotThrowable(baseThrowableInput({
    botHp: BOT_TACTICS.smokeHpThreshold,
    botMaxHp: 100,
    hasLineOfSight: true,
    targetX: 0,
    targetZ: 30,
    targetMovingSpeed: 6,
  }));
  assert.ok(smokeDecision !== null);
  assert.equal(smokeDecision.kind, 'smoke');
  assert.equal(smokeDecision.cookSeconds, 0);
  assert.ok(Math.abs(smokeDecision.aimYaw) < 1e-6);

  const arc = sampleThrowArc(
    { x: 0, y: BOT_TACTICS.throwOriginHeight, z: 0 },
    smokeDecision.aimYaw,
    smokeDecision.aimPitch,
    'smoke',
    flatWorld(0),
  );
  assert.equal(arc.hitSurface, true);
  assert.ok(arc.landing.z > 2 && arc.landing.z < 12);

  assert.equal(
    decideBotThrowable(baseThrowableInput({
      botHp: BOT_TACTICS.smokeHpThreshold + 1,
      hasLineOfSight: true,
      targetZ: 30,
      targetMovingSpeed: 6,
    })),
    null,
  );

  assert.equal(
    decideBotThrowable(baseThrowableInput({
      botHp: 35,
      hasLineOfSight: false,
      targetZ: 30,
      targetMovingSpeed: 6,
    })),
    null,
  );

  assert.equal(
    decideBotThrowable(baseThrowableInput({
      botHp: 35,
      hasLineOfSight: true,
      targetZ: BOT_TACTICS.smokeMinEnemyDist - 1,
      targetMovingSpeed: 6,
    })),
    null,
  );

  assert.equal(
    decideBotThrowable(baseThrowableInput({
      botHp: 35,
      hasLineOfSight: true,
      targetZ: BOT_TACTICS.smokeMaxEnemyDist + 1,
      targetMovingSpeed: 6,
    })),
    null,
  );

  const scaledBossSmoke = decideBotThrowable(baseThrowableInput({
    botHp: 100,
    botMaxHp: 200,
    hasLineOfSight: true,
    targetZ: 35,
    targetMovingSpeed: 6,
  }));
  assert.ok(scaledBossSmoke !== null);
  assert.equal(scaledBossSmoke.kind, 'smoke');
});

test('decideBotThrowable throws frags at slow or covered targets with safe self-clearance and fair cook time', () => {
  const slowTarget = decideBotThrowable(baseThrowableInput({
    targetZ: 20,
    targetMovingSpeed: 2.0,
    targetHasBuildCover: false,
  }));
  assert.ok(slowTarget !== null);
  assert.equal(slowTarget.kind, 'frag');
  assert.equal(slowTarget.cookSeconds, BOT_TACTICS.fragCookSeconds);

  const fastOpenTarget = decideBotThrowable(baseThrowableInput({
    targetZ: 20,
    targetMovingSpeed: 5.5,
    targetHasBuildCover: false,
  }));
  assert.equal(fastOpenTarget, null);

  const coveredTargetNoLos = decideBotThrowable(baseThrowableInput({
    targetZ: 20,
    targetMovingSpeed: 5.5,
    hasLineOfSight: false,
    targetHasBuildCover: true,
  }));
  assert.ok(coveredTargetNoLos !== null);
  assert.equal(coveredTargetNoLos.kind, 'frag');
  assert.equal(coveredTargetNoLos.cookSeconds, BOT_TACTICS.fragCookSeconds);
  assert.ok(coveredTargetNoLos.aimPitch > slowTarget.aimPitch);

  const tooClose = decideBotThrowable(baseThrowableInput({
    targetZ: BOT_TACTICS.fragMinDist - 0.5,
    targetMovingSpeed: 0,
    targetHasBuildCover: true,
  }));
  assert.equal(tooClose, null);

  const tooFar = decideBotThrowable(baseThrowableInput({
    targetZ: BOT_TACTICS.fragMaxDist + 0.5,
    targetMovingSpeed: 0,
    targetHasBuildCover: true,
  }));
  assert.equal(tooFar, null);

  const rushingIntoSelfBlast = decideBotThrowable(baseThrowableInput({
    targetZ: 12.2,
    targetVz: -14,
    targetMovingSpeed: 14,
    targetHasBuildCover: true,
  }));
  assert.equal(rushingIntoSelfBlast, null);

  let tacticianThrows = 0;
  let enforcerThrows = 0;
  const rngA = createRng(777);
  const rngB = createRng(777);
  for (let i = 0; i < 300; i++) {
    if (decideBotThrowable(baseThrowableInput({ archetype: 'tactician', targetZ: 20, targetMovingSpeed: 0, rng: rngA })) !== null) {
      tacticianThrows++;
    }
    if (decideBotThrowable(baseThrowableInput({ archetype: 'enforcer', targetZ: 20, targetMovingSpeed: 0, rng: rngB })) !== null) {
      enforcerThrows++;
    }
  }
  assert.ok(tacticianThrows > enforcerThrows);
});

test('computeBotThrowAim yields accurate parabolic trajectories across kinds and clamps extreme pitches', () => {
  const east = computeBotThrowAim(0, 1.45, 0, 18, 0, 0, 'frag');
  assert.ok(Math.abs(east.yaw - M.PI * 0.5) < 1e-6);

  const south = computeBotThrowAim(0, 1.45, 0, 0, 0, -18, 'frag');
  assert.ok(Math.abs(Math.abs(south.yaw) - M.PI) < 1e-6);

  const nearAim = computeBotThrowAim(0, 1.45, 0, 0, 0, 12, 'frag');
  const midAim = computeBotThrowAim(0, 1.45, 0, 0, 0, 20, 'frag');
  const farAim = computeBotThrowAim(0, 1.45, 0, 0, 0, 28, 'frag');
  assert.ok(nearAim.pitch < midAim.pitch);
  assert.ok(midAim.pitch < farAim.pitch);

  const uphillAim = computeBotThrowAim(0, 1.45, 0, 0, 4.5, 18, 'frag');
  const levelAim = computeBotThrowAim(0, 1.45, 0, 0, 0, 18, 'frag');
  assert.ok(uphillAim.pitch > levelAim.pitch);

  const world = flatWorld(0);
  for (const kind of ['frag', 'smoke', 'emp'] as const) {
    for (const targetDist of [12, 20, 26]) {
      const aim = computeBotThrowAim(0, 1.45, 0, 0, 0, targetDist, kind);
      assert.ok(aim.pitch >= BOT_TACTICS.throwPitchMin && aim.pitch <= BOT_TACTICS.throwPitchMax);
      const state = createThrowableState();
      const vel = computeThrowVelocity(aim.yaw, aim.pitch, kind);
      const proj = spawnThrowable(state, 1, 'Tester', kind, { x: 0, y: 1.45, z: 0 }, vel, 0);
      let firstImpactZ = 0;
      for (let step = 0; step < 300; step++) {
        const events = stepThrowables(state, world, 1 / 120);
        const bounced = events.some((e) => e.kind === 'throwable-bounce' && e.surface === 'ground');
        if (bounced || proj.bounces > 0 || proj.y <= 0.16) {
          firstImpactZ = proj.z;
          break;
        }
      }
      assert.ok(
        Math.abs(firstImpactZ - targetDist) < 1.2,
        `${kind} at ${targetDist}m landed at ${firstImpactZ.toFixed(2)}m (speed ${THROWABLE_DEFS[kind].throwSpeed})`,
      );
    }
  }

  const steepDown = computeBotThrowAim(0, 10, 0, 0, 0, 2, 'frag');
  assert.equal(steepDown.pitch, BOT_TACTICS.throwPitchMin);

  const unreachableFar = computeBotThrowAim(0, 1.45, 0, 0, 0, 95, 'frag');
  assert.equal(unreachableFar.pitch, BOT_TACTICS.throwPitchMax);

  const steepUp = computeBotThrowAim(0, 1.45, 0, 0, 25, 4, 'emp');
  assert.equal(steepUp.pitch, BOT_TACTICS.throwPitchMax);

  const zeroHorizUp = computeBotThrowAim(5, 1, 5, 5, 4, 5, 'smoke');
  assert.equal(zeroHorizUp.yaw, 0);
  assert.equal(zeroHorizUp.pitch, BOT_TACTICS.throwPitchMax);

  const zeroHorizDown = computeBotThrowAim(5, 4, 5, 5, 1, 5, 'smoke');
  assert.equal(zeroHorizDown.yaw, 0);
  assert.equal(zeroHorizDown.pitch, BOT_TACTICS.throwPitchMin);
});

test('pickTacticalRetreatSpot picks opposite side of nearby vehicle cover or falls back to lateral-away flank', () => {
  const coverBehindCar = pickTacticalRetreatSpot(
    0,
    0,
    0,
    20,
    [{ x: 0, z: 8 }],
    () => true,
  );
  assert.ok(coverBehindCar !== null);
  assert.ok(Math.abs(coverBehindCar.x) < 1e-6);
  assert.ok(Math.abs(coverBehindCar.z - (8 - BOT_TACTICS.coverMinOffset)) < 1e-6);

  const diagonalVehicle = { x: 6, z: 6 };
  const diagSpot = pickTacticalRetreatSpot(0, 0, 0, 20, [diagonalVehicle], () => true);
  assert.ok(diagSpot !== null);
  const toThreatX = 0 - diagonalVehicle.x;
  const toThreatZ = 20 - diagonalVehicle.z;
  const toSpotX = diagSpot.x - diagonalVehicle.x;
  const toSpotZ = diagSpot.z - diagonalVehicle.z;
  assert.ok(toThreatX * toSpotX + toThreatZ * toSpotZ < 0);
  assert.ok(Math.abs(M.hypot(toSpotX, toSpotZ) - BOT_TACTICS.coverMinOffset) < 1e-6);

  const nearestCarPick = pickTacticalRetreatSpot(
    0,
    0,
    0,
    24,
    [{ x: 11, z: 0 }, { x: 4, z: 0 }],
    () => true,
  );
  assert.ok(nearestCarPick !== null);
  assert.ok(nearestCarPick.x < 7);

  const blockedPrimaryOffset = pickTacticalRetreatSpot(
    0,
    0,
    0,
    20,
    [{ x: 0, z: 8 }],
    (_x, z) => z < 4,
  );
  assert.ok(blockedPrimaryOffset !== null);
  assert.ok(Math.abs(blockedPrimaryOffset.z - (8 - BOT_TACTICS.coverMinOffset - BOT_TACTICS.coverExtraOffset)) < 1e-6);

  const outOfRangeVehicleFallback = pickTacticalRetreatSpot(
    0,
    0,
    0,
    20,
    [{ x: 25, z: 0 }],
    () => true,
  );
  assert.ok(outOfRangeVehicleFallback !== null);
  assert.ok(Math.abs(M.hypot(outOfRangeVehicleFallback.x, outOfRangeVehicleFallback.z) - BOT_TACTICS.retreatFallbackDist) < 1e-6);
  assert.ok(outOfRangeVehicleFallback.z < 0);
  assert.ok(Math.abs(outOfRangeVehicleFallback.x) > 1);

  const secondFlankSide = pickTacticalRetreatSpot(
    0,
    0,
    0,
    20,
    [],
    (x) => x < 0,
  );
  assert.ok(secondFlankSide !== null);
  assert.ok(secondFlankSide.x < 0);
  assert.ok(secondFlankSide.z < 0);
  assert.ok(Math.abs(M.hypot(secondFlankSide.x, secondFlankSide.z) - BOT_TACTICS.retreatFallbackDist) < 1e-6);

  const totallyBlocked = pickTacticalRetreatSpot(0, 0, 0, 20, [{ x: 0, z: 6 }], () => false);
  assert.equal(totallyBlocked, null);
});

test('tactical state helpers manage cooldowns, damage memory, and cover-retreat heal gating', () => {
  const state = createBotTacticalState(103);
  assert.equal(shouldBotRetreatToHeal(70, 100, 15, true, state), false);
  assert.equal(shouldBotRetreatToHeal(45, 100, 15, true, state), true);
  assert.equal(shouldBotRetreatToHeal(45, 100, 30, true, state), false);
  assert.equal(shouldBotRetreatToHeal(45, 100, 15, false, state), false);

  noteBotDamaged(state);
  assert.equal(state.lastDamagedAge, 0);
  assert.equal(shouldBotRetreatToHeal(45, 100, 15, false, state), true);

  recordBotThrow(state);
  assert.equal(state.throwCooldown, BOT_TACTICS.throwCooldownSeconds);

  beginBotRetreat(state, { x: 4, z: -6 });
  assert.equal(state.retreatTimer, BOT_TACTICS.retreatDurationSeconds);
  assert.equal(state.coverGoalX, 4);
  assert.equal(state.coverGoalZ, -6);

  tickBotTacticalState(state, 1.0);
  assert.ok(Math.abs(state.throwCooldown - (BOT_TACTICS.throwCooldownSeconds - 1)) < 1e-6);
  assert.ok(Math.abs(state.retreatTimer - (BOT_TACTICS.retreatDurationSeconds - 1)) < 1e-6);
  assert.equal(state.coverGoalX, 4);

  tickBotTacticalState(state, 5.0);
  assert.equal(state.retreatTimer, 0);
  assert.equal(state.coverGoalX, null);
  assert.equal(state.coverGoalZ, null);
  assert.equal(shouldBotRetreatToHeal(45, 100, 15, false, state), false);

  beginBotRetreat(state, { x: 1, z: 2 });
  clearBotRetreat(state);
  assert.equal(state.retreatTimer, 0);
  assert.equal(state.coverGoalX, null);
  assert.equal(state.coverGoalZ, null);
});

test('sim integration lets Tactician bots deploy live EMP throwables against nearby driven vehicles', () => {
  const sim = createCoastlineSim({ seed: 77, startInCar: true });
  const veh = sim.vehicles[0];
  assert.ok(veh);
  const tactician = sim.bots.find((b) => b.tactics.archetype === 'tactician');
  assert.ok(tactician, 'spawned Malibu bots should include a Tactician');
  const tx = veh.car.x;
  const tz = veh.car.z + 18;
  placePlayerOnFoot(tactician.player, tx, sim.world.groundAt(tx, tz), tz, Math.PI, false);
  tactician.inv.throwables = { frag: 0, smoke: 0, emp: 2 };
  tactician.tactics.throwCooldown = 0;

  let peacefulEmpThrow = false;
  for (let i = 0; i < 20; i++) {
    tactician.thinkTimer = 0;
    const evts = sim.step(new Map([[1, { b: 0, yaw: veh.car.yaw, pitch: 0 }]]));
    if (evts.some((e) => e.kind === 'throwable-thrown' && e.actorId === tactician.id)) peacefulEmpThrow = true;
  }
  assert.equal(peacefulEmpThrow, false, 'unprovoked freeroam Tactician must not throw EMP at a peaceful driver');

  provokeBot(tactician, veh.car.x, veh.car.z);
  let sawEmpThrow = false;
  for (let i = 0; i < 60 && !sawEmpThrow; i++) {
    tactician.thinkTimer = 0;
    const evts = sim.step(new Map([[1, { b: 0, yaw: veh.car.yaw, pitch: 0 }]]));
    if (evts.some((e) => e.kind === 'throwable-thrown' && e.actorId === tactician.id && e.throwable === 'emp')) {
      sawEmpThrow = true;
    }
  }
  assert.equal(sawEmpThrow, true, 'Tactician should throw an EMP grenade at an in-range driven coupe');
  assert.equal(tactician.inv.throwables.emp, 1, 'bot EMP throw consumes one EMP from inventory');
  assert.ok(tactician.tactics.throwCooldown > 0, 'bot throw cooldown activates after throwing');
  assert.ok(sim.throwables.projectiles.some((p) => p.ownerId === tactician.id && p.kind === 'emp'));
});

test('pickStrollGoal only picks places off the road with nothing solid on the straight way there', () => {
  const world = createWorld(), places = collectCityLocalAnchors(world, (x, z) => isClearBotSpot(world, x, z)), rng = createRng(3);
  let found = 0;
  for (const from of places) {
    const goal = pickStrollGoal(world, from, places, rng);
    if (!goal) continue;
    found++;
    const away = Math.hypot(goal.x - from.x, goal.z - from.z);
    assert.equal(standsOnRoad(world, goal.x, goal.z), false, `${goal.x}, ${goal.z} is on a road`);
    for (let along = 0; along <= away; along += 0.25) {
      const x: number = from.x + (goal.x - from.x) * along / away, z: number = from.z + (goal.z - from.z) * along / away;
      assert.equal(world.pushCircleOut(x, z, 0.35, 0.3, 1.8), null, `${x}, ${z} is in the way`);
    }
  }
  assert.ok(found > places.length * 0.9, `${found} of ${places.length} found a place`);
});

test('pickStrollGoal goes as far as the way is open, and stays put when it is shut in', () => {
  const world = createWorld(), all = collectCityLocalAnchors(world, (x, z) => isClearBotSpot(world, x, z)), from = all[0], open = 30;
  assert.ok(from);
  const places = all.filter((place) => Math.hypot(place.x - from.x, place.z - from.z) > open + BOT_TACTICS.strollJitterMetres * 2);
  const shutBeyond = (metres: number) => ({
    ...world, blockedAt: () => null,
    pushCircleOut: (x: number, z: number) => Math.hypot(x - from.x, z - from.z) > metres ? { x: 1, z: 0, nx: 1, nz: 0, depth: 1 } : null,
  });
  for (const seed of [1, 5, 9, 14]) {
    const goal = pickStrollGoal(shutBeyond(open), from, places, createRng(seed));
    assert.ok(goal);
    const away = Math.hypot(goal.x - from.x, goal.z - from.z);
    assert.ok(away <= open && away >= BOT_TACTICS.strollShortMetres, String(away));
    assert.equal(standsOnRoad(world, goal.x, goal.z), false);
  }
  assert.equal(pickStrollGoal(shutBeyond(1), from, places, createRng(5)), null);
});

test('wayOffRoad finds a kerb within reach from every street, at junctions too', () => {
  const world = createWorld(), rng = createRng(5), stranded: string[] = [];
  let asked = 0;
  for (const { kind, samples } of world.malibu.roads) for (let i = 3; kind !== 'pier' && i < samples.length; i += 25) {
    const from = samples[i];
    assert.ok(from);
    asked++;
    const kerb = wayOffRoad(world, from, rng);
    if (kerb) assert.equal(standsOnRoad(world, kerb.x, kerb.z), false);
    else stranded.push(`${from.x.toFixed(0)}, ${from.z.toFixed(0)}`);
  }
  assert.ok(asked > 1000, String(asked));
  assert.deepEqual(stranded, []);
});

test('pickStrollGoal and wayOffRoad go round built walls and stopped cars', () => {
  const world = createWorld(), places = collectCityLocalAnchors(world, (x, z) => isClearBotSpot(world, x, z));
  const street = world.malibu.roads.find(({ kind }) => kind === 'street'), middle = street?.samples[Math.floor(street.samples.length / 2)];
  assert.ok(middle);
  let picked = 0;
  for (const from of [...places.slice(0, 12), middle]) {
    const wall = { minX: from.x + 0.35, maxX: from.x + 0.65, minY: -1, maxY: 4, minZ: from.z - 400, maxZ: from.z + 400 };
    const car = vehicleSurfaces([{ id: 9, kind: 'coupe', x: from.x + 2, y: world.groundAt(from.x, from.z), z: from.z, yaw: 0.3 }]);
    const cases = [
      { solids: [wall], hits: (x: number) => x > wall.minX - 0.349 },
      { solids: car, hits: (x: number, z: number) => car.some((panel) => overPanel(panel, x, z, 0.25)) },
    ];
    for (const { solids, hits } of cases) for (const seed of [2, 7]) for (const goal of [pickStrollGoal(world, from, places, createRng(seed), solids), wayOffRoad(world, from, createRng(seed), solids)]) {
      if (!goal) continue;
      picked++;
      const away = Math.hypot(goal.x - from.x, goal.z - from.z);
      for (let along = 0.25; along <= away; along += 0.25) {
        const x: number = from.x + (goal.x - from.x) * along / away, z: number = from.z + (goal.z - from.z) * along / away;
        assert.equal(hits(x, z), false, `${x}, ${z} is in the way of ${from.x}, ${from.z}`);
      }
    }
  }
  assert.ok(picked > 50, String(picked));
});

test('wayOffRoad goes on along the road when no kerb can be reached, and gives up only when shut in', () => {
  const world = createWorld(), street = world.malibu.roads.find(({ kind }) => kind === 'street'), from = street?.samples[Math.floor(street.samples.length / 2)];
  assert.ok(from);
  const shut = { x: 1, z: 0, nx: 1, nz: 0, depth: 1 };
  const onward = wayOffRoad({ ...world, pushCircleOut: (x: number, z: number) => standsOnRoad(world, x, z) ? null : shut }, from, createRng(4));
  assert.ok(onward);
  assert.equal(standsOnRoad(world, onward.x, onward.z), true);
  assert.ok(Math.hypot(onward.x - from.x, onward.z - from.z) >= BOT_TACTICS.strollShortMetres);
  assert.equal(wayOffRoad({ ...world, pushCircleOut: (x: number, z: number) => Math.hypot(x - from.x, z - from.z) > 1 ? shut : null }, from, createRng(4)), null);
});

test('pickStrollGoal sets off past a pole someone touches, not into it', () => {
  const world = createWorld(), places = collectCityLocalAnchors(world, (x, z) => isClearBotSpot(world, x, z));
  let picked = 0;
  for (const [turn, from] of places.slice(0, 40).entries()) {
    const pole = { x: from.x + Math.sin(turn) * 0.36, z: from.z + Math.cos(turn) * 0.36 };
    const goal = pickStrollGoal({
      ...world,
      pushCircleOut: (x: number, z: number, radius: number, bottom: number, height: number) => {
        const hit = world.pushCircleOut(x, z, radius, bottom, height), depth = radius - Math.hypot(x - pole.x, z - pole.z);
        return depth > (hit?.depth ?? 0) ? { x: 1, z: 0, nx: 1, nz: 0, depth } : hit;
      },
    }, from, places, createRng(turn));
    if (!goal) continue;
    picked++;
    const away = Math.hypot(goal.x - from.x, goal.z - from.z);
    for (let along = 0.02; along < 1; along += 0.02) {
      const gap = Math.hypot(from.x + (goal.x - from.x) * along / away - pole.x, from.z + (goal.z - from.z) * along / away - pole.z);
      assert.ok(gap > 0.34, `${gap} m from the pole at ${pole.x}, ${pole.z}`);
    }
  }
  assert.ok(picked > 25, String(picked));
});
