import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT } from '../clock.ts';
import {
  applyCitizenImpulseToBody,
  CITIZEN_DRIVE,
  computeRouteCornerSpeed,
  pushVehicleFromWorldBlocks,
  reconcilePredictiveCitizenVehicle,
  resolveCitizenToCitizenContacts,
  stepAckermannBody,
  stepCitizenVehicleDrive,
  stepPredictiveCitizenVehicle,
  stepWreckedCitizenVehicle,
  type CitizenContactBody,
  type CitizenDriveBody,
  type PredictiveVehicleState,
} from './citizen-drive.ts';
import { computeParkingManeuverCommand } from './citizen-maneuver.ts';
import { buildPedestrianSpatialGrid, CITIZEN_OBS_SIZE, evaluateCurvedTraffic, observeCitizenVehicle } from './citizen-sensors.ts';
import { buildVehicleSpatialGrid } from './citizen-traffic.ts';
import { resolveWalkerVehicleAvoidance } from './citizen-walk-nav.ts';
import { buildCitizenWorld, type RoutePolyline } from './citizens.ts';
import { MALIBU } from './malibu.ts';
import { holdsFast } from './push-geometry.ts';
import { obbOverlap, VEHICLES } from './vehicle-contact.ts';
import { buildWorld, shoreAt, surfaceAt } from './world.ts';
import { pushOutOfBlocks } from './world-collision.ts';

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
  resolveCitizenToCitizenContacts(map);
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

test('a spinning wreck on the beach keeps its world momentum and matches the predictive client', () => {
  const world = buildWorld(MALIBU);
  const x = 200, z = shoreAt(world.map, x) - 5;
  assert.equal(surfaceAt(world, x, z), 'sand');
  const state: PredictiveVehicleState = {
    simX: x, simZ: z, simYaw: 0, errX: 0, errZ: 0, errYaw: 0,
    vx: 1.9, vz: 0, speed: 1.9, steer: 0, yawRate: 1,
    longAccel: 0, latAccel: 0, shoveTimer: 0, localImpulseGrace: 0, braking: true, wrecked: true,
  };
  const body = { ...state, x, z, yaw: 0 };
  for (let i = 0; i < 45; i++) {
    stepWreckedCitizenVehicle(body, DT, world);
    stepPredictiveCitizenVehicle(state, DT, world);
    assert.equal(state.simX, body.x);
    assert.equal(state.simZ, body.z);
    assert.equal(state.speed, body.speed);
  }
  assert.equal(state.speed, 0);
});

test('curb unparking steers forward along an Ackermann arc with near-zero sideways slip', () => {
  const world = buildWorld(MALIBU);
  const registry = buildCitizenWorld(world);
  const citizen = registry.citizens.find((c) => c.workPark.kind === 'curb' && c.workPark.id >= 0);
  assert.ok(citizen);
  const stall = citizen.workPark;
  const body = {
    x: stall.x, z: stall.z, yaw: stall.yaw, vx: 0, vz: 0, speed: 0, yawRate: 0, steer: 0,
    longAccel: 0, latAccel: 0, shoveTimer: 0, braking: false, transitionProgress: 0,
  };
  let maxLatSlip = 0;
  let maxSteer = 0;
  let finished = false;
  for (let i = 0; i < 420; i++) {
    const plan = computeParkingManeuverCommand(citizen, 'leaving-work-parking', body, 4.5, DT);
    stepAckermannBody(body, plan.cmd, 4.2, 8.5, 4.5, DT);
    body.transitionProgress = plan.progress;
    const lx = Math.cos(body.yaw);
    const lz = -Math.sin(body.yaw);
    maxLatSlip = Math.max(maxLatSlip, Math.abs(body.vx * lx + body.vz * lz));
    maxSteer = Math.max(maxSteer, Math.abs(body.steer));
    if (plan.done) {
      finished = true;
      break;
    }
  }
  assert.equal(finished, true, 'curb unpark must complete cleanly');
  assert.ok(maxLatSlip < 0.35, `expected zero sideways crabbing, got maxLatSlip=${maxLatSlip.toFixed(3)}`);
  assert.ok(maxSteer > 0.05, `expected front wheels to deflect while unparking, got maxSteer=${maxSteer.toFixed(3)}`);
});

