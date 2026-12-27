import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeCitizenTuple } from '../../../sim/world/citizen-sync.ts';
import { evaluateCitizen, isWorkDay } from '../../../sim/world/citizens.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { townCrossings } from '../../../sim/world/town.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { buildCitizenActivity, selectNearestCitizenHud, type CitizenTrafficCar } from './citizen-activity.ts';
import { buildTownActivity } from './town-activity.ts';

test('selectNearestCitizenHud picks closest citizen inside inspect radius and returns null outside', () => {
  const candidates = [
    { name: 'Maya Vega', activity: 'Driving home from work', moodTag: 'aggressive' as const, energy: 55, stress: 70, aggression: 76, delayMinutes: 120, x: 10, z: 0 },
    { name: 'Liam Chen', activity: 'Heading to car', moodTag: 'calm' as const, energy: 94, stress: 10, aggression: 12, delayMinutes: 0, x: 5, z: 0 },
  ];
  const near = selectNearestCitizenHud(candidates, 0, 0, 22);
  assert.ok(near);
  assert.equal(near.name, 'Liam Chen');
  assert.equal(selectNearestCitizenHud(candidates, 100, 100, 22), null);
});

test('citizen activity emits seated drivers, street walkers, nearby indoor citizens, and unified traffic snapshots', () => {
  const world = buildWorld(MALIBU);
  const activity = buildCitizenActivity(world, async () => {});
  activity.setOnline(true);
  const driverTuple = encodeCitizenTuple({
    id: 1, phase: 'driving-to-work', x: 10, z: 12, yaw: 0, speed: 12,
    paint: 0x2b4468, moodTag: 'calm', energy: 90, stress: 10, aggression: 12,
    inVehicle: true, braking: false, wrecked: false, walking: false, delayMinutes: 0,
  });
  const lunchTuple = encodeCitizenTuple({
    id: 2, phase: 'walking-to-lunch', x: 18, z: 14, yaw: 1, speed: 1.5,
    paint: 0x1c1e21, moodTag: 'calm', energy: 85, stress: 12, aggression: 14,
    inVehicle: false, braking: false, wrecked: false, walking: true, delayMinutes: 0,
  });
  const indoorTuple = encodeCitizenTuple({
    id: 3, phase: 'at-work', x: 30, z: 30, yaw: 0, speed: 0,
    paint: 0xe9e8e3, moodTag: 'calm', energy: 85, stress: 12, aggression: 14,
    inVehicle: false, braking: false, wrecked: false, walking: false, delayMinutes: 0,
  });
  const sleepingTuple = encodeCitizenTuple({
    id: 4, phase: 'sleeping', x: 15, z: 15, yaw: 0, speed: 0,
    paint: 0xe9e8e3, moodTag: 'calm', energy: 85, stress: 12, aggression: 14,
    inVehicle: false, braking: false, wrecked: false, walking: false, delayMinutes: 0,
  });
  activity.applyServerSnapshot(740, [driverTuple, lunchTuple, indoorTuple, sleepingTuple], 10);

  const offered: { style: string; key: number; y: number }[] = [];
  activity.offerWalkers((pose, _seed, style, key) => {
    offered.push({ style, key, y: pose.y });
  }, 100, 10, 12);

  assert.equal(offered.filter((o) => o.style === 'driver').length, 1);
  assert.equal(offered.filter((o) => o.style !== 'driver').length, 2);
  assert.equal(offered.length, 3);
  const indoorOffered = offered.find((o) => o.key === 103);
  assert.ok(indoorOffered, 'nearby indoor worker must render with stable citizen id key');
  assert.equal(indoorOffered.style, activity.sim.registry.citizens[3]?.workRole);
  assert.ok(!offered.some((o) => o.key === 104), 'sleeping resident stays hidden');

  const traffic: CitizenTrafficCar[] = [];
  activity.collectTraffic(traffic);
  assert.equal(traffic.length, 1);
  assert.equal(traffic[0]?.speed, 12);

  const hits = activity.checkFootHits([
    { id: 9, x: 10, y: 0, z: 13.5, height: 1.7 },
    { id: 10, x: 10.3, y: 0, z: 13.8, height: 1.7 },
  ]);
  assert.equal(hits.length, 2);
  assert.equal(hits[0]?.speed, hits[1]?.speed);

  const hudAtIndoor = activity.nearestHudInfo(30, 30);
  assert.equal(hudAtIndoor?.activity, 'At work');
  assert.equal(activity.checkPlayerBump(30, 30, 8, 740), null);

  activity.dispose();
});

