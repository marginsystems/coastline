import assert from 'node:assert/strict';
import { test } from 'node:test';
import { M } from './dmath.ts';
import {
  cancelSprint,
  createSprintState,
  currentSprintGate,
  nextSprintGate,
  parseSprintBestTimes,
  parseSprintRecords,
  serializeSprintRecords,
  SPRINT_COURSES,
  SPRINT_RULES,
  startSprint,
  stepSprint,
} from './sprint.ts';
import { createWorld } from './world.ts';

test('Malibu sprint gates require directional arch pass-through, pay par/PB bonuses, and abandon if on foot too long', () => {
  const world = createWorld();
  const state = createSprintState();
  const started = startSprint(state, world, 0, 220, 'downtown-circuit');
  assert.equal(started.kind, 'sprint-started');
  assert.equal(state.gates.length, SPRINT_COURSES[0]?.gates.length);

  const first = currentSprintGate(state);
  const second = nextSprintGate(state);
  assert.ok(first && second);
  assert.notEqual(first.name, second.name);

  assert.equal(stepSprint(state, first.x + 25, first.y, first.z - 5, true, true, 0.5), null, 'bypassing wide outside arch must not advance gate');
  assert.equal(stepSprint(state, first.x, first.y, first.z - 8, true, true, 0.5), null, 'entering past arch from side must not advance gate');
  assert.equal(stepSprint(state, first.x, first.y, first.z + 6, true, true, 0.5), null, 'reversing back through arch must not advance gate');

  let finishEvt = null;
  for (let i = 0; i < state.gates.length; i++) {
    const g = currentSprintGate(state);
    assert.ok(g);
    const fx = M.sin(g.yaw);
    const fz = M.cos(g.yaw);
    if (i === 1) {
      const highY = g.y + SPRINT_RULES.gateVerticalTolerance + 2;
      assert.equal(stepSprint(state, g.x - fx * 6, highY, g.z - fz * 6, true, true, 0.2), null);
      assert.equal(
        stepSprint(state, g.x + fx * 4, highY, g.z + fz * 4, true, true, 0.2),
        null,
        'flying high over the arch plane does not credit gate',
      );
    }
    assert.equal(stepSprint(state, g.x - fx * 6, g.y, g.z - fz * 6, true, true, 2), null);
    const evt = stepSprint(state, g.x + fx * 4, g.y, g.z + fz * 4, true, true, 3);
    assert.ok(evt);
    if (i < state.gates.length - 1) {
      assert.equal(evt.kind, 'sprint-gate');
      assert.equal(evt.reward, SPRINT_RULES.checkpointReward);
      assert.equal(evt.splitDelta, null, 'first run without prior PB splits yields null splitDelta');
    } else {
      finishEvt = evt;
    }
  }
  assert.ok(finishEvt && finishEvt.kind === 'sprint-finished');
  assert.equal(finishEvt.beatPar, true);
  assert.equal(finishEvt.newBest, true);
  assert.equal(
    finishEvt.reward,
    SPRINT_RULES.finishReward + SPRINT_RULES.parBonusReward + SPRINT_RULES.personalBestReward,
  );
  assert.equal(state.activeCourseId, null);
  assert.equal(state.completedCount, 1);

  const parsedLegacy = parseSprintBestTimes(JSON.stringify(state.bestTimes));
  assert.equal(parsedLegacy['downtown-circuit'], finishEvt.elapsed);

  const parsedFull = parseSprintRecords(serializeSprintRecords(state));
  assert.equal(parsedFull.bestTimes['downtown-circuit'], finishEvt.elapsed);
  assert.equal(parsedFull.bestSplits['downtown-circuit']?.length, SPRINT_COURSES[0]?.gates.length);

  const restored = createSprintState(parsedFull.bestTimes, parsedFull.bestSplits);
  startSprint(restored, world, 0, 220, 'downtown-circuit');
  const g0 = currentSprintGate(restored);
  assert.ok(g0);
  const fx0 = M.sin(g0.yaw);
  const fz0 = M.cos(g0.yaw);
  stepSprint(restored, g0.x - fx0 * 6, g0.y, g0.z - fz0 * 6, true, true, 1.5);
  const fasterSplit = stepSprint(restored, g0.x + fx0 * 4, g0.y, g0.z + fz0 * 4, true, true, 2.0);
  assert.ok(fasterSplit && fasterSplit.kind === 'sprint-gate');
  assert.ok(fasterSplit.splitDelta !== null && fasterSplit.splitDelta < 0, 'faster pace yields negative splitDelta vs PB');

  startSprint(state, world, 0, 220, 'coast-harbor-run');
  assert.equal(stepSprint(state, 0, 0, 220, false, true, SPRINT_RULES.onFootGraceSeconds - 1), null);
  const abandoned = stepSprint(state, 0, 0, 220, false, true, 1.5);
  assert.ok(abandoned && abandoned.kind === 'sprint-cancelled' && abandoned.reason === 'abandoned');

  startSprint(state, world, 0, 220, 'downtown-circuit');
  const manual = cancelSprint(state, 'manual');
  assert.ok(manual && manual.kind === 'sprint-cancelled' && manual.reason === 'manual');
});
