import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeCarSurfaceFx, computeHoodDamageFx } from './rainline-car-fx.ts';

test('road spray ramps up at city speed, follows local water exposure and stops off road', () => {
  const sample = (speed: number, rain: number, onRoad = true) => computeCarSurfaceFx(
    { speed, drifting: false, slip: 0, wheelSpin: 0, onRoad }, false, 1, rain, true, false,
  );
  assert.equal(sample(2, 1).sprayRate, 0);
  assert.equal(sample(28, 0).sprayRate, 0);
  assert.equal(sample(28, 1, false).sprayRate, 0);
  const city = sample(10, 1);
  const highway = sample(32, 1);
  assert.ok(city.sprayRate > 0 && city.sprayRate < highway.sprayRate);
  assert.equal(sample(32, 0.5).sprayRate, highway.sprayRate * 0.5);
  assert.equal(sample(32, 2).sprayRate, highway.sprayRate);
  assert.equal(city.smokeRate, 0);
});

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

test('computeCarSurfaceFx produces ocean wake spray on water and suppresses road skids while hovering', () => {
  const duckOcean = computeCarSurfaceFx(
    { drifting: true, slip: 0.4, speed: 18, wheelSpin: 0.6, onRoad: true },
    false,
    0,
    0,
    true,
    false,
    true,
    false,
  );
  assert.equal(duckOcean.smokeRate, 0);
  assert.equal(duckOcean.canMarkSkid, false);
  assert.ok(duckOcean.sprayRate > 0);

  const ufoHoverRoad = computeCarSurfaceFx(
    { drifting: false, slip: 0, speed: 45, wheelSpin: 0.5, onRoad: true },
    true,
    0.5,
    0.5,
    true,
    false,
    false,
    true,
  );
  assert.deepEqual(ufoHoverRoad, {
    sliding: 0,
    spinning: 0,
    smokeRate: 0,
    sprayRate: 0,
    canMarkSkid: false,
  });

  const ufoHoverOcean = computeCarSurfaceFx(
    { drifting: false, slip: 0, speed: 25, wheelSpin: 0.5, onRoad: false },
    false,
    0,
    0,
    true,
    false,
    true,
    true,
  );
  assert.ok(ufoHoverOcean.sprayRate > 0);
  assert.equal(ufoHoverOcean.canMarkSkid, false);
});

test('computeHoodDamageFx progresses from steam to heavy smoke/sparks to critical flames and yields to wreck fx once destroyed', () => {
  const clean = computeHoodDamageFx(0.2);
  assert.equal(clean.stage, 'clean');
  assert.equal(clean.steamRate + clean.smokeRate + clean.sparkRate + clean.flameRate, 0);

  const warn = computeHoodDamageFx(0.5);
  assert.equal(warn.stage, 'warn');
  assert.ok(warn.steamRate > 0 && warn.smokeRate === 0 && warn.flameRate === 0);

  const heavy = computeHoodDamageFx(0.75);
  assert.equal(heavy.stage, 'heavy');
  assert.ok(heavy.smokeRate > 0 && heavy.sparkRate > 0 && heavy.flameRate === 0);

  const crit = computeHoodDamageFx(0.92);
  assert.equal(crit.stage, 'critical');
  assert.ok(crit.smokeRate > heavy.smokeRate && crit.sparkRate > heavy.sparkRate && crit.flameRate > 0);

  const wrecked = computeHoodDamageFx(1, true);
  assert.equal(wrecked.stage, 'clean');
  assert.equal(wrecked.smokeRate + wrecked.flameRate, 0);
});