test('remote traffic dead-reckoning moves at steady speed across 100 ms snapshot intervals without sawtooth stutter', () => {
  const world = buildWorld(MALIBU);
  const activity = buildCitizenActivity(world, async () => {});
  activity.setOnline(true);
  const speed = 13.5;
  const makeSnap = (tSec: number) => encodeCitizenTuple({
    id: 9, phase: 'driving-to-work', x: 0, z: speed * tSec, yaw: 0, speed,
    paint: 0x2b4468, moodTag: 'calm', energy: 90, stress: 10, aggression: 12,
    inVehicle: true, braking: false, wrecked: false, walking: false, delayMinutes: 0,
  });

  activity.applyServerSnapshot(500, [makeSnap(0)], 0);
  let lastZ = 0;
  const frameSteps: number[] = [];
  const dt = 1 / 60;
  for (let frame = 1; frame <= 36; frame++) {
    const t = frame * dt;
    if (frame % 6 === 0) activity.applyServerSnapshot(500 + t, [makeSnap(t)], t);
    activity.step(500 + t, t, dt, 0, speed * t, [], 60);
    const traffic: CitizenTrafficCar[] = [];
    activity.collectTraffic(traffic);
    const curZ = traffic[0]?.z ?? 0;
    if (frame > 6) frameSteps.push(curZ - lastZ);
    lastZ = curZ;
  }
  const minStep = Math.min(...frameSteps);
  const maxStep = Math.max(...frameSteps);
  const expected = speed * dt;
  assert.ok(minStep > expected * 0.72, `expected steady forward progress without stall, minStep=${minStep.toFixed(4)} vs ${expected.toFixed(4)}`);
  assert.ok(maxStep < expected * 1.28, `expected no lurching spike on snapshot arrival, maxStep=${maxStep.toFixed(4)} vs ${expected.toFixed(4)}`);
  activity.dispose();
});

test('mild vehicle impacts do not damage citizen cars and newly wrecked cars spawn an evicted driver on foot', () => {
  const world = buildWorld(MALIBU);
  const activity = buildCitizenActivity(world, async () => {});
  activity.setOnline(true);
  const intact = encodeCitizenTuple({
    id: 14, phase: 'driving-to-work', x: 20, z: 20, yaw: 0, speed: 10,
    paint: 0x2b4468, moodTag: 'calm', energy: 90, stress: 10, aggression: 12,
    inVehicle: true, braking: false, wrecked: false, walking: false, delayMinutes: 0,
  });
  activity.applyServerSnapshot(500, [intact], 1);

  const colliders: { readonly id: number; x: number; z: number; yaw: number; vx: number; vz: number; speed: number; wrecked: boolean }[] = [];
  activity.collectColliders(colliders);
  assert.equal(colliders.length, 1);
  assert.equal(colliders[0]?.id, 14);

  const mild = activity.handleVehicleImpact(14, 6, 500);
  assert.ok(mild);
  assert.equal(mild.damage, 0);

  const wreckedSnap = encodeCitizenTuple({
    id: 14, phase: 'driving-to-work', x: 20, z: 20, yaw: 0, speed: 0,
    paint: 0x2b4468, moodTag: 'aggressive', energy: 70, stress: 55, aggression: 60,
    inVehicle: true, braking: true, wrecked: true, walking: false, delayMinutes: 95,
  });
  activity.applyServerSnapshot(501, [wreckedSnap], 2);
  activity.step(501, 2.5, 0.5, 20, 20, [], 60);

  const offered: { style: string }[] = [];
  activity.offerWalkers((_pose, _seed, style) => offered.push({ style }), 100, 20, 20);
  assert.equal(offered.filter((o) => o.style === 'driver').length, 0);
  assert.equal(offered.filter((o) => o.style === 'street').length, 1, 'wrecked car must spawn an evicted driver walking away');
  activity.dispose();
});

