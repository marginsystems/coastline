import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrivalOf, carLocationForPhase, collectParkedDestinationCars, type ParkedDestinationCar } from './citizen-steps.ts';
import { buildCitizenWorld, evaluateCitizen } from './citizens.ts';
import { MALIBU } from './malibu.ts';
import { buildWorld } from './world.ts';

const world = buildWorld(MALIBU);
const registry = buildCitizenWorld(world);

test('carLocationForPhase maintains strict 1-car location partitioning across all phases', () => {
  assert.equal(carLocationForPhase('at-home', false, false), 'home');
  assert.equal(carLocationForPhase('driving-to-work', true, false), 'driving');
  assert.equal(carLocationForPhase('parking-at-work', true, false), 'driving');
  assert.equal(carLocationForPhase('walking-to-work', false, false), 'work-park');
  assert.equal(carLocationForPhase('at-work', false, false), 'work-park');
  assert.equal(carLocationForPhase('at-lunch', false, false), 'work-park');
  assert.equal(carLocationForPhase('at-leisure', false, false), 'leisure-park');
  assert.equal(carLocationForPhase('driving-to-work', true, true), 'none');
});

test('collectParkedDestinationCars shows work-parked car while citizen is at work and hides it once driving', () => {
  const citizen = registry.citizens[0];
  assert.ok(citizen);
  const workMin = citizen.schedule.departMin + citizen.commuteDurationMin + 45;
  const st = evaluateCitizen(registry, citizen.id, workMin);
  assert.equal(st.phase, 'at-work');
  assert.equal(st.carLocation, 'work-park');

  const parked: ParkedDestinationCar[] = [];
  collectParkedDestinationCars(
    registry,
    citizen.workPark.x,
    citizen.workPark.z,
    180,
    workMin,
    new Set(),
    new Map(),
    undefined,
    parked,
  );
  assert.ok(parked.some((p) => p.citizenId === citizen.id), 'expected parked car visible in work stall');

  const hiddenWhenDriving: ParkedDestinationCar[] = [];
  collectParkedDestinationCars(
    registry,
    citizen.workPark.x,
    citizen.workPark.z,
    180,
    workMin,
    new Set([citizen.id]),
    new Map(),
    undefined,
    hiddenWhenDriving,
  );
  assert.ok(!hiddenWhenDriving.some((p) => p.citizenId === citizen.id), 'parked car must vanish once citizen drives away');
});

test('arrivalOf names where each walk ends, so early arrivals wait there', () => {
  assert.equal(arrivalOf('walking-to-lunch'), 'at-lunch');
  assert.equal(arrivalOf('walking-from-lunch'), 'at-work');
  assert.equal(arrivalOf('walking-to-work'), 'at-work');
  assert.equal(arrivalOf('walking-to-leisure'), 'at-leisure');
  assert.equal(arrivalOf('walking-home'), 'at-home');
  assert.equal(arrivalOf('walking-to-car'), null);
  assert.equal(arrivalOf('driving-home'), null);
});
