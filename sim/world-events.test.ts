import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRng } from './rng.ts';
import { MALIBU } from './world/malibu.ts';
import { buildWorld } from './world/world.ts';
import {
  WORLD_EVENTS,
  createWorldEventState,
  damageWorldEventConvoy,
  resetWorldEvents,
  stepWorldEvents,
  worldEventMarker,
  type WorldEventActor,
  type WorldEventKind,
  type WorldEventSimEvent,
  type WorldEventState,
} from './world-events.ts';

const IDLE_ACTOR: WorldEventActor = { x: -9999, y: 0, z: -9999, alive: true, driving: false };
const MALIBU_WORLD = buildWorld(MALIBU);

function advanceToActiveKind(
  state: WorldEventState,
  targetKind: WorldEventKind,
  seed: number,
): { readonly rng: ReturnType<typeof createRng>; readonly announced: WorldEventSimEvent; readonly started: WorldEventSimEvent } {
  const rng = createRng(seed);
  resetWorldEvents(state, rng);
  for (let attempt = 0; attempt < 18; attempt++) {
    const announceEvts = stepWorldEvents(
      state,
      IDLE_ACTOR,
      [],
      attempt === 0 ? WORLD_EVENTS.initialDelaySeconds : WORLD_EVENTS.cooldownSeconds,
      rng,
    );
    const announced = announceEvts.find((e) => e.kind === 'world-event-announced');
    assert.ok(announced && announced.kind === 'world-event-announced');
    const startEvts = stepWorldEvents(state, IDLE_ACTOR, [], WORLD_EVENTS.announceSeconds, rng);
    const started = startEvts.find((e) => e.kind === 'world-event-started');
    assert.ok(started && started.kind === 'world-event-started');
    if (started.eventKind === targetKind) {
      return { rng, announced, started };
    }
    const expireEvts = stepWorldEvents(state, IDLE_ACTOR, [], 140, rng);
    assert.ok(expireEvts.some((e) => e.kind === 'world-event-expired'));
  }
  throw new Error(`failed to reach event kind ${targetKind}`);
}

test('createWorldEventState resolves real Malibu Pier, PCH loop, and plaza heist sites with safe mock fallback', () => {
  const realState = createWorldEventState(MALIBU_WORLD, createRng(101));

  assert.equal(realState.phase, 'cooldown');
  assert.equal(realState.phaseTimer, WORLD_EVENTS.initialDelaySeconds);
  assert.equal(worldEventMarker(realState), null);
  assert.ok(Math.abs(realState.pierSite.x - 700) < 2);
  assert.ok(realState.pierSite.z > 680 && realState.pierSite.z <= 790);
  assert.ok(realState.convoyRoute.samples.length > 500);
  assert.ok(realState.convoyRoute.length > 4000);
  assert.ok(realState.convoyRoute.pchStartIndices.length > 100);
  assert.ok(realState.heistSites.length >= 4);
  const cove = realState.heistSites.find(({ subtitle }) => subtitle === 'Paradise Cove Crossing');
  assert.ok(cove && cove.x === 880 && cove.z === -268);

  const mockState = createWorldEventState({}, createRng(101));
  assert.equal(mockState.pierSite.x, WORLD_EVENTS.pier.fallbackX);
  assert.equal(mockState.pierSite.z, WORLD_EVENTS.pier.fallbackZ);
  assert.ok(mockState.convoyRoute.samples.length >= 100);
  assert.ok(mockState.convoyRoute.length > 1000);
  assert.ok(mockState.heistSites.length >= 4);
});

