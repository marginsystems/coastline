import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildCitizenWorld } from '../../../sim/world/citizens.ts';
import { EJECTED_WALKER_KEY } from './coastal-people.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { CITIZEN_REACH, createCitizenOffers, type OfferedCitizen } from './citizen-offers.ts';
import type { CitizenWalkerFall } from './citizen-vehicle-state.ts';
import type { CoastalPose } from './coastal-people.ts';

const world = buildWorld(MALIBU);
const registry = buildCitizenWorld(world);

function setup() {
  const falls = new Map<number, CitizenWalkerFall>(), taken = new Set<number>();
  const offers = createCitizenOffers(world.map, {
    registry, falls, flinches: new Map(), taken, groundY: () => 0.16, hasVehicle: () => true, dogOf: () => null,
    vehicleRig: () => ({ y: 0.3, pitch: 0.08, roll: -0.09 }),
  });
  const collect = (citizens: OfferedCitizen[], evicted: Parameters<typeof offers.offer>[5] = []) => {
    const seen: { pose: CoastalPose; seed: number; style: string; key: number }[] = [];
    offers.offer((pose, seed, style, key) => seen.push({ pose: { ...pose }, seed, style, key }), 10, 0, 0, citizens, evicted);
    return seen;
  };
  return { offers, falls, taken, collect };
}

const citizen = (id: number, more: Partial<OfferedCitizen> = {}): OfferedCitizen => ({
  id, phase: 'at-leisure', x: 4, z: 5, yaw: 1, stride: 2, walking: true, inVehicle: false, wrecked: false, ...more,
});

test('a citizen looks the same on foot, at the wheel and after losing the car', () => {
  const { offers, collect } = setup();
  const evicted = [{
    id: 3, seed: registry.citizens[3]?.seed ?? 0, x: 1, z: 1, yaw: 0, stride: 0, age: 0, walking: false, panicSeconds: 0, panicDirX: 0, panicDirZ: 0,
    sidewalkX: 0, sidewalkZ: 0, sidewalkTx: 0, sidewalkTz: 1, reachedSidewalk: false, stalledSeconds: 0,
  }];
  const [walker, driver, loser] = collect([citizen(3), citizen(3, { inVehicle: true, phase: 'driving-home' })], evicted);
  assert.ok(walker && driver && loser);
  assert.equal(walker.style, 'street');
  assert.equal(driver.style, 'driver');
  assert.equal(driver.pose.y, 0.3);
  assert.equal(driver.pose.vehicleKind, 'sedan');
  assert.equal(driver.pose.pitch, 0.08);
  assert.equal(driver.pose.roll, -0.09);
  assert.equal(loser.pose.vehicleKind, undefined);
  assert.equal(loser.pose.pitch, 0);
  assert.equal(loser.pose.roll, 0);
  for (const seen of [walker, driver, loser]) {
    assert.equal(seen.pose.look, offers.looks[3]);
    assert.equal(seen.seed, registry.citizens[3]?.seed);
  }
  assert.deepEqual(offers.identify(3), { seed: registry.citizens[3]?.seed, look: offers.looks[3] });
  assert.equal(offers.identify(-1), null);
  assert.equal(loser.key, 10 + registry.citizens.length + 3);
  assert.ok(loser.key < EJECTED_WALKER_KEY - registry.citizens.length);
});

test('a fallen walker lies where they fell and the next citizen stands clean', () => {
  const { falls, collect } = setup();
  falls.set(1, { id: 1, x: 7, z: 8, y: 0.2, vx: 1, vz: 0, vy: 0, yaw: 0, spin: 1, down: 1, duration: 2, grace: 3 });
  const [down, next] = collect([citizen(1), citizen(2, { inVehicle: true, phase: 'driving-home' })]);
  assert.ok(down && next);
  assert.equal(down.pose.x, 7);
  assert.ok((down.pose.fallen ?? 0) > 0 && down.pose.fall);
  assert.equal(next.pose.fall, undefined);
  assert.equal(next.pose.fallen, 0);
});

test('sleeping, taken and distant citizens are not offered', () => {
  const { taken, collect } = setup();
  taken.add(5);
  assert.equal(collect([
    citizen(4, { phase: 'sleeping' }),
    citizen(5, { inVehicle: true, phase: 'driving-home' }),
    citizen(6, { x: CITIZEN_REACH.walker + 1 }),
    citizen(7, { phase: 'at-work', x: CITIZEN_REACH.indoor + 1 }),
  ]).length, 0);
});

test('scrubs at work come without street accessories', () => {
  const { collect } = setup();
  const nurse = registry.citizens.find((profile) => profile.workRole === 'nurse');
  assert.ok(nurse);
  const [seen] = collect([citizen(nurse.id, { phase: 'at-work' })]);
  assert.equal(seen?.style, 'nurse');
  assert.equal(seen?.pose.accessory, null);
});
