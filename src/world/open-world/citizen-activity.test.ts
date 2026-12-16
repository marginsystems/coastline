import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeCitizenTuple } from '../../../sim/world/citizen-sync.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { buildCitizenActivity, selectNearestCitizenHud, type CitizenTrafficCar } from './citizen-activity.ts';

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

test('citizen activity emits seated drivers for moving cars, street walkers for lunch breaks, and unified traffic snapshots', () => {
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
  activity.applyServerSnapshot(740, [driverTuple, lunchTuple, indoorTuple], 10);

  const offered: { style: string; key: number }[] = [];
  activity.offerWalkers((_pose, _seed, style, key) => {
    offered.push({ style, key });
  }, 100, 10, 12);

  assert.equal(offered.filter((o) => o.style === 'driver').length, 1);
  assert.equal(offered.filter((o) => o.style === 'street').length, 1);
  assert.equal(offered.length, 2);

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
  assert.equal(hudAtIndoor?.activity === 'At work', false);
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