test('curved traffic observation checks adjacent lanes before overtaking and yields for crossing pedestrians', () => {
  const route = makeRightAngleRoute();
  const self = {
    id: 1, x: 0, z: 10, yaw: 0, speed: 10, inVehicle: true, wrecked: false, blockedSeconds: 9,
    routeS: 10, routeDirection: 1 as const, bypassOffset: 0, energy: 80, stress: 25, aggression: 30,
  };
  const stalledLead = {
    id: 2, x: 0, z: 20, yaw: 0, speed: 0, inVehicle: true, wrecked: true, blockedSeconds: 0,
  };
  const adjacentBlockerLeft = {
    id: 3, x: 3.1, z: 16, yaw: Math.PI, speed: 8, inVehicle: true, wrecked: false, blockedSeconds: 0,
  };
  const adjacentBlockerRight = {
    id: 4, x: -3.1, z: 16, yaw: 0, speed: 8, inVehicle: true, wrecked: false, blockedSeconds: 0,
  };
  const activeBlocked = new Map([[1, self], [2, stalledLead], [3, adjacentBlockerLeft], [4, adjacentBlockerRight]]);
  const obsBlocked = observeCitizenVehicle(
    self, route, [], activeBlocked, buildVehicleSpatialGrid(activeBlocked), undefined, [], 0,
  );
  assert.equal(obsBlocked.features.length, CITIZEN_OBS_SIZE);
  for (let i = 0; i < CITIZEN_OBS_SIZE; i++) {
    assert.ok(Number.isFinite(obsBlocked.features[i] ?? Number.NaN));
  }
  const decBlocked = evaluateCurvedTraffic(self, obsBlocked, 13, 12, 8.5);
  assert.equal(decBlocked.wantBypass, 0, 'must not blindly shift lanes when both adjacent lanes are occupied');

  const activeClear = new Map([[1, self], [2, stalledLead]]);
  const obsClear = observeCitizenVehicle(
    self, route, [], activeClear, buildVehicleSpatialGrid(activeClear), undefined, [], 0,
  );
  const decClear = evaluateCurvedTraffic(self, obsClear, 13, 12, 8.5);
  assert.ok(decClear.wantBypass !== 0, 'should overtake wrecked car when adjacent lane is clear');

  const decRed = evaluateCurvedTraffic(self, { ...obsClear, redLightStop: true }, 13, 12, 8.5);
  assert.equal(decRed.speedLimit, 0, 'must stop at red light even when queued behind wrecked car');
  assert.equal(decRed.wantBypass, 0, 'must not swerve around queue through a red light');

  const decPedBypass = evaluateCurvedTraffic(self, { ...obsClear, pedHazardGap: 2.0 }, 13, 12, 8.5);
  assert.equal(decPedBypass.blocked, true, 'pedestrian in corridor must remain blocked even during bypass');

  const adjacentPeds = new Map([
    [97, { id: 97, x: 3.1, z: 16, vx: 0, vz: 0, inVehicle: false, indoor: false, walking: true }],
    [98, { id: 98, x: -3.1, z: 16, vx: 0, vz: 0, inVehicle: false, indoor: false, walking: true }],
  ]);
  const obsAdjPeds = observeCitizenVehicle(
    self, route, [], activeClear, buildVehicleSpatialGrid(activeClear), buildPedestrianSpatialGrid(adjacentPeds), [], 0,
  );
  assert.equal(obsAdjPeds.leftLaneClear, false, 'pedestrian in left lane must block left overtake');
  assert.equal(obsAdjPeds.rightLaneClear, false, 'pedestrian in right lane must block right overtake');
  assert.equal(evaluateCurvedTraffic(self, obsAdjPeds, 13, 12, 8.5).wantBypass, 0);

  const peds = new Map([
    [99, { id: 99, x: 0.4, z: 15.5, vx: 0, vz: 0, inVehicle: false, indoor: false, walking: true }],
  ]);
  const obsPed = observeCitizenVehicle(
    self, route, [], new Map([[1, self]]), undefined, buildPedestrianSpatialGrid(peds), [], 0,
  );
  const decPed = evaluateCurvedTraffic(self, obsPed, 13, 12, 8.5);
  assert.ok(decPed.speedLimit < 6, `vehicle must brake for pedestrian in corridor, got ${decPed.speedLimit.toFixed(2)}`);
});