test('world events follow full cooldown -> announce -> active -> expired -> cooldown lifecycle without immediate repeats', () => {
  const state = createWorldEventState({}, createRng(7));
  const rng = createRng(7);
  resetWorldEvents(state, rng);

  assert.equal(state.phase, 'cooldown');
  assert.deepEqual(stepWorldEvents(state, IDLE_ACTOR, [], 10, rng), []);
  assert.equal(state.phase, 'cooldown');
  assert.equal(worldEventMarker(state), null);

  const announce1 = stepWorldEvents(state, IDLE_ACTOR, [], WORLD_EVENTS.initialDelaySeconds - 10, rng);
  assert.equal(announce1.length, 1);
  assert.equal(announce1[0]?.kind, 'world-event-announced');
  assert.equal(state.phase, 'announce');
  const announceMarker = worldEventMarker(state);
  assert.ok(announceMarker);
  assert.equal(announceMarker.phase, 'announce');
  assert.equal(announceMarker.timeRemaining, WORLD_EVENTS.announceSeconds);
  assert.equal(announceMarker.progress, 0);

  const start1 = stepWorldEvents(state, IDLE_ACTOR, [], WORLD_EVENTS.announceSeconds, rng);
  assert.equal(start1.length, 1);
  assert.equal(start1[0]?.kind, 'world-event-started');
  assert.equal(state.phase, 'active');

  const firstKind = state.eventKind;
  assert.ok(firstKind);

  const expire1 = stepWorldEvents(state, IDLE_ACTOR, [], 130, rng);
  assert.equal(expire1.length, 1);
  assert.equal(expire1[0]?.kind, 'world-event-expired');
  assert.equal(state.phase, 'resolved');
  assert.equal(worldEventMarker(state), null);

  const midCooldown = stepWorldEvents(state, IDLE_ACTOR, [], WORLD_EVENTS.resolvedHoldSeconds + 1, rng);
  assert.equal(midCooldown.length, 0);
  assert.equal(state.phase, 'cooldown');

  const announce2 = stepWorldEvents(
    state,
    IDLE_ACTOR,
    [],
    WORLD_EVENTS.cooldownSeconds - WORLD_EVENTS.resolvedHoldSeconds - 1,
    rng,
  );
  assert.equal(announce2.length, 1);
  assert.equal(announce2[0]?.kind, 'world-event-announced');
  assert.equal(state.phase, 'announce');

  const seen: WorldEventKind[] = [firstKind];
  if (announce2[0]?.kind === 'world-event-announced') {
    assert.notEqual(announce2[0].eventKind, firstKind);
    seen.push(announce2[0].eventKind);
  }

  for (let cycle = 0; cycle < 20; cycle++) {
    stepWorldEvents(state, IDLE_ACTOR, [], WORLD_EVENTS.announceSeconds, rng);
    const activeKind = state.eventKind;
    assert.ok(activeKind);
    stepWorldEvents(state, IDLE_ACTOR, [], 130, rng);
    const nextEvts = stepWorldEvents(state, IDLE_ACTOR, [], WORLD_EVENTS.cooldownSeconds, rng);
    const nextAnn = nextEvts.find((e) => e.kind === 'world-event-announced');
    assert.ok(nextAnn && nextAnn.kind === 'world-event-announced');
    assert.notEqual(nextAnn.eventKind, activeKind);
    seen.push(nextAnn.eventKind);
  }

  const distinct = new Set(seen);
  assert.equal(distinct.size, 3);
});

