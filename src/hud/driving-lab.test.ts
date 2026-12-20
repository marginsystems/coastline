import assert from 'node:assert/strict';
import { test } from 'node:test';
import { labModeUrl } from './driving-lab.ts';

test('enter and leave the lab without losing the user’s selected server or display options', () => {
  const original = 'https://example.org/index.html?server=local&weather=clear#play';
  const active = labModeUrl(original, true);
  assert.equal(new URL(active).searchParams.get('aiLab'), '1');
  assert.equal(labModeUrl(active, false), original);
});

test('direct policy is isolated from standard lab and removed on exit', () => {
  const original = 'https://example.org/?server=local#play';
  const direct = labModeUrl(original, true, true);
  assert.equal(new URL(direct).searchParams.get('policy'), 'direct');
  assert.equal(labModeUrl(direct, false), original);
  assert.equal(labModeUrl(direct, true), labModeUrl(original, true));
});
