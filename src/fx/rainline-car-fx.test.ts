import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeCarSurfaceFx } from './rainline-car-fx.ts';

test('computeCarSurfaceFx suppresses wheel smoke, dust, spray, and skid marks while airborne', () => {
  const driftRoad = computeCarSurfaceFx(
    { drifting: true, slip: 0.65, speed: 32, wheelSpin: 0.8, onRoad: true },
    true,
    0.5,
    0.8,
    true,
    false,
  );
  assert.ok(driftRoad.smokeRate > 0);
  assert.ok(driftRoad.sprayRate > 0);
  assert.equal(driftRoad.canMarkSkid, true);

  const sandDrive = computeCarSurfaceFx(
    { drifting: false, slip: 0, speed: 22, wheelSpin: 0, onRoad: false },
    false,
    0,
    0,
    true,
    false,
  );
  assert.ok(sandDrive.smokeRate > 0);
  assert.equal(sandDrive.canMarkSkid, false);

  const airborneRoad = computeCarSurfaceFx(
    { drifting: true, slip: 0.8, speed: 40, wheelSpin: 0.9, onRoad: true },
    true,
    1,
    1,
    true,
    true,
  );
  assert.deepEqual(airborneRoad, {
    sliding: 0,
    spinning: 0,
    smokeRate: 0,
    sprayRate: 0,
    canMarkSkid: false,
  });

  const airborneSand = computeCarSurfaceFx(
    { drifting: false, slip: 0, speed: 40, wheelSpin: 0.9, onRoad: false },
    true,
    0,
    0,
    true,
    true,
  );
  assert.deepEqual(airborneSand, {
    sliding: 0,
    spinning: 0,
    smokeRate: 0,
    sprayRate: 0,
    canMarkSkid: false,
  });
});