test('pedestrian vehicle avoidance sidesteps parked cars and yields before moving traffic', () => {
  const parked = [{ x: 0, z: 5, yaw: 0, vx: 0, vz: 0, halfWidth: VEHICLES.sedan.halfWidth, halfLength: VEHICLES.sedan.halfLength }];
  let px = 0;
  let pz = 0;
  for (let i = 0; i < 240; i++) {
    const dx = 0 - px;
    const dz = 12 - pz;
    const len = Math.hypot(dx, dz) || 1;
    const step = Math.min(len, 1.5 * DT);
    const res = resolveWalkerVehicleAvoidance(px, pz, px + (dx / len) * step, pz + (dz / len) * step, 1.5, DT, parked, []);
    px = res.x;
    pz = res.z;
    const inside = Math.abs(px) < VEHICLES.sedan.halfWidth && Math.abs(pz - 5) < VEHICLES.sedan.halfLength;
    assert.equal(inside, false, `walker must never phase inside parked sedan at (${px.toFixed(2)}, ${pz.toFixed(2)})`);
  }

  const moving = [{ x: 0, z: 0, yaw: 0, vx: 0, vz: 10, halfWidth: VEHICLES.sedan.halfWidth, halfLength: VEHICLES.sedan.halfLength }];
  const yieldRes = resolveWalkerVehicleAvoidance(2.3, 6.0, 1.5, 6.0, 1.5, 0.2, moving, []);
  assert.equal(yieldRes.yielded, true, 'walker must pause instead of stepping into oncoming car lane');
});

test('a parking timeout initiates recovery and cannot finish far from the stall or in motion', () => {
  const profile = buildCitizenWorld(buildWorld(MALIBU)).citizens[0];
  assert.ok(profile);
  const { x, z, yaw } = profile.workPark;
  const body = { x, z, yaw, speed: 0, transitionProgress: 1 };
  const plan = (state: typeof body) => computeParkingManeuverCommand(profile, 'parking-at-work', state, 3, 0.05);
  assert.equal(plan({ ...body, x: x + 4 }).done, false);
  assert.equal(plan({ ...body, yaw: yaw + 1 }).done, false);
  assert.equal(plan({ ...body, speed: 3 }).done, false);
  assert.equal(plan(body).done, true);
});

test('an interrupted curb reverse retries its approach after timing out without parking', () => {
  const profile = buildCitizenWorld(buildWorld(MALIBU)).citizens.find(p => p.workPark.kind === 'curb');
  assert.ok(profile);
  const stall = profile.workPark;
  const car = { x: stall.roadX + Math.sin(stall.yaw) * 5, z: stall.roadZ + Math.cos(stall.yaw) * 5,
    yaw: stall.yaw, speed: 0, transitionProgress: 0.5 };
  let retried = false;
  for (let i = 0; i < 260; i++) {
    const step = computeParkingManeuverCommand(profile, 'parking-at-work', car, 3, 0.05);
    assert.equal(step.done, false);
    const prior = car.transitionProgress;
    car.transitionProgress = step.progress;
    if (step.cmd.gear === 1) {
      assert.equal(prior, 1);
      assert.equal(i > 0, true);
      assert.ok(step.progress < 0.01);
      retried = true;
      break;
    }
  }
  assert.ok(retried);
});

function stopped(id: number, x: number, z: number): CitizenContactBody {
  return { id, inVehicle: true, wrecked: false, x, z, yaw: 0, vx: 0, vz: 0, speed: 0, yawRate: 0, shoveTimer: 0, braking: true };
}

