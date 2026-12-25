import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CITIZEN_MANEUVER, isStillInSpace, waitsToLeave, waysOut, type LeavingCarView } from './citizen-maneuver.ts';
import { CITIZEN_SIM, createCitizenSimFromRegistry, stepCitizens, type MaterializedCitizen } from './citizen-sim.ts';
import { buildCitizenWorld, sampleRoutePose, type CitizenProfile } from './citizens.ts';
import { MALIBU } from './malibu.ts';
import { townCrossings } from './town.ts';
import { buildWorld } from './world.ts';

const world = buildWorld(MALIBU);
const registry = buildCitizenWorld(world);
const crossings = townCrossings(world);

function carOf(profile: CitizenProfile, change: Partial<MaterializedCitizen>): MaterializedCitizen {
  const { x, z, yaw } = profile.workPark;
  return {
    id: profile.id, profile, phase: 'leaving-work-parking', tripKind: 'commute', x, z, yaw, vx: 0, vz: 0, speed: 0,
    yawRate: 0, steer: 0, longAccel: 0, latAccel: 0, shoveTimer: 0, inVehicle: true, indoor: false, braking: false, wrecked: false,
    integrity: CITIZEN_SIM.vehicleMaxHp, routeId: profile.commuteRouteId, routeS: registry.routes[profile.commuteRouteId]?.totalMetres ?? 0,
    routeDirection: -1, transitionProgress: 0, doorOpened: false, workDoorCloseTimer: 0, blockedSeconds: 0, bypassOffset: 0,
    wreckAgeSeconds: 0, hornCooldown: 0, unobservedSeconds: 0, walking: false, stride: 0, energy: 95, stress: 8, aggression: 10,
    moodTag: 'calm', delayMinutes: 0, activityLabel: '', panicSeconds: 0, panicDirX: 0, panicDirZ: 0, panicDisplaced: false, ...change,
  };
}

function kerbSpaceWithTraffic() {
  for (const leaver of registry.citizens) {
    const { kind, roadX, roadZ, roadYaw } = leaver.workPark;
    if (kind !== 'curb' || roadX < 60 || roadX > 110 || Math.abs(roadZ - 122) > 1) continue;
    for (const driver of registry.citizens) {
      const route = registry.routes[driver.commuteRouteId];
      if (driver.id === leaver.id || !route) continue;
      for (let s = 60; s < route.totalMetres - 60; s++) {
        const { x, z, yaw } = sampleRoutePose(route, s, -1);
        if (Math.hypot(x - roadX, z - roadZ) < 0.9 && Math.cos(yaw - roadYaw) > 0.98) return { leaver, driver, route, s };
      }
    }
  }
  return null;
}

function townWith(...cars: MaterializedCitizen[]) {
  const sim = createCitizenSimFromRegistry(registry, crossings);
  sim.promoteAccumulator = -Infinity;
  for (const car of cars) {
    sim.active.set(car.id, car);
    sim.activeVehicleIds.add(car.id);
  }
  const { x, z, profile } = cars[0] ?? { x: 0, z: 0, profile: null };
  let ticks = 0;
  const step = () => stepCitizens(sim, world, (profile?.schedule.workEndMin ?? 0) + 3, ticks++ / 15, 1 / 15, [{ x, z: z + 20 }]);
  return { sim, step };
}

test('a car at the kerb lets a coming car pass without braking, and then drives off', () => {
  const place = kerbSpaceWithTraffic();
  assert.ok(place, 'a kerb space on Main Street with a route past it');
  const { leaver, driver, route, s } = place;
  const speed = 13, { x, z, yaw } = sampleRoutePose(route, s + 30, -1);
  const waiting = carOf(leaver, {});
  const coming = carOf(driver, { phase: 'driving-home', x, z, yaw, speed, vx: Math.sin(yaw) * speed, vz: Math.cos(yaw) * speed, routeS: s + 30 });
  const { step } = townWith(waiting, coming);
  const left = () => Math.hypot(waiting.x - leaver.workPark.x, waiting.z - leaver.workPark.z);
  let slowest = speed;
  while (coming.routeS > s - 5 && slowest > 0.5) {
    step();
    slowest = Math.min(slowest, coming.speed);
    if (coming.routeS > s) assert.ok(left() < 0.1, `pulled out ${(coming.routeS - s).toFixed(0)} m in front of a coming car`);
  }
  assert.ok(slowest > 9, `the coming car braked to ${slowest.toFixed(1)} m/s`);
  for (let i = 0; i < 15 * 20 && left() < 15; i++) step();
  assert.ok(left() >= 15, `the car at the kerb only moved ${left().toFixed(1)} m in 20 seconds`);
});