test('king-of-the-pier captures faster on-foot, pauses when contested by alive bots, decays when left, and pays rewards', () => {
  const state = createWorldEventState(MALIBU_WORLD, createRng(11));
  const { rng, started } = advanceToActiveKind(state, 'king-of-the-pier', 11);

  assert.equal(started.kind, 'world-event-started');
  if (started.kind === 'world-event-started') {
    assert.equal(started.rallyBots, WORLD_EVENTS.pier.rallyBots);
  }

  const px = state.x;
  const pz = state.z;

  stepWorldEvents(state, { x: px + 4, y: 0, z: pz, alive: true, driving: true }, [], 4, rng);
  const drivingMarker = worldEventMarker(state);
  assert.ok(drivingMarker);
  const drivingProgress = drivingMarker.progress;
  assert.ok(drivingProgress > 0.15 && drivingProgress < 0.25);
  assert.equal(drivingMarker.contested, false);

  stepWorldEvents(
    state,
    { x: px + 4, y: 0, z: pz, alive: true, driving: false },
    [{ x: px - 3, z: pz + 2, alive: true }],
    5,
    rng,
  );
  const contestedMarker = worldEventMarker(state);
  assert.ok(contestedMarker);
  assert.equal(contestedMarker.contested, true);
  assert.ok(Math.abs(contestedMarker.progress - drivingProgress) < 1e-6);

  stepWorldEvents(
    state,
    { x: px + 4, y: 0, z: pz, alive: true, driving: false },
    [{ x: px - 3, z: pz + 2, alive: false }],
    4,
    rng,
  );
  const onFootMarker = worldEventMarker(state);
  assert.ok(onFootMarker);
  assert.equal(onFootMarker.contested, false);
  const onFootGain = onFootMarker.progress - drivingProgress;
  assert.ok(onFootGain > drivingProgress);

  stepWorldEvents(state, { x: px + 100, y: 0, z: pz + 100, alive: true, driving: false }, [], 4, rng);
  const decayedMarker = worldEventMarker(state);
  assert.ok(decayedMarker);
  assert.ok(decayedMarker.progress < onFootMarker.progress);

  const finishEvts = stepWorldEvents(
    state,
    { x: px, y: 0, z: pz, alive: true, driving: false },
    [],
    WORLD_EVENTS.pier.holdTargetSeconds,
    rng,
  );
  const completed = finishEvts.find((e) => e.kind === 'world-event-completed');
  assert.ok(completed && completed.kind === 'world-event-completed');
  assert.equal(completed.eventKind, 'king-of-the-pier');
  assert.equal(completed.title, WORLD_EVENTS.pier.title);
  assert.equal(completed.cash, WORLD_EVENTS.pier.cashReward);
  assert.equal(completed.rep, WORLD_EVENTS.pier.repReward);
  assert.equal(completed.spawnLootChest, false);
  assert.equal(state.phase, 'resolved');
  assert.equal(state.completedCount, 1);
});