test('a shove travels through a bumper queue in one tick regardless of ID or insertion order', () => {
  const length = VEHICLES.sedan.halfLength * 2;
  for (const reverse of [true, false]) {
    const first = stopped(reverse ? 4 : 1, 0, 0);
    const cars = [first, stopped(reverse ? 3 : 2, 0, length), stopped(reverse ? 2 : 3, 0, length * 2), stopped(reverse ? 1 : 4, 0, length * 3)];
    const active = new Map((reverse ? cars.slice().reverse() : cars).map(c => [c.id, c]));
    applyCitizenImpulseToBody(first, 0, 24, 0, 0, 0.8);
    resolveCitizenToCitizenContacts(active);
    assert.ok(cars.every(c => c.vz > 1 && c.shoveTimer > 0));
    assert.ok(Math.abs(cars.reduce((sum, c) => sum + c.vz, 0) - 24) < 1e-6);
    let last = -Infinity;
    for (const c of cars) {
      assert.ok(c.z - last >= length - 0.002);
      last = c.z;
    }
  }
});

test('a sideways impact cannot cross a stopped sedan between samples', () => {
  const a = stopped(2, -2.1, 0), b = stopped(1, 0, 0);
  const starts = new Map([[2, { x: a.x, z: a.z }]]);
  applyCitizenImpulseToBody(a, 34, 0, 0);
  a.x += a.vx * 0.15;
  resolveCitizenToCitizenContacts(new Map([[2, a], [1, b]]), starts, 0.15);
  assert.ok(b.vx > 10 && b.x - a.x >= 2 * VEHICLES.sedan.halfWidth - 0.002);
});

test('a citizen sedan stops with its nose at a wall, not with half the car through it', () => {
  const world = buildWorld(MALIBU), { halfWidth, halfLength, height } = VEHICLES.sedan;
  const depth = (x: number, z: number, yaw: number): number => {
    const push = pushOutOfBlocks(world, x, z, Math.hypot(halfWidth, halfLength), 0, height, { yaw, halfWidth, halfLength }, undefined, false, holdsFast);
    return push?.depth ?? 0;
  };
  const walls = world.blocks.filter((block) => block.height > 2 && !world.storefronts.get(block) && block.maxX - block.minX > 12).slice(0, 12);
  let driven = 0;
  for (const wall of walls) {
    const body = { x: (wall.minX + wall.maxX) / 2, z: wall.minZ - 7, yaw: 0, vx: 0, vz: 10, speed: 10, yawRate: 0, shoveTimer: 0, braking: false };
    if (depth(body.x, body.z, 0) > 0) continue;
    driven++;
    for (let i = 0; i < 90; i++) {
      body.x += body.vx * DT;
      body.z += body.vz * DT;
      pushVehicleFromWorldBlocks(body, world);
      const inside = depth(body.x, body.z, body.yaw);
      assert.ok(inside < 0.05, `the sedan is ${inside} m inside a wall`);
    }
  }
  assert.ok(driven > 5);
});

test('a citizen sedan can park beside a small loose prop instead of being held out of the stall', () => {
  const world = buildWorld(MALIBU), { halfWidth, halfLength, height } = VEHICLES.sedan;
  let tried = 0;
  for (const prop of world.scenery.obstacles) {
    if (prop.kind !== 'loose') continue;
    const x = prop.x, z = prop.z - halfLength;
    if (!pushOutOfBlocks(world, x, z, Math.hypot(halfWidth, halfLength), 0, height, { yaw: 0, halfWidth, halfLength })?.loose) continue;
    if (pushOutOfBlocks(world, x, z, halfWidth, 0, height)) continue;
    const body = { x, z, yaw: 0, vx: 0, vz: 1, speed: 1, yawRate: 0, shoveTimer: 0, braking: false };
    pushVehicleFromWorldBlocks(body, world);
    assert.deepEqual([body.x, body.z, body.vz], [x, z, 1]);
    if (++tried === 5) break;
  }
  assert.equal(tried, 5);
});
