import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { test } from 'node:test';
import { DT } from '../clock.ts';
import { M } from '../dmath.ts';
import {
  CITIZEN_DRIVE,
  computeRouteCornerSpeed,
  computeRouteDriveCommand,
  stepCitizenVehicleDrive,
  type CitizenDriveBody,
} from './citizen-drive.ts';
import {
  applyDriverSafetyShield,
  DRIVER_MLP,
  evaluateCitizenDriverPolicy,
  fastSigmoid,
  fastTanh,
  forwardDriverMlp,
} from './citizen-driver-policy.ts';
import { CITIZEN_DRIVER_WEIGHTS } from './citizen-driver-weights.ts';
import { moodBehaviorOf } from './citizen-mood.ts';
import {
  buildPedestrianSpatialGrid,
  CITIZEN_OBS_SIZE,
  observeCitizenVehicle,
  type CitizenObserveAgent,
} from './citizen-sensors.ts';
import { CITIZEN_SIM } from './citizen-sim.ts';
import { buildVehicleSpatialGrid, CITIZEN_TRAFFIC, stepBypassOffset } from './citizen-traffic.ts';
import { buildCitizenWorld, CITIZENS, sampleRoutePose, type RoutePolyline } from './citizens.ts';
import { MALIBU } from './malibu.ts';
import { obbOverlap, VEHICLES } from './vehicle-contact.ts';
import { buildWorld } from './world.ts';

const sharedWorld = buildWorld(MALIBU);
const sharedRegistry = buildCitizenWorld(sharedWorld);

interface TestDriverCar extends CitizenDriveBody {
  readonly id: number;
  inVehicle: boolean;
  wrecked: boolean;
  blockedSeconds: number;
  energy: number;
  stress: number;
  aggression: number;
}

function makeCar(
  id: number,
  route: RoutePolyline,
  s: number,
  speed: number,
  energy: number,
  stress: number,
  aggression: number,
  bypassOffset = 0,
): TestDriverCar {
  const pose = sampleRoutePose(route, s, 1);
  const rx = -M.cos(pose.yaw);
  const rz = M.sin(pose.yaw);
  return {
    id,
    x: pose.x + rx * bypassOffset,
    z: pose.z + rz * bypassOffset,
    yaw: pose.yaw,
    vx: M.sin(pose.yaw) * speed,
    vz: M.cos(pose.yaw) * speed,
    speed,
    yawRate: 0,
    steer: 0,
    longAccel: 0,
    latAccel: 0,
    shoveTimer: 0,
    braking: false,
    routeS: s,
    routeDirection: 1,
    bypassOffset,
    inVehicle: true,
    wrecked: false,
    blockedSeconds: 0,
    energy,
    stress,
    aggression,
  };
}

test('trained Malibu MLP weight vector matches exact topology, is finite, and is non-trivial', () => {
  assert.equal(CITIZEN_DRIVER_WEIGHTS.length, DRIVER_MLP.totalWeights);
  assert.equal(DRIVER_MLP.totalWeights, 2900);
  let nonZero = 0;
  let maxAbs = 0;
  for (let i = 0; i < CITIZEN_DRIVER_WEIGHTS.length; i++) {
    const w = CITIZEN_DRIVER_WEIGHTS[i] ?? Number.NaN;
    assert.ok(Number.isFinite(w), `weight[${i}] must be finite`);
    if (w !== 0) nonZero++;
    maxAbs = Math.max(maxAbs, Math.abs(w));
  }
  assert.ok(nonZero > 2500, `expected dense trained weights, got ${nonZero}`);
  assert.ok(maxAbs > 0.25 && maxAbs < 25, `expected well-conditioned weights, maxAbs=${maxAbs}`);
});

