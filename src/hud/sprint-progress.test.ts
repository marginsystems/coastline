import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cancelSprint, createSprintState, SPRINT_RULES, startSprint, stepSprint } from '../../sim/sprint.ts';
import { sprintProgress } from './sprint-progress.ts';

const world = { groundAt: () => 0 };

test('Downtown shows the first gate behind the spawn, then tracks each crossing and course target', () => {
  const state = createSprintState({ 'coast-harbor-run': 63.4 });
  assert.equal(sprintProgress(state, -2, 134, 0, true), null);
  startSprint(state, world, -2, 134);
  assert.deepEqual(sprintProgress(state, -2, 134, 0, true), {
    gate: 1, total: 9, name: 'Main & Colony', metres: 14, elapsed: 0, target: 65, reference: 'PAR', hint: 'Gate behind',
  });
  assert.equal(sprintProgress(state, -2, 134, Math.PI, true)?.hint, '');
  assert.equal(stepSprint(state, 0, 0, 119, true, true, 2.5)?.kind, 'sprint-gate');
  assert.deepEqual(sprintProgress(state, 0, 119, 0, true), {
    gate: 2, total: 9, name: 'Sunset Approach', metres: 179, elapsed: 2.5, target: 65, reference: 'PAR', hint: '',
  });
  cancelSprint(state);
  assert.equal(sprintProgress(state, 0, 119, 0, true), null);
  startSprint(state, world, 0, 119, 'coast-harbor-run');
  assert.deepEqual(sprintProgress(state, 0, 119, 0, true), {
    gate: 1, total: 8, name: 'Surfrider Gate', metres: 201, elapsed: 0, target: 63.4, reference: 'PB', hint: '',
  });
});

test('starting on the arch and missing the gate call out the required approach', () => {
  const state = createSprintState();
  startSprint(state, world, 0, 120, 'downtown-circuit');
  assert.equal(sprintProgress(state, 0, 120, Math.PI, true)?.hint, 'Enter from south');
  stepSprint(state, 0, 0, 128, true, true, 1);
  assert.equal(sprintProgress(state, 0, 128, Math.PI, true)?.hint, '');
  stepSprint(state, 24, 0, 116, true, true, 1);
  assert.equal(sprintProgress(state, 24, 116, 0, true)?.hint, 'Cross northbound');
  startSprint(state, world, -50, -80, 'latigo-canyon-touge');
  assert.equal(sprintProgress(state, -50, -80, 0, true)?.hint, 'Enter from east');
});

test('the return countdown supersedes directions, resets on reentry and disappears on abandonment', () => {
  const state = createSprintState();
  startSprint(state, world, 0, 134);
  stepSprint(state, 0, 0, 134, false, true, 1.25);
  assert.equal(sprintProgress(state, 0, 134, 0, false)?.hint, 'Get back in · 11 s');
  stepSprint(state, 0, 0, 134, true, true, 0.25);
  assert.equal(sprintProgress(state, 0, 134, 0, true)?.hint, 'Gate behind');
  stepSprint(state, 0, 0, 134, false, true, SPRINT_RULES.onFootGraceSeconds - 0.5);
  assert.equal(sprintProgress(state, 0, 134, 0, false)?.hint, 'Get back in · 1 s');
  stepSprint(state, 0, 0, 134, false, true, 0.5);
  assert.equal(sprintProgress(state, 0, 134, 0, false), null);
});