test('buildTownActivity drops legacy crosswalk pedestrians and CitizenActivity collects active walkers', () => {
  const world = buildWorld(MALIBU);
  const crossings = townCrossings(world);
  const town = buildTownActivity(world, crossings, async () => {}, 0, {
    ambientSedans: false,
  });
  assert.equal('pedestrians' in town, false);
  town.dispose();

  const activity = buildCitizenActivity(world, async () => {});
  activity.setOnline(true);
  const walkerSnap = encodeCitizenTuple({
    id: 21, phase: 'walking-to-work', x: 42, z: 88, yaw: 0, speed: 1.4,
    paint: 0x3b4d6b, moodTag: 'calm', energy: 80, stress: 10, aggression: 5,
    inVehicle: false, braking: false, wrecked: false, walking: true, delayMinutes: 0,
  });
  const driverSnap = encodeCitizenTuple({
    id: 22, phase: 'driving-to-work', x: 50, z: 90, yaw: 0, speed: 12,
    paint: 0x3b4d6b, moodTag: 'calm', energy: 80, stress: 10, aggression: 5,
    inVehicle: true, braking: false, wrecked: false, walking: false, delayMinutes: 0,
  });
  const indoorSnap = encodeCitizenTuple({
    id: 23, phase: 'at-work', x: 60, z: 95, yaw: 0, speed: 0,
    paint: 0x3b4d6b, moodTag: 'calm', energy: 80, stress: 10, aggression: 5,
    inVehicle: false, braking: false, wrecked: false, walking: false, delayMinutes: 0,
  });
  activity.applyServerSnapshot(500, [walkerSnap, driverSnap, indoorSnap], 1);
  const out: { x: number; z: number }[] = [];
  activity.collectWalkers(out);
  assert.equal(out.length, 1);
  assert.ok(Math.abs((out[0]?.x ?? 0) - 42) < 0.25 && Math.abs((out[0]?.z ?? 0) - 88) < 0.25);
  activity.dispose();
});

test('parked commuter cars register solid nearby colliders without duplicating active drivers', () => {
  const world = buildWorld(MALIBU);
  const activity = buildCitizenActivity(world, async () => {});
  const worker = activity.sim.registry.citizens[0];
  assert.ok(worker);
  const workMin = worker.schedule.departMin + worker.commuteDurationMin + 45;
  activity.step(workMin, 100, 0.25, worker.workPark.x, worker.workPark.z, [], 60);

  const colliders: { readonly id: number; x: number; z: number; yaw: number; vx: number; vz: number; speed: number; wrecked: boolean }[] = [];
  activity.collectColliders(colliders);
  const workerColliders = colliders.filter((c) => c.id === worker.id);
  assert.equal(workerColliders.length, 1, 'parked car must register exactly one collider without duplicating');
  assert.equal(workerColliders[0]?.speed, 0);
  activity.dispose();
});

test('shooting living-city walkers deals damage, triggers flinch and knockdown, and shooting parked cars damages them', () => {
  const world = buildWorld(MALIBU);
  const activity = buildCitizenActivity(world, async () => {});
  const worker = activity.sim.registry.citizens[0];
  assert.ok(worker);
  const workMin = worker.schedule.departMin + worker.commuteDurationMin + 45;
  activity.step(workMin, 100, 0.25, worker.workPark.x, worker.workPark.z, [], 60);

  const parkHit = activity.shootCitizenVehicle(
    { x: worker.workPark.x - 6, y: 0.7, z: worker.workPark.z },
    { x: 1, y: 0, z: 0 },
    20,
    50,
    workMin,
  );
  assert.ok(parkHit);
  assert.equal(parkHit.parked, true);
  assert.equal(parkHit.destroyed, false);

  activity.setOnline(true);
  const walkerSnap = encodeCitizenTuple({
    id: 44, phase: 'walking-to-work', x: 30, z: 40, yaw: 0, speed: 1.4,
    paint: 0x3b4d6b, moodTag: 'calm', energy: 80, stress: 10, aggression: 5,
    inVehicle: false, braking: false, wrecked: false, walking: true, delayMinutes: 0,
  });
  activity.applyServerSnapshot(500, [walkerSnap], 1);

  const bodyHit = activity.shootCitizenWalker(
    { x: 24, y: 1.0, z: 40 },
    { x: 1, y: 0, z: 0 },
    20,
    24,
    500,
  );
  assert.ok(bodyHit);
  assert.equal(bodyHit.citizenId, 44);
  assert.equal(bodyHit.headshot, false);
  assert.equal(bodyHit.killed, false);

  const headHit = activity.shootCitizenWalker(
    { x: 24, y: 1.68, z: 40 },
    { x: 1, y: 0, z: 0 },
    20,
    90,
    500,
  );
  assert.ok(headHit);
  assert.equal(headHit.headshot, true);
  assert.equal(headHit.killed, true);

  const offered: { fallen?: number; flinch?: number }[] = [];
  activity.offerWalkers((pose) => offered.push({ fallen: pose.fallen, flinch: pose.flinch }), 0, 30, 40);
  assert.ok(offered.length >= 1);
  assert.ok((offered[0]?.flinch ?? 0) > 0);
  activity.dispose();
});