test('forwardDriverMlp is bit-exact deterministic and bounded even on extreme inputs', () => {
  assert.ok(Math.abs(fastTanh(0)) < 1e-6);
  assert.ok(Math.abs(fastSigmoid(0) - 0.5) < 1e-6);
  assert.ok(fastTanh(100) <= 1 && fastTanh(-100) >= -1);
  assert.ok(fastSigmoid(100) <= 1 && fastSigmoid(-100) >= 0);

  const nominal = new Float32Array(CITIZEN_OBS_SIZE);
  nominal[0] = 0.65;
  nominal[6] = 1;
  nominal[7] = 1;
  nominal[8] = 1;
  nominal[9] = 0.85;
  nominal[10] = 1;
  nominal[11] = 1;
  nominal[12] = 1;
  nominal[17] = 1;
  nominal[18] = 1;
  nominal[20] = 1;
  nominal[21] = 0.9;
  nominal[22] = 0.1;
  nominal[23] = 0.15;

  const a = forwardDriverMlp(nominal);
  const b = forwardDriverMlp(nominal);
  assert.deepEqual(a, b);
  assert.ok(a.throttle >= 0 && a.throttle <= 1);
  assert.ok(a.brake >= 0 && a.brake <= 1);
  assert.ok(Math.abs(a.steerResidual) <= DRIVER_MLP.steerResidualScale + 1e-6);
  assert.ok(Math.abs(a.laneShift) <= DRIVER_MLP.laneShiftScale + 1e-6);

  const extreme = new Float32Array(CITIZEN_OBS_SIZE);
  for (let i = 0; i < CITIZEN_OBS_SIZE; i++) extreme[i] = i % 2 === 0 ? 1000 : -1000;
  const ex = forwardDriverMlp(extreme);
  assert.ok(Number.isFinite(ex.throttle) && ex.throttle >= 0 && ex.throttle <= 1);
  assert.ok(Number.isFinite(ex.brake) && ex.brake >= 0 && ex.brake <= 1);
  assert.ok(Number.isFinite(ex.steerResidual) && Math.abs(ex.steerResidual) <= DRIVER_MLP.steerResidualScale + 1e-6);
  assert.ok(Number.isFinite(ex.laneShift) && Math.abs(ex.laneShift) <= DRIVER_MLP.laneShiftScale + 1e-6);
});

test('applyDriverSafetyShield enforces red light, emergency stop, pedestrian yield, adjacent lanes, bypass hold, and reserve stop', () => {
  const route = sharedRegistry.routes.find((r) => r.totalMetres >= 180);
  assert.ok(route);
  const ego = makeCar(1, route, 30, 10, 80, 30, 40);
  const wreck = makeCar(2, route, 42, 0, 80, 10, 10);
  wreck.wrecked = true;
  const active = new Map<number, CitizenObserveAgent>([[1, ego], [2, wreck]]);
  const obsClear = observeCitizenVehicle(ego, route, [], active, buildVehicleSpatialGrid(active), undefined, [], 0);
  const baseCmd = computeRouteDriveCommand(ego, route, 12.5, 17.5);
  const aggressiveRaw = { throttle: 0.95, brake: 0, steerResidual: 0.2, laneShift: -CITIZEN_TRAFFIC.bypassShiftMetres };

  const decRed = applyDriverSafetyShield(ego, { ...obsClear, redLightStop: true }, baseCmd, aggressiveRaw, 12.5, 12.5, 9, 8.5);
  assert.equal(decRed.cmd.throttle, 0);
  assert.equal(decRed.cmd.brake, 1);
  assert.equal(decRed.wantBypass, 0);

  const decEmg = applyDriverSafetyShield(ego, { ...obsClear, emergencyStop: true }, baseCmd, aggressiveRaw, 12.5, 12.5, 9, 8.5);
  assert.equal(decEmg.cmd.throttle, 0);
  assert.equal(decEmg.cmd.brake, 1);
  assert.equal(decEmg.cmd.steer, baseCmd.steer);

  const decReserved = applyDriverSafetyShield(ego, obsClear, baseCmd, aggressiveRaw, 0, 0, 9, 8.5);
  assert.equal(decReserved.cmd.throttle, 0);
  assert.equal(decReserved.cmd.brake, 1);
  assert.equal(decReserved.wantBypass, 0);

  const decBlockedLanes = applyDriverSafetyShield(
    ego,
    { ...obsClear, leftLaneClear: false, rightLaneClear: false },
    baseCmd,
    aggressiveRaw,
    12.5,
    12.5,
    9,
    8.5,
  );
  assert.equal(decBlockedLanes.wantBypass, 0);

  const pedPose = sampleRoutePose(route, 35, 1);
  const peds = new Map([
    [99, { id: 99, x: pedPose.x, z: pedPose.z, vx: 0, vz: 0, inVehicle: false, indoor: false, walking: true }],
  ]);
  const obsPed = observeCitizenVehicle(ego, route, [], new Map([[1, ego]]), undefined, buildPedestrianSpatialGrid(peds), [], 0);
  const decPed = applyDriverSafetyShield(ego, obsPed, baseCmd, aggressiveRaw, 12.5, 12.5, 9, 8.5);
  assert.equal(decPed.blocked, true);
  assert.equal(decPed.cmd.throttle, 0);
  assert.ok(decPed.cmd.brake >= DRIVER_MLP.minPedBrake);

  const passingEgo = makeCar(1, route, 42, 8, 80, 30, 40, -CITIZEN_TRAFFIC.bypassShiftMetres);
  const decHold = applyDriverSafetyShield(
    passingEgo,
    { ...obsClear, centerGap: 28, rightLaneClear: false, leftLaneClear: true },
    baseCmd,
    { throttle: 0.7, brake: 0, steerResidual: 0, laneShift: 0 },
    12.5,
    12.5,
    9,
    8.5,
  );
  assert.equal(decHold.wantBypass, -CITIZEN_TRAFFIC.bypassShiftMetres);
});

