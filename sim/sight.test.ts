import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canSee, SIGHT } from './sight.ts';

const viewer = { x: 0, y: 0, z: 0 };
const street = (clear: number) => {
  const casts: number[] = [];
  return { casts, groundAt: () => 0, shotRayDist: (_origin: unknown, _dir: unknown, reach: number) => { casts.push(reach); return Math.min(reach, clear); } };
};

test('anything near the viewer counts as seen and anything far away as unseen without casting a ray', () => {
  const walled = street(1);
  assert.equal(canSee(walled, viewer, { x: 0, z: 40 }, { always: 45 }), true);
  assert.equal(canSee(street(Infinity), viewer, { x: 0, z: SIGHT.farMetres }, { always: 45 }), false);
  assert.equal(canSee(street(Infinity), viewer, { x: 0, z: 120 }, { always: 45, never: 110 }), false);
  assert.deepEqual(walled.casts, []);
});

test('in between, a building in the way hides the spot and an open street does not', () => {
  assert.equal(canSee(street(Infinity), viewer, { x: 60, z: 80 }, { always: 45 }), true);
  assert.equal(canSee(street(50), viewer, { x: 60, z: 80 }, { always: 45 }), false);
  assert.equal(canSee(street(98), viewer, { x: 60, z: 80 }, { always: 45 }), true, 'the hull of the thing itself does not hide it');
});
