import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CITIZEN_ROUTE } from './citizen-route.ts';
import { createCitizenMemory, recordCitizenInterruption } from './citizen-mood.ts';
import { buildCitizenWorld, buildCitizenWorldInSlices, evaluateCitizen, isHomeLotCarParked, isWorkDay, queryNearbyCitizenCandidates, sampleRoutePose } from './citizens.ts';
import { MALIBU } from './malibu.ts';
import { buildWorld, pushOutOfBlocks } from './world.ts';

const world = buildWorld(MALIBU);
const registry = buildCitizenWorld(world);
const residents = registry.citizens.slice(0, registry.residents);

test('sliced startup preserves every route, household, stall and transit index', async () => {
  let batches = 0;
  const loaded = await buildCitizenWorldInSlices(world, async () => { batches++; });
  assert.ok(batches > 100);
  assert.deepEqual(loaded, registry);
});

test('buildCitizenWorld populates exact 1-to-1 889 Malibu residences with real homes, jobs, parking, and routes', () => {
  assert.equal(registry.residents, world.houseLots.length);
  assert.equal(registry.residents, 889);
  assert.ok(registry.routes.length > 20);
  assert.ok(registry.parkingStalls.length > 800);
  const sample = registry.citizens[0];
  assert.ok(sample);
  assert.ok(sample.name.includes(' '));
  assert.ok(sample.commuteDurationMin >= 4);
  assert.ok(sample.workPark.id >= 0);
  const stroller = registry.citizens.find((c) => c.schedule.hasWeekendTrip);
  assert.ok(stroller && stroller.leisureLoop.totalLength > 30);

  const weekdayOffCount = residents.filter((c) => !isWorkDay(c.schedule, 0) || !isWorkDay(c.schedule, 2)).length;
  assert.ok(weekdayOffCount >= 80, `expected rotating weekday days off, got ${weekdayOffCount}`);
  const hospitalStaff = registry.citizens.filter((c) => c.workRole === 'doctor' || c.workRole === 'nurse');
  assert.equal(hospitalStaff.length, world.hospitals.size * 3);

  const uniqueStalls = new Set<number>();
  let expectedAssigned = 0;
  for (const c of residents) {
    uniqueStalls.add(c.workPark.id);
    expectedAssigned++;
    if (c.schedule.hasWeekendTrip) {
      uniqueStalls.add(c.leisurePark.id);
      expectedAssigned++;
    }
  }
  assert.equal(uniqueStalls.size, expectedAssigned, 'every assigned work and leisure stall must be globally unique');
});

test('every resident route follows the roads with no straight line through the blocks', () => {
  for (const route of registry.routes) {
    for (let i = 1; i < route.cumDist.length; i++) {
      const jump = (route.cumDist[i] ?? 0) - (route.cumDist[i - 1] ?? 0);
      assert.ok(jump <= 40, `route ${route.id} jumps ${jump.toFixed(0)} m`);
    }
  }
});

test('citizens commute Mon-Fri and stay home or relax on Sat-Sun', () => {
  const citizen = registry.citizens.find((c) => isWorkDay(c.schedule, 0) && !isWorkDay(c.schedule, 5));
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
  const citizen = registry.citizens.find((c) => c.id >= 10 && isWorkDay(c.schedule, 0));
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
  const citizen = registry.citizens.find((c) => c.id >= 5 && isWorkDay(c.schedule, 0));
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

  mem.wreckX = null;
  mem.wreckZ = null;
  const wreckedBedtime = evaluateCitizen(registry, citizen.id, 23 * 60 + 50, mem);
  assert.equal(wreckedBedtime.phase, 'sleeping');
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

test('lunch spots and work exits are outdoors, never behind a building wall', () => {
  for (const { id, lunchX, lunchZ, workExitX, workExitZ } of registry.citizens) {
    for (const [x, z] of [[lunchX, lunchZ], [workExitX, workExitZ]] as const) {
      assert.equal(world.blocks.some((b) => x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ), false, `${id} at ${x}, ${z}`);
      assert.equal(pushOutOfBlocks(world, x, z, CITIZEN_ROUTE.bodyRadius, 0, CITIZEN_ROUTE.bodyHeight), null, `${id} at ${x}, ${z}`);
    }
  }
});
