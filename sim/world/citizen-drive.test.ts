import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT } from '../clock.ts';
import {
  applyCitizenImpulseToBody,
  CITIZEN_DRIVE,
  computeRouteCornerSpeed,
  reconcilePredictiveCitizenVehicle,
  resolveCitizenToCitizenContacts,
  stepCitizenManeuverDrive,
  stepCitizenVehicleDrive,
  stepPredictiveCitizenVehicle,
  type CitizenContactBody,
  type CitizenDriveBody,
  type PredictiveVehicleState,
} from './citizen-drive.ts';
import { buildVehicleSpatialGrid } from './citizen-traffic.ts';
import type { RoutePolyline } from './citizens.ts';
import { obbOverlap, VEHICLES } from './vehicle-contact.ts';

function makeRightAngleRoute(): RoutePolyline {
  const pts: readonly (readonly [number, number])[] = [
    [0, 0],
    [0, 30],
    [0, 60],
    [30, 60],
    [60, 60],
  ];
  const n = pts.length;
  const xs = new Float32Array(n);
  const zs = new Float32Array(n);
  const nx = new Float32Array(n);
  const nz = new Float32Array(n);
  const cumDist = new Float32Array(n);
  let total = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i] ?? [0, 0];
    xs[i] = p[0];
    zs[i] = p[1];
    if (i > 0) total += Math.hypot((xs[i] ?? 0) - (xs[i - 1] ?? 0), (zs[i] ?? 0) - (zs[i - 1] ?? 0));
    cumDist[i] = total;
  }
  return { id: 0, xs, zs, nx, nz, cumDist, totalMetres: total };
}

test('computeRouteCornerSpeed slows NPC cars approaching 90-degree turns', () => {
  const route = makeRightAngleRoute();
  const straightSpeed = computeRouteCornerSpeed(route, 5, 1, 13.5);
  const cornerSpeed = computeRouteCornerSpeed(route, 54, 1, 13.5);
  assert.ok(straightSpeed >= 13.4, `expected cruise on straight, got ${straightSpeed}`);
  assert.ok(cornerSpeed < 9.5 && cornerSpeed >= CITIZEN_DRIVE.minCornerSpeed, `expected corner slowdown, got ${cornerSpeed}`);
});

test('stepCitizenVehicleDrive turns smoothly with bounded Ackermann front-wheel steering', () => {
  const route = makeRightAngleRoute();
  const body: CitizenDriveBody = {
    x: 0, z: 35, yaw: 0, vx: 0, vz: 10, speed: 10, yawRate: 0, steer: 0,
    longAccel: 0, latAccel: 0, shoveTimer: 0, braking: false, routeS: 35, routeDirection: 1, bypassOffset: 0,
  };
  let maxSteerSeen = 0;
  let maxLatAccel = 0;
  for (let i = 0; i < 1000; i++) {
    const target = computeRouteCornerSpeed(route, body.routeS, 1, 13.5);
    stepCitizenVehicleDrive(body, route, target, 4.2, 8.5, DT);
    assert.ok(Math.abs(body.steer) <= CITIZEN_DRIVE.maxSteer + 1e-6);
    maxSteerSeen = Math.max(maxSteerSeen, Math.abs(body.steer));
    maxLatAccel = Math.max(maxLatAccel, Math.abs(body.latAccel));
  }
  assert.ok(maxSteerSeen > 0.12, `expected real front-wheel steering in turn, got ${maxSteerSeen}`);
  assert.ok(maxLatAccel > 1.5, `expected lateral cornering acceleration for body roll, got ${maxLatAccel}`);
  assert.ok(body.x > 35 && Math.abs(body.z - 60) < 3.5, `expected car to complete turn onto east leg, got (${body.x.toFixed(1)}, ${body.z.toFixed(1)})`);
});

test('applyCitizenImpulseToBody knocks and spins an NPC car before it recovers onto the route', () => {
  const route = makeRightAngleRoute();
  const body: CitizenDriveBody = {
    x: 0, z: 20, yaw: 0, vx: 0, vz: 11, speed: 11, yawRate: 0, steer: 0,
    longAccel: 0, latAccel: 0, shoveTimer: 0, braking: false, routeS: 20, routeDirection: 1, bypassOffset: 0,
  };
  applyCitizenImpulseToBody(body, 8.5, -2.5, 2.2);
  assert.ok(body.vx > 8 && body.yawRate > 2 && body.shoveTimer > 0.5);
  let peakSideX = 0;
  for (let i = 0; i < 420; i++) {
    stepCitizenVehicleDrive(body, route, 12, 4.2, 8.5, DT);
    peakSideX = Math.max(peakSideX, Math.abs(body.x));
  }
  assert.ok(peakSideX > 1.0, `impulse must displace the car sideways before recovery, peakSideX=${peakSideX.toFixed(2)}`);
  assert.ok(Math.abs(body.x) < 2.5, `car should recover back toward lane, got x=${body.x.toFixed(2)}`);
});