test('armored-convoy traverses PCH loop, slows under EMP stall, takes damage, and awards payout with supply drop signal', () => {
  const state = createWorldEventState(MALIBU_WORLD, createRng(29));
  const { rng } = advanceToActiveKind(state, 'armored-convoy', 29);

  const startX = state.x;
  const startZ = state.z;
  const startDist = state.convoyDistance;

  stepWorldEvents(state, IDLE_ACTOR, [], 4, rng);
  const movedNormal = state.convoyDistance - startDist;
  const wrappedNormal = movedNormal < 0 ? movedNormal + state.convoyRoute.length : movedNormal;
  assert.ok(Math.abs(wrappedNormal - WORLD_EVENTS.convoy.convoySpeed * 4) < 0.01);
  assert.ok(Math.hypot(state.x - startX, state.z - startZ) > 30);

  const hit1 = damageWorldEventConvoy(state, 180, WORLD_EVENTS.convoy.stallSeconds);
  assert.equal(hit1.hit, true);
  assert.equal(hit1.destroyed, false);
  assert.equal(hit1.remainingHp, WORLD_EVENTS.convoy.maxHp - 180);

  const stalledMarker = worldEventMarker(state);
  assert.ok(stalledMarker);
  assert.equal(stalledMarker.convoyStalled, true);
  assert.ok(Math.abs(stalledMarker.convoyHpRatio - (340 / 520)) < 1e-6);
  assert.ok(Math.abs(stalledMarker.progress - (180 / 520)) < 1e-6);

  const beforeStallDist = state.convoyDistance;
  const stallStepEvts = stepWorldEvents(state, IDLE_ACTOR, [], 3, rng);
  const stallEvt = stallStepEvts.find((e) => e.kind === 'world-event-convoy-stalled');
  assert.ok(stallEvt && stallEvt.kind === 'world-event-convoy-stalled');
  assert.equal(stallEvt.duration, WORLD_EVENTS.convoy.stallSeconds);

  const movedStalledRaw = state.convoyDistance - beforeStallDist;
  const movedStalled = movedStalledRaw < 0 ? movedStalledRaw + state.convoyRoute.length : movedStalledRaw;
  assert.ok(Math.abs(movedStalled - WORLD_EVENTS.convoy.convoySpeed * WORLD_EVENTS.convoy.stalledSpeedFactor * 3) < 0.01);
  assert.ok(movedStalled < WORLD_EVENTS.convoy.convoySpeed * 3 * 0.25);

  stepWorldEvents(state, IDLE_ACTOR, [], 4, rng);
  const recoveredMarker = worldEventMarker(state);
  assert.ok(recoveredMarker);
  assert.equal(recoveredMarker.convoyStalled, false);

  const smallLoopSamples = [
    { x: 0, z: 400, tx: 1, tz: 0, nx: 0, nz: -1, s: 0 },
    { x: 40, z: 400, tx: 1, tz: 0, nx: 0, nz: -1, s: 40 },
    { x: 40, z: 440, tx: 0, tz: 1, nx: 1, nz: 0, s: 80 },
    { x: 0, z: 440, tx: -1, tz: 0, nx: 0, nz: 1, s: 120 },
  ];
  const smallLoopState = createWorldEventState(
    {
      loop: {
        id: 'test-loop',
        closed: true,
        halfWidth: 6,
        length: 160,
        spacing: 40,
        samples: smallLoopSamples,
      },
    },
    createRng(31),
  );
  const loopCtx = advanceToActiveKind(smallLoopState, 'armored-convoy', 31);
  let sawWrap = false;
  let prevD = smallLoopState.convoyDistance;
  for (let i = 0; i < 12; i++) {
    stepWorldEvents(smallLoopState, IDLE_ACTOR, [], 2, loopCtx.rng);
    if (smallLoopState.convoyDistance < prevD) sawWrap = true;
    prevD = smallLoopState.convoyDistance;
  }
  assert.equal(sawWrap, true);

  const empOnly = damageWorldEventConvoy(smallLoopState, 0, WORLD_EVENTS.convoy.stallSeconds);
  assert.equal(empOnly.hit, true);
  assert.equal(empOnly.destroyed, false);
  assert.equal(empOnly.remainingHp, WORLD_EVENTS.convoy.maxHp);

  const zeroHit = damageWorldEventConvoy(smallLoopState, 0, 0);
  assert.equal(zeroHit.hit, false);

  const killHit = damageWorldEventConvoy(state, 400);
  assert.equal(killHit.hit, true);
  assert.equal(killHit.destroyed, true);
  assert.equal(killHit.remainingHp, 0);
  assert.equal(state.phase, 'resolved');

  const doubleHit = damageWorldEventConvoy(state, 50);
  assert.equal(doubleHit.hit, false);
  assert.equal(doubleHit.destroyed, false);

  const completionEvts = stepWorldEvents(state, IDLE_ACTOR, [], 0.016, rng);
  const completed = completionEvts.find((e) => e.kind === 'world-event-completed');
  assert.ok(completed && completed.kind === 'world-event-completed');
  assert.equal(completed.eventKind, 'armored-convoy');
  assert.equal(completed.cash, WORLD_EVENTS.convoy.cashReward);
  assert.equal(completed.rep, WORLD_EVENTS.convoy.repReward);
  assert.equal(completed.spawnLootChest, true);
});

