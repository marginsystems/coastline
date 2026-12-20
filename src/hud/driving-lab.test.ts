import assert from 'node:assert/strict';
import { test } from 'node:test';
import { labModeUrl } from './driving-lab.ts';

test('enter and leave the lab without losing the user’s selected server or display options', () => {
  const original = 'https://example.org/index.html?server=local&weather=clear#play';
  const active = labModeUrl(original, true);
  assert.equal(new URL(active).searchParams.get('aiLab'), '1');
  assert.equal(labModeUrl(active, false), original);
});