test('hijacking a citizen car hides it from colliders and spawns an evicted driver when occupied', () => {
  const world = buildWorld(MALIBU);
  const activity = buildCitizenActivity(world, async () => {});
  activity.setOnline(true);
  const driverSnap = encodeCitizenTuple({
    id: 55, phase: 'driving-to-work', x: 12, z: 24, yaw: 0, speed: 4,
    paint: 0x2b4468, moodTag: 'calm', energy: 80, stress: 10, aggression: 5,
    inVehicle: true, braking: false, wrecked: false, walking: false, delayMinutes: 0,
  });
  activity.applyServerSnapshot(500, [driverSnap], 1);

  const before: { readonly id: number; x: number; z: number; yaw: number; vx: number; vz: number; speed: number; wrecked: boolean }[] = [];
  activity.collectColliders(before);
  assert.ok(before.some((c) => c.id === 55));

  activity.hijackVehicle(55, 12, 24, 0, true, 500);
  const after: { readonly id: number; x: number; z: number; yaw: number; vx: number; vz: number; speed: number; wrecked: boolean }[] = [];
  activity.collectColliders(after);
  assert.equal(after.some((c) => c.id === 55), false);

  const offered: { style: string }[] = [];
  activity.offerWalkers((_pose, _seed, style) => offered.push({ style }), 0, 12, 24);
  assert.equal(offered.filter((o) => o.style === 'driver').length, 0);
  assert.equal(offered.filter((o) => o.style === 'street').length, 1);

  activity.applyServerSnapshot(500.05, [driverSnap], 1.1);
  const afterSnap: { style: string; x: number; z: number }[] = [];
  activity.offerWalkers((pose, _seed, style) => afterSnap.push({ style, x: pose.x, z: pose.z }), 0, 12, 24);
  assert.equal(afterSnap.filter((o) => o.style === 'street').length, 1, 'online hijacked evicted driver must persist across !wrecked snapshots');

  const startX = afterSnap[0]?.x ?? 12;
  const startZ = afterSnap[0]?.z ?? 24;
  for (let i = 0; i < 40; i++) {
    activity.step(500.1 + i * 0.01, 1.2 + i * 0.1, 0.1, startX, startZ, [], 60);
  }
  const walked: { x: number; z: number }[] = [];
  activity.offerWalkers((pose) => walked.push({ x: pose.x, z: pose.z }), 0, startX, startZ);
  assert.ok(walked[0] && Math.hypot(walked[0].x - startX, walked[0].z - startZ) > 1.5, 'evicted driver must walk toward sidewalk instead of freezing');

  const struck = activity.bumpWalkers(walked[0].x, walked[0].z, 0, 28, 0, 28, 501);
  assert.equal(struck?.citizenId, 55);
  assert.equal(struck?.fatal, 1);
  assert.equal(activity.sim.deceased.get(55), 'none');
  activity.setOnline(false, true);
  const commuter = activity.sim.registry.citizens.find((c) => c.id >= 2 && isWorkDay(c.schedule, 0));
  assert.ok(commuter);
  const driveMin = commuter.schedule.departMin + commuter.commuteDurationMin * 0.5;
  const onTheRoad = evaluateCitizen(activity.sim.registry, commuter.id, driveMin);
  assert.ok(onTheRoad.inVehicle);
  activity.step(driveMin, 50, 0.25, onTheRoad.x + 40, onTheRoad.z, [], 60);
  const activeDriver = [...activity.sim.active.values()].find((a) => a.inVehicle);
  assert.ok(activeDriver);
  const beforePush = activeDriver.vx;
  assert.ok(activity.applyRemoteImpulse(activeDriver.id, beforePush > 0 ? -2 : 2, 0, 0));
  assert.notEqual(activeDriver.vx, beforePush);
  activity.hijackVehicle(activeDriver.id, activeDriver.x, activeDriver.z, activeDriver.yaw, true, driveMin, true);
  assert.equal(activity.sim.active.has(activeDriver.id), false, 'a locally simulated hijack removes the driver from traffic');
  activity.dispose();
});