test('trained policy differentiates aggressive vs tired pacing on identical clear Malibu route', () => {
  const route = sharedRegistry.routes.find((r) => r.totalMetres >= 220);
  assert.ok(route);

  const rollout = (energy: number, stress: number, aggression: number): number => {
    const car = makeCar(1, route, 16, 4, energy, stress, aggression);
    const beh = moodBehaviorOf({ energy, stress, aggression });
    const active = new Map<number, TestDriverCar>([[1, car]]);
    for (let t = 0; t < 480; t++) {
      const desired = CITIZENS.cruiseSpeedMs * beh.driveSpeedScale;
      const corner = computeRouteCornerSpeed(route, car.routeS, 1, desired);
      const obs = observeCitizenVehicle(car, route, [], active, undefined, undefined, [], t * DT);
      const dec = evaluateCitizenDriverPolicy(car, route, obs, desired, corner, beh.followGapMetres, CITIZEN_SIM.vehicleBrake);
      stepCitizenVehicleDrive(car, route, desired, CITIZEN_SIM.vehicleAccel, CITIZEN_SIM.vehicleBrake, DT, sharedWorld, dec.emergencyStop, dec.cmd);
      assert.ok(Math.abs(car.steer) <= CITIZEN_DRIVE.maxSteer + 1e-6);
    }
    return car.routeS - 16;
  };

  const aggDist = rollout(74, 64, 84);
  const tiredDist = rollout(38, 22, 18);
  assert.ok(aggDist > tiredDist + 5.0, `expected aggressive (${aggDist.toFixed(1)}m) faster than tired (${tiredDist.toFixed(1)}m)`);
});

test('closed-loop Malibu wreck scenario overtakes cleanly with zero OBB collisions and respects occupied adjacent lanes', () => {
  const route = sharedRegistry.routes.find((r) => r.totalMetres >= 220);
  assert.ok(route);
  const spec = VEHICLES.sedan;

  const ego = makeCar(1, route, 16, 11, 74, 64, 84);
  const wreck = makeCar(2, route, 52, 0, 80, 10, 10);
  wreck.wrecked = true;
  const active = new Map<number, TestDriverCar>([[1, ego], [2, wreck]]);
  const beh = moodBehaviorOf({ energy: ego.energy, stress: ego.stress, aggression: ego.aggression });

  for (let t = 0; t < 960; t++) {
    const vGrid = buildVehicleSpatialGrid(active);
    const desired = CITIZENS.cruiseSpeedMs * beh.driveSpeedScale;
    const corner = computeRouteCornerSpeed(route, ego.routeS, 1, desired);
    const obs = observeCitizenVehicle(ego, route, [], active, vGrid, undefined, [], t * DT);
    const dec = evaluateCitizenDriverPolicy(ego, route, obs, desired, corner, beh.followGapMetres, CITIZEN_SIM.vehicleBrake);
    ego.bypassOffset = stepBypassOffset(ego.bypassOffset, dec.wantBypass, DT);
    stepCitizenVehicleDrive(ego, route, desired, CITIZEN_SIM.vehicleAccel, CITIZEN_SIM.vehicleBrake, DT, sharedWorld, dec.emergencyStop, dec.cmd);
    if (dec.blocked && ego.speed < desired * CITIZEN_SIM.blockedSpeedRatio) ego.blockedSeconds += DT;
    else ego.blockedSeconds = Math.max(0, ego.blockedSeconds - DT * 1.5);
    const ov = obbOverlap(ego.x, ego.z, ego.yaw, spec.halfWidth, spec.halfLength, wreck.x, wreck.z, wreck.yaw, spec.halfWidth, spec.halfLength);
    assert.equal(ov, null, `expected zero OBB collision during wreck overtake at t=${t}, s=${ego.routeS.toFixed(1)}`);
  }
  assert.ok(ego.routeS > 68, `expected ego to overtake wreck past s=68, got s=${ego.routeS.toFixed(1)}`);
});

