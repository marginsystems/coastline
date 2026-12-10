import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cancelSprint,
  createSprintState,
  currentSprintGate,
  nextSprintGate,
  parseSprintBestTimes,
  SPRINT_COURSES,
  SPRINT_RULES,
  startSprint,
  stepSprint,
} from './sprint.ts';
import { createWorld } from './world.ts';

test('Malibu sprint gates sit on real roads, progress on pass-through, pay par/PB bonuses, and abandon if on foot too long', () => {
  const world = createWorld();
  const state = createSprintState();
  const started = startSprint(state, world, 0, 220, 'downtown-circuit');
  assert.equal(started.kind, 'sprint-started');
  assert.equal(state.gates.length, SPRINT_COURSES[0]?.gates.length);

  const first = currentSprintGate(state);
  const second = nextSprintGate(state);
  assert.ok(first && second);
  assert.notEqual(first.name, second.name);

  let finishEvt = null;
  for (let i = 0; i < state.gates.length; i++) {
    const g = currentSprintGate(state);
    assert.ok(g);
    const evt = stepSprint(state, g.x + 2, g.y, g.z - 2, true, true, 5);
    assert.ok(evt);
    if (i < state.gates.length - 1) {
      assert.equal(evt.kind, 'sprint-gate');
      assert.equal(evt.reward, SPRINT_RULES.checkpointReward);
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

  const parsed = parseSprintBestTimes(JSON.stringify(state.bestTimes));
  assert.equal(parsed['downtown-circuit'], finishEvt.elapsed);

  startSprint(state, world, 0, 220, 'coast-harbor-run');
  assert.equal(stepSprint(state, 0, 0, 220, false, true, SPRINT_RULES.onFootGraceSeconds - 1), null);
  const abandoned = stepSprint(state, 0, 0, 220, false, true, 1.5);
  assert.ok(abandoned && abandoned.kind === 'sprint-cancelled' && abandoned.reason === 'abandoned');

  startSprint(state, world, 0, 220, 'downtown-circuit');
  const manual = cancelSprint(state, 'manual');
  assert.ok(manual && manual.kind === 'sprint-cancelled' && manual.reason === 'manual');
});
