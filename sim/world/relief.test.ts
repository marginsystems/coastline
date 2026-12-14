import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gradeAlong, RELIEF_LIMITS, reliefAt, reliefSlope, sightLegs } from './relief.ts';
import { MALIBU } from './malibu.ts';

test('the land rises and falls but no road is steeper than the limit', () => {
  let lowest = Infinity, highest = -Infinity;
  for (let x = MALIBU.bounds.minX; x <= MALIBU.bounds.maxX; x += 20) for (let z = MALIBU.bounds.minZ; z <= MALIBU.bounds.maxZ; z += 20) {
    const height = reliefAt(x, z), slope = reliefSlope(x, z);
    lowest = Math.min(lowest, height);
    highest = Math.max(highest, height);
    assert.ok(Math.hypot(slope.x, slope.z) <= RELIEF_LIMITS.slope, `too steep at ${x}, ${z}`);
  }
  assert.ok(highest - lowest > 10);
});

test('the sea, the beach and the garage stay level', () => {
  for (let x = -1200; x <= 1200; x += 50) assert.equal(reliefAt(x, 620), 0);
});

test('the slope is the derivative of the height', () => {
  const step = 0.01;
  for (const [x, z] of [[1100, -200], [-760, 0], [40, -120]] as const) {
    const slope = reliefSlope(x, z);
    assert.ok(Math.abs(slope.x - (reliefAt(x + step, z) - reliefAt(x - step, z)) / (2 * step)) < 1e-5);
    assert.ok(Math.abs(slope.z - (reliefAt(x, z + step) - reliefAt(x, z - step)) / (2 * step)) < 1e-5);
    assert.ok(Math.abs(gradeAlong(x, z, 3, 0) - slope.x) < 1e-12);
  }
  assert.equal(gradeAlong(1100, -200, 0, 0), 0);
});

test('a straight shot over a hill follows the straight line the player sees', () => {
  const origin = { x: 1100, y: 1.6, z: 60 }, dir = { x: 0, y: 0, z: -1 }, range = 300;
  const legs = sightLegs(origin, dir, range), last = legs[legs.length - 1];
  assert.ok(legs.length > 1 && last);
  const end = { y: last.origin.y + last.dir.y * last.length, z: last.origin.z + last.dir.z * last.length };
  assert.ok(Math.abs(end.z + 240) < 1e-6);
  assert.ok(Math.abs(end.y + reliefAt(1100, -240) - (1.6 + reliefAt(1100, 60))) < 1e-6);
});

test('a shot over level ground stays one ray', () => {
  assert.equal(sightLegs({ x: 0, y: 1, z: 640 }, { x: 1, y: 0, z: 0 }, 200).length, 1);
});