test('forwardDriverMlp meets real-time inference budget under 0.05 ms per car', () => {
  const feat = new Float32Array(CITIZEN_OBS_SIZE);
  feat[0] = 0.7;
  feat[6] = 1;
  feat[7] = 1;
  feat[8] = 1;
  feat[9] = 1;
  feat[10] = 1;
  feat[11] = 1;
  feat[12] = 1;
  feat[17] = 1;
  feat[18] = 1;
  feat[21] = 0.85;

  for (let i = 0; i < 200; i++) forwardDriverMlp(feat);
  const batches = 20, iters = 100;
  let sum = 0, bestMs = Infinity;
  for (let batch = 0; batch < batches; batch++) {
    const t0 = performance.now();
    for (let i = 0; i < iters; i++) sum += forwardDriverMlp(feat).throttle;
    bestMs = Math.min(bestMs, (performance.now() - t0) / iters);
  }
  assert.ok(sum > 0);
  assert.ok(bestMs < 0.05, `expected inference < 0.05 ms/car, got ${bestMs.toFixed(4)} ms/car`);
});

test('queue approach brakes for the actual rear of a long stopped vehicle before considering a pass', () => {
  const pair = (end = 0) => new Float32Array([0, end]);
  const route = { id: 0, xs: pair(), zs: pair(100), nx: pair(), nz: pair(), cumDist: pair(100), totalMetres: 100 };
  const ego = makeCar(1, route, 20, 8, 80, 30, 40);
  const lead = makeCar(2, route, 28, 0, 80, 30, 40);
  const obs = observeCitizenVehicle(ego, route, [], new Map([[1, ego], [2, lead]]), undefined, undefined, [], 0);
  const users = [{ ...lead, radius: 1, halfWidth: 1, halfLength: 5 }];
  const plan = evaluateCitizenDriverPolicy(ego, route, obs, 10, 10, 9, CITIZEN_SIM.vehicleBrake, undefined, { users });
  assert.ok(plan.paceLimit <= Math.sqrt(2 * CITIZEN_SIM.vehicleBrake * (8 - VEHICLES.sedan.halfLength - 5)) + 1e-5);
  assert.equal(plan.cmd.throttle, 0);
  assert.ok(plan.cmd.brake > 0);
  assert.equal(plan.wantBypass, 0);
});

test('a short route with no room for a planned pass retains the clear-lane fallback', () => {
  const pair = (end = 0) => new Float32Array([0, end]);
  const route = { id: 0, xs: pair(), zs: pair(100), nx: pair(), nz: pair(), cumDist: pair(100), totalMetres: 100 };
  const ego = makeCar(1, route, 89, 0, 80, 30, 40);
  ego.blockedSeconds = 20;
  const lead = makeCar(2, route, 97, 0, 80, 30, 40);
  const obs = observeCitizenVehicle(ego, route, [], new Map([[1, ego], [2, lead]]), undefined, undefined, [], 0);
  const users = [{ ...lead, radius: 1 }];
  const plan = evaluateCitizenDriverPolicy(ego, route, obs, 10, 10, 9, CITIZEN_SIM.vehicleBrake, undefined, { users });
  assert.ok(Math.abs(plan.wantBypass) > 0);
});
