import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCitizenMemory, recordCitizenInterruption } from './citizen-mood.ts';
import { buildCitizenWorld, evaluateCitizen, isHomeLotCarParked, queryNearbyCitizenCandidates, sampleRoutePose } from './citizens.ts';
import { MALIBU } from './malibu.ts';
import { buildWorld } from './world.ts';

const world = buildWorld(MALIBU);
const registry = buildCitizenWorld(world);

test('buildCitizenWorld populates Malibu residences with real homes, jobs, and routes', () => {
  assert.ok(registry.citizens.length >= world.houseLots.length);
  assert.ok(registry.routes.length > 20);
  const sample = registry.citizens[0];
  assert.ok(sample);
  assert.ok(sample.name.includes(' '));
  assert.ok(sample.commuteDurationMin >= 4);
});

test('citizens commute Mon-Fri and stay home or relax on Sat-Sun', () => {
  const citizen = registry.citizens[0];
  assert.ok(citizen);
  const sch = citizen.schedule;

  const nightHome = evaluateCitizen(registry, citizen.id, 3 * 60);
  assert.equal(nightHome.phase, 'sleeping');
  assert.equal(nightHome.carAtHome, true);

  const midCommuteToWork = evaluateCitizen(registry, citizen.id, sch.departMin + 1 + citizen.commuteDurationMin * 0.5);
  assert.equal(midCommuteToWork.phase, 'driving-to-work');
  assert.equal(midCommuteToWork.inVehicle, true);
  assert.equal(midCommuteToWork.carAtHome, false);

  const workCheckMin = sch.departMin + citizen.commuteDurationMin + 45;
  const middayWork = evaluateCitizen(registry, citizen.id, workCheckMin);
  assert.equal(middayWork.phase, 'at-work');
  assert.equal(middayWork.carAtHome, false);
  assert.equal(isHomeLotCarParked(registry, citizen.homeLotIndex, workCheckMin), false);

  const midCommuteHome = evaluateCitizen(registry, citizen.id, sch.workEndMin + citizen.commuteDurationMin * 0.5);
  assert.equal(midCommuteHome.phase, 'driving-home');
  assert.equal(midCommuteHome.inVehicle, true);

  const lateEvening = evaluateCitizen(registry, citizen.id, sch.sleepMin - 10);
  assert.equal(lateEvening.phase, 'at-home');
  assert.equal(lateEvening.carAtHome, true);
  assert.equal(isHomeLotCarParked(registry, citizen.homeLotIndex, sch.sleepMin - 10), true);

  const saturdayNoon = evaluateCitizen(registry, citizen.id, 5 * 1440 + 8 * 60);
  assert.notEqual(saturdayNoon.phase, 'driving-to-work');
  assert.notEqual(saturdayNoon.phase, 'at-work');
});

test('space-time candidate query finds approaching commuters around an observer without scanning all citizens', () => {
  const citizen = registry.citizens[10];
  assert.ok(citizen);
  const approachTime = citizen.schedule.workEndMin + citizen.commuteDurationMin * 0.85;
  const nearHome = queryNearbyCitizenCandidates(
    registry,
    [{ x: citizen.homeDrive.x, z: citizen.homeDrive.z }],
    approachTime,
    240,
  );
  assert.ok(nearHome.includes(citizen.id));
  assert.ok(nearHome.length < registry.citizens.length * 0.45);
});

test('delayed citizen shifts arrival time later and remains queryable', () => {
  const citizen = registry.citizens[5];
  assert.ok(citizen);
  const mem = createCitizenMemory(citizen.schedule.workEndMin);
  recordCitizenInterruption(mem, 120, 15, 18, citizen.schedule.workEndMin, true);
  const onTimeCheck = evaluateCitizen(registry, citizen.id, citizen.schedule.workEndMin + 5, mem);
  assert.equal(onTimeCheck.phase, 'at-work');
  const delayedDrive = evaluateCitizen(registry, citizen.id, citizen.schedule.workEndMin + 120 + citizen.commuteDurationMin * 0.5, mem);
  assert.equal(delayedDrive.phase, 'driving-home');

  mem.carWreckedUntilMinute = 2 * 1440;
  mem.wreckX = 123;
  mem.wreckZ = 456;
  const wreckedMidday = evaluateCitizen(registry, citizen.id, 13 * 60, mem);
  assert.equal(wreckedMidday.phase, 'at-leisure');
  assert.equal(wreckedMidday.x, 123);
  assert.equal(wreckedMidday.z, 456);
  assert.equal(wreckedMidday.carAtHome, false);
});

test('sampleRoutePose stays continuous across every road corner vertex with zero sideways teleport', () => {
  let cornersChecked = 0;
  for (const route of registry.routes) {
    for (let i = 1; i < route.cumDist.length - 1; i++) {
      const sCorner = route.cumDist[i] ?? 0;
      if (sCorner <= 0.2 || sCorner >= route.totalMetres - 0.2) continue;
      for (const dir of [1, -1] as const) {
        const before = sampleRoutePose(route, sCorner - 0.05, dir);
        const after = sampleRoutePose(route, sCorner + 0.05, dir);
        const stepDist = Math.hypot(after.x - before.x, after.z - before.z);
        assert.ok(stepDist < 0.45, `corner jump ${stepDist.toFixed(2)} m on route ${route.id} vertex ${i}`);
        cornersChecked++;
      }
    }
  }
  assert.ok(cornersChecked > 200, `expected hundreds of corners checked, got ${cornersChecked}`);
});