test('resolveCitizenToCitizenContacts separates overlapping NPC sedans and transfers momentum', () => {
  const a: CitizenContactBody = {
    id: 1, inVehicle: true, wrecked: false, x: 0, z: 10, yaw: 0, vx: 0, vz: 12, speed: 12, yawRate: 0, shoveTimer: 0, braking: false,
  };
  const b: CitizenContactBody = {
    id: 2, inVehicle: true, wrecked: false, x: 0, z: 13.8, yaw: 0, vx: 0, vz: 0, speed: 0, yawRate: 0, shoveTimer: 0, braking: false,
  };
  const map = new Map<number, CitizenContactBody>([[1, a], [2, b]]);
  const grid = buildVehicleSpatialGrid(new Map([
    [1, { id: 1, x: a.x, z: a.z, yaw: a.yaw, speed: a.speed, inVehicle: true, wrecked: false, blockedSeconds: 0 }],
    [2, { id: 2, x: b.x, z: b.z, yaw: b.yaw, speed: b.speed, inVehicle: true, wrecked: false, blockedSeconds: 0 }],
  ]));
  resolveCitizenToCitizenContacts(map, grid);
  const spec = VEHICLES.sedan;
  const rem = obbOverlap(a.x, a.z, a.yaw, spec.halfWidth, spec.halfLength, b.x, b.z, b.yaw, spec.halfWidth, spec.halfLength);
  assert.equal(rem, null);
  assert.ok(b.vz > 5, `expected rear-ended NPC car to accelerate forward, got vz=${b.vz}`);
  assert.ok(a.vz < 7, `expected striking NPC car to slow down, got vz=${a.vz}`);
});

test('predictive client vehicle steps curved arcs smoothly with zero snap discontinuity on reconciliation', () => {
  const state: PredictiveVehicleState = {
    simX: 0, simZ: 0, simYaw: 0, errX: 0, errZ: 0, errYaw: 0,
    vx: 0, vz: 10, speed: 10, steer: 0.3, yawRate: 0.6,
    longAccel: 0, latAccel: 0, shoveTimer: 0, localImpulseGrace: 0, braking: false, wrecked: false,
  };
  let prev = stepPredictiveCitizenVehicle(state, 0.016);
  for (let i = 0; i < 4; i++) prev = stepPredictiveCitizenVehicle(state, 0.016);
  assert.ok(prev.yaw > 0.03 && prev.x > 0.01, 'predictive vehicle must curve smoothly along yawRate arc');
  const beforeX = prev.x;
  const beforeZ = prev.z;
  reconcilePredictiveCitizenVehicle(state, beforeX + 0.6, beforeZ - 0.3, prev.yaw + 0.08, 10, state.vx, state.vz, 0.3, 0.6, false, false, 0.05);
  const after = stepPredictiveCitizenVehicle(state, 0);
  assert.ok(Math.hypot(after.x - beforeX, after.z - beforeZ) < 1e-4, 'reconciliation must preserve exact rendered pose on snapshot frame');
});

test('shoved parking maneuver recovers smoothly without unbounded teleport speed spikes', () => {
  const body = {
    x: 4.5, z: 10, yaw: 0, vx: 0, vz: 0, speed: 0, yawRate: 0, steer: 0,
    longAccel: 0, latAccel: 0, shoveTimer: 0.04, braking: false,
  };
  let maxSpeed = 0;
  for (let i = 0; i < 120; i++) {
    stepCitizenManeuverDrive(body, 0, 10, 0, DT);
    maxSpeed = Math.max(maxSpeed, body.speed);
  }
  assert.ok(maxSpeed <= CITIZEN_DRIVE.maneuverMaxRecoverySpeed + 0.05, `maneuver recovery speed must stay bounded, got ${maxSpeed.toFixed(2)}`);
  assert.ok(Math.abs(body.x) < 0.05, `maneuver car should reach target smoothly, got x=${body.x.toFixed(2)}`);
});
