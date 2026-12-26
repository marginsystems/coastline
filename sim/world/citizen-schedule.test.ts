import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCitizenWorld, evaluateCitizen, isHomeLotCarParked } from './citizens.ts';
import { CITIZEN_SCHEDULE, isIndoorPhase, pickCitizenSchedule, resolveClearPoint } from './citizen-schedule.ts';
import { createRng } from '../rng.ts';
import { MALIBU } from './malibu.ts';
import { buildWorld, pushOutOfBlocks } from './world.ts';

const world = buildWorld(MALIBU);
const registry = buildCitizenWorld(world);

test('citizen shifts cover early, standard, and late schedules while keeping daytime sleep bounds', () => {
  let early = 0;
  let standard = 0;
  let late = 0;
  let withLunch = 0;
  let withEvening = 0;
  for (const citizen of registry.citizens.slice(0, registry.residents)) {
    const s = citizen.schedule;
    assert.ok(s.wakeMin < s.departMin, `wake < depart for ${citizen.id}`);
    assert.ok(s.departMin + citizen.commuteDurationMin < s.workEndMin, `arrive < workEnd for ${citizen.id}`);
    assert.ok(s.workEndMin < s.sleepMin, `workEnd < sleep for ${citizen.id}`);
    assert.ok(s.sleepMin < 1440, `sleep < 1440 for ${citizen.id}`);
    if (s.shift === 'early') early++;
    else if (s.shift === 'standard') standard++;
    else late++;
    if (s.hasLunchBreak) withLunch++;
    if (s.hasEveningTrip) withEvening++;
  }
  assert.ok(early > 50, `expected early shift citizens, got ${early}`);
  assert.ok(standard > 200, `expected standard shift citizens, got ${standard}`);
  assert.ok(late > 50, `expected late shift citizens, got ${late}`);
  assert.ok(withLunch > registry.residents * 0.7, 'expected most workers to take a lunch break');
  assert.ok(withEvening >= 20, `expected evening leisure commuters, got ${withEvening}`);
});

test('weekday lunch breaks step out on foot, wait at a clear lunch spot, and return to work', () => {
  const citizen = registry.citizens.find((c) => c.schedule.hasLunchBreak);
  assert.ok(citizen);
  const sch = citizen.schedule;

  const beforeLunch = evaluateCitizen(registry, citizen.id, sch.lunchStartMin - 5);
  assert.equal(beforeLunch.phase, 'at-work');
  assert.equal(isIndoorPhase(beforeLunch.phase), true);

  const walkingOut = evaluateCitizen(registry, citizen.id, sch.lunchStartMin + sch.lunchWalkMin * 0.5);
  assert.equal(walkingOut.phase, 'walking-to-lunch');
  assert.equal(walkingOut.inVehicle, false);
  assert.equal(walkingOut.indoor, false);
  assert.equal(isIndoorPhase(walkingOut.phase), false);
  assert.equal(walkingOut.carAtHome, false);

  const onBreak = evaluateCitizen(registry, citizen.id, sch.lunchStartMin + sch.lunchWalkMin + sch.lunchStayMin * 0.5);
  assert.equal(onBreak.phase, 'at-lunch');
  assert.equal(onBreak.inVehicle, false);
  assert.equal(onBreak.indoor, false);
  assert.equal(onBreak.speed, 0);
  assert.equal(pushOutOfBlocks(world, onBreak.x, onBreak.z, 0.5, 0, 1.8), null);

  const walkingBack = evaluateCitizen(registry, citizen.id, sch.lunchStartMin + sch.lunchWalkMin + sch.lunchStayMin + sch.lunchWalkMin * 0.5);
  assert.equal(walkingBack.phase, 'walking-from-lunch');
  assert.equal(walkingBack.inVehicle, false);
  assert.equal(walkingBack.indoor, false);

  const backAtWork = evaluateCitizen(registry, citizen.id, sch.lunchStartMin + sch.lunchWalkMin * 2 + sch.lunchStayMin + 5);
  assert.equal(backAtWork.phase, 'at-work');
  assert.equal(backAtWork.indoor, true);
});

test('resolveClearPoint pushes points cleanly outside solid Malibu blocks', () => {
  const block = world.blocks.find((b) => b.height > 3 && b.kind === 'office');
  assert.ok(block);
  const resolved = resolveClearPoint(world, (block.minX + block.maxX) * 0.5, (block.minZ + block.maxZ) * 0.5, 0.6);
  assert.equal(pushOutOfBlocks(world, resolved.x, resolved.z, 0.5, 0, 1.8), null);
});

test('a longer commute never changes how many random draws a schedule uses', () => {
  for (let seed = 0; seed < 200; seed++) {
    const near = createRng(seed), far = createRng(seed);
    const short = pickCitizenSchedule(near, 4, 4, true, 120);
    const long = pickCitizenSchedule(far, 400, 400, true, 120);
    assert.equal(short.departMin, long.departMin);
    assert.equal(near.next(), far.next(), `seed ${seed} drew a different count`);
  }
});

test('people who work from home leave the car in the drive all week, hospital staff always go in', () => {
  const residents = registry.citizens.slice(0, registry.residents), home = residents.filter(({ schedule }) => schedule.offDayMask === 0x7f);
  assert.ok(Math.abs(home.length / residents.length - CITIZEN_SCHEDULE.homeWorkerShare) < 0.05, `${home.length} of ${residents.length}`);
  const staff = residents.filter(({ workRole }) => workRole !== 'street');
  assert.ok(staff.length > 0);
  assert.ok(staff.every((person) => !home.includes(person)));
  for (const { id, homeLotIndex } of home) for (let hour = 0; hour < 7 * 24; hour += 3) {
    assert.ok(isHomeLotCarParked(registry, homeLotIndex, hour * 60), `resident ${id} at hour ${hour}`);
    const now = evaluateCitizen(registry, id, hour * 60);
    assert.ok(now.indoor);
    if (now.phase === 'at-home') assert.equal(now.activityLabel, 'Working from home');
  }
});

test('a quarter of the driveways or more hold a car at any hour of a weekday', () => {
  const lots = [...registry.homePrimaryByLot.keys()].filter((lot) => world.houseLots[lot]?.berth);
  assert.ok(lots.length > 800);
  for (let hour = 0; hour < 24; hour++) {
    const parked = lots.filter((lot) => isHomeLotCarParked(registry, lot, hour * 60)).length;
    assert.ok(parked > lots.length * 0.25, `${parked} of ${lots.length} at ${hour}:00`);
  }
});