test('panicWalkersNear scatters nearby offline and online walkers away from gunfire and resumes without snapping', () => {
  const world = buildWorld(MALIBU);
  const activity = buildCitizenActivity(world, async () => {});
  const walkerProfile = activity.sim.registry.citizens[0];
  assert.ok(walkerProfile);
  const walkMin = walkerProfile.schedule.departMin + walkerProfile.commuteDurationMin + 1;
  activity.step(walkMin, 10, 0.25, walkerProfile.workPark.x, walkerProfile.workPark.z, [], 60);
  const outdoor = [...activity.sim.active.values()].find((a) => !a.inVehicle && !a.indoor && a.phase !== 'sleeping');
  assert.ok(outdoor);
  const startX = outdoor.x;
  const startZ = outdoor.z;
  const threatX = startX - 5;
  const threatZ = startZ;

  const startled = activity.panicWalkersNear(threatX, threatZ, 28);
  assert.ok(startled >= 1);
  assert.ok(outdoor.panicSeconds > 0);
  assert.equal(outdoor.activityLabel, 'Fleeing gunfire');
  const stressAfterStartle = outdoor.stress;
  assert.ok(stressAfterStartle > 15);

  for (let i = 0; i < 60; i++) {
    activity.step(walkMin + i * 0.001, 10 + (i + 1) / 30, 1 / 30, outdoor.x, outdoor.z, [], 60);
  }
  const distAfterFlee = Math.hypot(outdoor.x - threatX, outdoor.z - threatZ);
  assert.ok(distAfterFlee > 6.5, `panicking walker should flee away from threat, got ${distAfterFlee}`);

  outdoor.panicSeconds = 0.02;
  const beforeEndX = outdoor.x;
  const beforeEndZ = outdoor.z;
  activity.step(walkMin + 0.1, 15, 0.05, outdoor.x, outdoor.z, [], 60);
  activity.step(walkMin + 0.11, 15.05, 0.05, outdoor.x, outdoor.z, [], 60);
  const resumeJump = Math.hypot(outdoor.x - beforeEndX, outdoor.z - beforeEndZ);
  assert.ok(resumeJump < 1.5, `walker should not snap back after panic expires, jumped ${resumeJump}m`);

  activity.setOnline(true);
  const snap = encodeCitizenTuple({
    id: 88, phase: 'walking-to-work', x: 50, z: 60, yaw: 0, speed: 1.4,
    paint: 0x3b4d6b, moodTag: 'calm', energy: 85, stress: 10, aggression: 8,
    inVehicle: false, braking: false, wrecked: false, walking: true, delayMinutes: 0,
  });
  activity.applyServerSnapshot(500, [snap], 20);
  const remoteScared = activity.panicWalkersNear(44, 60, 28);
  assert.equal(remoteScared, 1);
  for (let i = 0; i < 30; i++) {
    activity.step(500, 20 + (i + 1) / 30, 1 / 30, 50, 60, [], 60);
  }
  const outWalkers: { x: number; z: number }[] = [];
  activity.collectWalkers(outWalkers);
  assert.equal(outWalkers.length, 1);
  const fledX = outWalkers[0]?.x ?? 50;
  const fledZ = outWalkers[0]?.z ?? 60;
  assert.ok(Math.hypot(fledX - 44, fledZ - 60) > 7.5);

  activity.applyServerSnapshot(500.5, [snap], 21.1);
  const hud = activity.nearestHudInfo(fledX, fledZ);
  assert.ok(hud && hud.stress >= 30, 'remote panic stress bonus must survive server snapshots');

  for (let i = 0; i < 220; i++) {
    activity.step(500.5, 21.1 + (i + 1) / 30, 1 / 30, fledX, fledZ, [], 60);
    if (i % 15 === 0) activity.applyServerSnapshot(500.5, [snap], 21.1 + (i + 1) / 30);
  }
  const postExpire: { x: number; z: number }[] = [];
  activity.collectWalkers(postExpire);
  const afterExpireX = postExpire[0]?.x ?? 50;
  const afterExpireZ = postExpire[0]?.z ?? 60;
  activity.step(500.6, 28.6, 0.05, afterExpireX, afterExpireZ, [], 60);
  const nextStep: { x: number; z: number }[] = [];
  activity.collectWalkers(nextStep);
  const remoteStepJump = Math.hypot((nextStep[0]?.x ?? 50) - afterExpireX, (nextStep[0]?.z ?? 60) - afterExpireZ);
  assert.ok(remoteStepJump < 1.0, `remote walker should not snap back after panic expires, jumped ${remoteStepJump}m`);
  activity.dispose();
});