test('a car stays in its space for as long as another one stands next to it', () => {
  const place = kerbSpaceWithTraffic();
  assert.ok(place, 'a kerb space on Main Street with a route past it');
  const { leaver, driver, route, s } = place;
  const { x, z, yaw } = sampleRoutePose(route, s + 6, -1);
  const waiting = carOf(leaver, {});
  const { step, sim } = townWith(waiting, carOf(driver, { phase: 'driving-home', x, z, yaw, routeS: s + 6 }));
  sim.reservedIds.add(driver.id);
  for (let i = 0; i < 15 * 40; i++) step();
  assert.equal(waiting.phase, 'leaving-work-parking');
  assert.equal(waiting.transitionProgress, 0);
  assert.ok(Math.hypot(waiting.x - leaver.workPark.x, waiting.z - leaver.workPark.z) < 0.1);
  sim.reservedIds.clear();
  for (let i = 0; i < 15 * 20 && isStillInSpace(waiting); i++) step();
  assert.ok(!isStillInSpace(waiting), 'it leaves once the road is free');
});

test('a person crossing the road gets past a car that waits in its space', () => {
  const place = kerbSpaceWithTraffic();
  assert.ok(place, 'a kerb space on Main Street with a route past it');
  const { leaver, driver, route, s } = place;
  const person = registry.citizens.find(({ id }) => id !== leaver.id && id !== driver.id);
  assert.ok(person);
  const { x, z, roadX, roadZ, roadYaw } = leaver.workPark, kerb = Math.hypot(x - roadX, z - roadZ);
  const outX = (x - roadX) / kerb, outZ = (z - roadZ) / kerb, stop = sampleRoutePose(route, s + 9, -1);
  const lunchX = x + outX * 3 + Math.sin(roadYaw), lunchZ = z + outZ * 3 + Math.cos(roadYaw);
  const waiting = carOf(leaver, {});
  const walker = carOf({ ...person, lunchX, lunchZ }, {
    phase: 'walking-to-lunch', inVehicle: false, walking: true, routeId: null, doorOpened: true, x: x - outX * 2, z: z - outZ * 2,
  });
  const { step, sim } = townWith(waiting, carOf(driver, { phase: 'driving-home', x: stop.x, z: stop.z, yaw: stop.yaw, routeS: s + 9 }));
  sim.reservedIds.add(driver.id);
  sim.active.set(walker.id, walker);
  const left = () => Math.hypot(walker.x - lunchX, walker.z - lunchZ);
  for (let i = 0; i < 15 * 10 && left() > 1; i++) step();
  assert.ok(isStillInSpace(waiting), 'the car is still waiting');
  assert.ok(left() <= 1, `the person is stuck ${left().toFixed(1)} m away after 10 seconds`);
});

test('a car halfway out and the one that stopped right behind it do not lock each other in', () => {
  const place = kerbSpaceWithTraffic();
  assert.ok(place, 'a kerb space on Main Street with a route past it');
  const { leaver, driver, s } = place;
  const { roadX, roadZ, roadYaw, x, z } = leaver.workPark;
  const fx = Math.sin(roadYaw), fz = Math.cos(roadYaw), kerb = Math.hypot(x - roadX, z - roadZ);
  for (const [side, back] of [[1.1, 0.6], [1.1, 0.3], [1.4, 0.3], [1.4, 0]] as const) {
    const out = carOf(leaver, {
      x: roadX + fx * 4 + (x - roadX) * side / kerb, z: roadZ + fz * 4 + (z - roadZ) * side / kerb, yaw: roadYaw + 0.5, transitionProgress: 0.43,
    });
    const behind = carOf(driver, { phase: 'driving-home', x: roadX - fx * back, z: roadZ - fz * back, yaw: roadYaw, routeS: s + back });
    const before = [out, behind].map((car) => ({ car, x: car.x, z: car.z }));
    const { step } = townWith(out, behind);
    for (let i = 0; i < 15 * 20; i++) step();
    for (const { car, x: startX, z: startZ } of before) {
      const metres = Math.hypot(car.x - startX, car.z - startZ);
      assert.ok(metres > 15, `${side}/${back}: the car ${car === out ? 'pulling out' : 'behind'} moved ${metres.toFixed(1)} m in 20 seconds`);
    }
  }
});