test('street-heist cracks inside vault radius, pauses when contested or dead, decays outside, and awards cash, rep, and wanted pulse', () => {
  const state = createWorldEventState(MALIBU_WORLD, createRng(53));
  const { rng, started } = advanceToActiveKind(state, 'street-heist', 53);

  assert.equal(started.kind, 'world-event-started');
  if (started.kind === 'world-event-started') {
    assert.equal(started.rallyBots, WORLD_EVENTS.heist.rallyBots);
  }

  const vx = state.x;
  const vz = state.z;

  stepWorldEvents(state, { x: vx + 3, y: 0, z: vz - 2, alive: true, driving: false }, [], 5, rng);
  const midMarker = worldEventMarker(state);
  assert.ok(midMarker);
  assert.ok(Math.abs(midMarker.progress - (5 / WORLD_EVENTS.heist.crackTargetSeconds)) < 1e-6);

  stepWorldEvents(
    state,
    { x: vx + 3, y: 0, z: vz - 2, alive: true, driving: false },
    [{ x: vx, z: vz + 4, alive: true }],
    3,
    rng,
  );
  const contestedMarker = worldEventMarker(state);
  assert.ok(contestedMarker);
  assert.equal(contestedMarker.contested, true);
  assert.ok(Math.abs(contestedMarker.progress - midMarker.progress) < 1e-6);

  stepWorldEvents(state, { x: vx + 3, y: 0, z: vz - 2, alive: false, driving: false }, [], 2, rng);
  const deadDecayed = worldEventMarker(state);
  assert.ok(deadDecayed);
  assert.ok(deadDecayed.progress < midMarker.progress);

  stepWorldEvents(state, { x: vx + 50, y: 0, z: vz, alive: true, driving: false }, [], 2, rng);
  const farDecayed = worldEventMarker(state);
  assert.ok(farDecayed);
  assert.ok(farDecayed.progress < deadDecayed.progress);

  const doneEvts = stepWorldEvents(
    state,
    { x: vx, y: 0, z: vz, alive: true, driving: false },
    [],
    WORLD_EVENTS.heist.crackTargetSeconds,
    rng,
  );
  const completed = doneEvts.find((e) => e.kind === 'world-event-completed');
  assert.ok(completed && completed.kind === 'world-event-completed');
  assert.equal(completed.eventKind, 'street-heist');
  assert.equal(completed.title, WORLD_EVENTS.heist.title);
  assert.equal(completed.cash, WORLD_EVENTS.heist.cashReward);
  assert.equal(completed.rep, WORLD_EVENTS.heist.repReward);
  assert.equal(completed.wantedPulse, WORLD_EVENTS.heist.wantedPulse);
  assert.equal(state.phase, 'resolved');
});

test('resetWorldEvents restores bit-for-bit deterministic simulation with the same RNG seed', () => {
  const world = MALIBU_WORLD;
  const runTrace = (state: WorldEventState, seed: number): string[] => {
    const rng = createRng(seed);
    resetWorldEvents(state, rng);
    const log: string[] = [];
    for (let step = 0; step < 360; step++) {
      const actor: WorldEventActor = {
        x: state.x,
        y: 0,
        z: state.z,
        alive: true,
        driving: step % 3 === 0,
      };
      if (state.phase === 'active' && state.eventKind === 'armored-convoy' && step % 5 === 0) {
        const res = damageWorldEventConvoy(state, 140, step % 10 === 0 ? 5.5 : 0);
        log.push(`dmg:${res.hit}:${res.destroyed}:${res.remainingHp}`);
      }
      const evts = stepWorldEvents(state, actor, [], 2, rng);
      for (const evt of evts) {
        log.push(JSON.stringify(evt));
      }
    }
    return log;
  };

  const stateA = createWorldEventState(world, createRng(999));
  const trace1 = runTrace(stateA, 4242);
  const trace2 = runTrace(stateA, 4242);
  const stateB = createWorldEventState(world, createRng(4242));
  const trace3 = runTrace(stateB, 4242);

  assert.ok(trace1.length >= 8);
  assert.deepEqual(trace1, trace2);
  assert.deepEqual(trace1, trace3);
});