test('a displaced driveway car replaces its static twin and keeps its sideways velocity', () => {
  const world = buildWorld(MALIBU);
  const activity = buildCitizenActivity(world, async () => {});
  activity.setOnline(true);
  const index = world.houseLots.findIndex(l => l.car);
  const car = world.houseLots[index]?.car;
  assert.ok(car);
  const id = -1000 - index;
  activity.applyServerSnapshot(120, [], 0, 0, [[id, car.x + 3, car.z, car.yaw, 4, 0]]);
  activity.step(120, 0.05, 0.05, car.x, car.z, []);
  assert.equal(activity.isLotCarParked(index), false);
  const colliders: import('../../../sim/citizen-contacts.ts').CitizenVehicleCollider[] = [];
  activity.collectColliders(colliders);
  const matching = colliders.filter(c => c.id === id);
  assert.equal(matching.length, 1);
  assert.equal(matching[0]?.x, car.x + 3);
  assert.equal(matching[0]?.vx, 4);
  activity.dispose();
});

test('a receipt acknowledges damage without interrupting the local shove', () => {
  const world = buildWorld(MALIBU);
  const activity = buildCitizenActivity(world, async () => {});
  activity.setOnline(true);
  const row = encodeCitizenTuple({
    id: 55, phase: 'driving-to-work', x: -66, z: 117, yaw: 0, speed: 14, paint: 0,
    moodTag: 'calm', energy: 80, stress: 10, aggression: 5,
    inVehicle: true, braking: false, wrecked: false, walking: false, delayMinutes: 0,
  });
  activity.applyServerSnapshot(500, [row], 0);
  const report = activity.handleVehicleImpact(55, 24, 500, {
    citizenId: 55, vehicleId: 1, closingSpeed: 24, npcDvx: 0, npcDvz: 3, npcDyawRate: 0,
    x: -66, z: 117, pushX: 0, pushZ: 0, hitNx: 0, hitNz: 1, forceB: 2, bias: 0,
  });
  assert.ok(report?.hit && report.damage > 0);
  const cars: import('../../../sim/citizen-contacts.ts').CitizenVehicleCollider[] = [];
  activity.collectColliders(cars);
  assert.ok(Math.abs((cars.find(c => c.id === 55)?.vz ?? 0) - 11.4) < 0.01);
  activity.applyServerSnapshot(500, [row], 0.2, 200, [], [[55, report.hit]]);
  const view = Object.assign(() => ({ x: -66, z: 117, yaw: 0, speed: 0, steer: 0 }), { buffered: true });
  activity.step(500, 0.21, 0.05, -66, 117, [], 60, view);
  activity.collectColliders(cars);
  assert.ok((cars.find(c => c.id === 55)?.z ?? 0) > 117.3);
  activity.dispose();
});

test('online cars survive a missing update and a pause in updates, and go once the server really drops them', () => {
  const activity = buildCitizenActivity(buildWorld(MALIBU), async () => {});
  activity.setOnline(true);
  const car = (id: number, x: number): readonly number[] => encodeCitizenTuple({
    id, phase: 'driving-to-work', x, z: 12, yaw: 0, speed: 0, paint: 0x2b4468, moodTag: 'calm', energy: 90, stress: 10, aggression: 12,
    inVehicle: true, braking: false, wrecked: false, walking: false, delayMinutes: 0,
  });
  const places = (): number[] => {
    const cars: CitizenTrafficCar[] = [];
    activity.collectTraffic(cars);
    return cars.map((c) => Math.round(c.x)).sort((a, b) => a - b);
  };
  const step = (from: number, to: number): void => {
    for (let at = from; at < to; at += 0.1) activity.step(740, at, 0.1, 10, 12, []);
  };
  activity.applyServerSnapshot(740, [car(1, 10), car(2, 30)], 10);
  step(10, 10.1);
  assert.deepEqual(places(), [10, 30]);
  activity.applyServerSnapshot(740, [car(1, 10)], 10.1);
  step(10.1, 10.2);
  assert.deepEqual(places(), [10, 30], 'a car missing from one update stays');
  activity.applyServerSnapshot(740, [car(1, 10), car(2, 30)], 10.2);
  step(10.2, 20);
  assert.deepEqual(places(), [10, 30], 'cars stay while no updates arrive');
  activity.applyServerSnapshot(740, [car(1, 10)], 20);
  step(20, 20.1);
  assert.deepEqual(places(), [10], 'a car the server dropped goes');
  activity.dispose();
});