test('only a car that is partly out of its space may go straight instead of turning', () => {
  const plan = { cmd: { steer: 0.5, throttle: 1, brake: 0, gear: 1 as const }, progress: 0.3, done: false, checkYaw: 0 };
  const steers = (change: Parameters<typeof waysOut>[1]) => waysOut(plan, change).map(({ cmd }) => cmd.steer);
  assert.deepEqual(steers({ phase: 'leaving-work-parking', transitionProgress: 0.3 }), [0.5, 0]);
  assert.deepEqual(steers({ phase: 'backing-out', transitionProgress: 0.3 }), [0.5, 0]);
  assert.deepEqual(steers({ phase: 'leaving-work-parking', transitionProgress: 0.1 }), [0.5]);
  assert.deepEqual(steers({ phase: 'parking-at-work', transitionProgress: 0.3 }), [0.5]);
});

test('neighbours who leave at the same time pull out one after the other', () => {
  const pair = registry.citizens.flatMap((a) => registry.citizens.filter((b) => b.id > a.id && a.workPark.kind === 'curb' && b.workPark.kind === 'curb'
    && a.workPark.yaw === b.workPark.yaw && Math.hypot(a.workPark.x - b.workPark.x, a.workPark.z - b.workPark.z) < 8).map((b) => [carOf(a, {}), carOf(b, {})] as const))[0];
  assert.ok(pair, 'two spaces next to each other');
  const { step } = townWith(...pair);
  const together = () => pair.filter((car) => !isStillInSpace(car)).length;
  step();
  assert.equal(together(), 1);
  for (let i = 0; i < 15 * 60 && together() < 2; i++) step();
  assert.equal(together(), 2, 'the second car also leaves');
  assert.ok(Math.hypot(pair[0].x - pair[1].x, pair[0].z - pair[1].z) >= CITIZEN_MANEUVER.leavingGap - 1);
});

test('a car waits for close and coming cars, not for parked, wrecked, waiting or passed ones', () => {
  const leaver = registry.citizens.find((c) => c.workPark.kind === 'curb');
  const other = registry.citizens.find((c) => c.id !== leaver?.id);
  assert.ok(leaver && other);
  const { x, z, roadYaw } = leaver.workPark, fx = Math.sin(roadYaw), fz = Math.cos(roadYaw);
  const waits = (metres: number, change: Partial<LeavingCarView>) =>
    waitsToLeave(carOf(leaver, {}), [carOf(other, { phase: 'driving-home', x: x + fx * metres, z: z + fz * metres, yaw: roadYaw, ...change })]);
  assert.equal(waits(-10, {}), true);
  assert.equal(waits(10, { speed: 13 }), true);
  assert.equal(waits(-40, { speed: 13 }), true);
  assert.equal(waits(-40, { speed: 5 }), false);
  assert.equal(waits(-60, { speed: 13 }), false);
  assert.equal(waits(40, { speed: 13 }), false);
  assert.equal(waits(40, { speed: 13, yaw: roadYaw + Math.PI }), false);
  assert.equal(waits(-10, { wrecked: true }), false);
  assert.equal(waits(-10, { inVehicle: false }), false);
  assert.equal(waits(-10, { phase: 'leaving-work-parking' }), false);
  assert.equal(waits(-10, { phase: 'leaving-work-parking', transitionProgress: 0.1 }), true);
  assert.equal(waitsToLeave(carOf(leaver, { transitionProgress: 0.1 }), [carOf(other, { phase: 'driving-home', x, z })]), false);
});
