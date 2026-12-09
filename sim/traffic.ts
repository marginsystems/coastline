import { applyImpulse, collide, createBody, FLAT_TERRAIN, placeBody, setBodyYaw, settle, stepBody, touching, vec, wake, type BoxBody, type Terrain } from './body.ts';
import { carWallReach, strikeCar, type CarState } from './car.ts';
import { clamp, wrapAngle } from './math.ts';
import { locate, sampleAt, type Track } from './track.ts';

export type VehicleKind = 'car' | 'van' | 'truck' | 'bus';

export interface VehicleShape {
  readonly length: number;
  readonly width: number;
  readonly height: number;
  readonly mass: number;
  readonly points: number;
  readonly share: number;
}

export interface ModelBox {
  readonly width: number;
  readonly height: number;
  readonly length: number;
}

export const VEHICLES: Record<VehicleKind, VehicleShape> = {
  car: { length: 4.9, width: 1.9, height: 1.5, mass: 1.4, points: 100, share: 0.56 },
  van: { length: 5, width: 2.3, height: 2.1, mass: 2.3, points: 150, share: 0.2 },
  truck: { length: 6, width: 2.6, height: 2.85, mass: 6, points: 300, share: 0.14 },
  bus: { length: 10.5, width: 2.56, height: 2.6, mass: 11, points: 500, share: 0.1 },
};

export const VEHICLE_MODELS: Record<VehicleKind, readonly ModelBox[]> = {
  car: [
    { width: 1.83, height: 1.35, length: 5.0 },
    { width: 1.85, height: 1.4, length: 5.02 },
    { width: 1.76, height: 1.32, length: 4.31 },
    { width: 1.74, height: 1.39, length: 4.7 },
    { width: 2.13, height: 1.83, length: 5.3 },
    { width: 1.83, height: 1.57, length: 5.08 },
  ],
  van: [
    { width: 2.35, height: 1.93, length: 4.9 },
    { width: 2.35, height: 2.26, length: 5.02 },
  ],
  truck: [{ width: 2.6, height: 2.85, length: 6.02 }],
  bus: [{ width: 2.55, height: 2.6, length: 10.54 }],
};

export const TRAFFIC = {
  count: 38,
  lightCount: 24,
  cityCount: 12,
  lanes: [-6.9, -2.3, 2.3, 6.9],
  cityLanes: [-3.6, 3.6],
  overtakingLanes: [-6.9, 6.9],
  spawnAhead: [130, 560],
  oncomingSpawnAhead: [180, 620],
  firstSpawnAhead: [-70, 560],
  spawnBehind: [-70, -30],
  clearOfRider: 18,
  outrunAhead: 320,
  outrunMargin: 2,
  riderSpeedRate: 4,
  fastestRider: 120,
  dropBehind: 70,
  speeds: [15, 25],
  oncomingSpeeds: [16, 26],
  laneGap: 20,
  followZone: 28,
  followGap: 10,
  overtakeTriggerGap: 20,
  overtakeClearGap: 28,
  laneSpring: 10,
  laneDamping: 6.5,
  maxLaneSpeed: 3.4,
  laneChangeMaxYaw: 0.22,
  laneTolerance: 2.0,
  cornerLatAccel: 8.5,
  minCornerSpeed: 9,
  accel: 4.5,
  followBrake: 9,
  wreckBrakeGap: 34,
  wreckBrake: 11,
  kickAlong: 1.7,
  kickSideGap: [-0.3, 3.3],
  kickSideSpeed: 15,
  kickLift: 9.5,
  kickForward: 5,
  kickHeft: 0.18,
  kickRoll: 4.5,
  kickYaw: 1.6,
  kickPitch: 0.7,
  dominoFrom: 3,
  dominoLift: 4.5,
  dominoRoll: 2.5,
  scrapeToWreckImpact: 9,
  scrapeSideNormalMin: 0.45,
  glancingOverlapMax: 0.72,
  scrapeFrictionPerSecond: 0.65,
  scrapeShove: 2.4,
  maxSideDeflect: 5.5,
  scrapeYawKick: 1.4,
  maxScrapeYawRate: 2.4,
  glancingSpeedKeep: 0.88,
  glancingShoveMinClosing: 4,
  glancingShoveGain: 0.85,
  glancingShoveBase: 3,
  glancingShoveMax: 14,
  glancingYawKick: 0.42,
  ramYawKick: 0.08,
  maxYawKick: 0.65,
  wreckHitCooldown: 0.35,
  ramSpeedFloor: { car: 0.74, van: 0.58, truck: 0.36, bus: 0.22 },
  wreckSeconds: 14,
  wreckLongestSeconds: 30,
  wreckBehindRider: 15,
  sunkBelow: -9,
  comboSeconds: 2.5,
  riderHalfWidth: 0.45,
  riderHalfLength: 1,
  riderHalfHeight: 0.75,
  rammer: {
    rider: { mass: 3, halfWidth: 0.45, halfLength: 1, halfHeight: 0.75 },
    car: { mass: 3.4, halfWidth: 0.94, halfLength: 2.2, halfHeight: 0.64 },
  },
  bumpKeep: 0.85,
  bumpShove: 5,
  slowestBumpSpeed: 0.01,
  nearMissMinSpeed: 22,
  nearMissAlong: 1.8,
  nearMissSideGap: 1.75,
  nearMissPoints: 250,
  nearMissOncomingPoints: 400,
  nearMissBoost: 0.09,
  nearMissOncomingBoost: 0.15,
  nearMissStreakSeconds: 4.5,
  palettes: 60,
} as const;

export interface TrafficOptions {
  readonly twoWay?: boolean;
  readonly lanes?: readonly number[];
}

export interface Vehicle {
  kind: VehicleKind;
  distance: number;
  lateral: number;
  latVel: number;
  targetLane: number;
  direction: 1 | -1;
  steerYaw: number;
  speed: number;
  pace: number;
  shove: number;
  braking: boolean;
  nearMissed: boolean;
  flying: boolean;
  wreckSeconds: number;
  hitCooldown?: number;
  palette: number;
  readonly body: BoxBody;
}

export interface Traffic {
  readonly vehicles: Vehicle[];
  riderDistance: number;
  riderSpeed: number;
  combo: number;
  comboSeconds: number;
  kicked: number;
  readonly twoWay?: boolean;
  readonly lanes?: readonly number[];
  nearMissStreak?: number;
  nearMissSeconds?: number;
}

export type TrafficRandom = () => number;
export type CurvatureLookup = (distance: number) => number;

export interface Launch {
  readonly vehicle: Vehicle;
  readonly points: number;
  readonly combo: number;
  readonly domino: boolean;
}

export interface NearMiss {
  readonly vehicle: Vehicle;
  readonly oncoming: boolean;
  readonly points: number;
  readonly boostGain: number;
  readonly streak: number;
}

const KINDS: readonly VehicleKind[] = ['car', 'van', 'truck', 'bus'];

function pickKind(random: TrafficRandom): VehicleKind {
  let roll = random();
  for (const kind of KINDS) {
    roll -= VEHICLES[kind].share;
    if (roll <= 0) return kind;
  }
  return 'car';
}

export function vehicleBox(vehicle: Vehicle): ModelBox {
  const models = VEHICLE_MODELS[vehicle.kind];
  return models[vehicle.palette % models.length] ?? VEHICLES[vehicle.kind];
}

const alongGap = (a: Vehicle, b: Vehicle): number => Math.abs(a.distance - b.distance) - (vehicleBox(a).length + vehicleBox(b).length) / 2;

const activeLanes = (traffic: Traffic): readonly number[] => traffic.lanes ?? TRAFFIC.lanes;

const laneDirection = (traffic: Traffic, lateral: number): 1 | -1 => (traffic.twoWay && lateral > 0 ? -1 : 1);

function shapeBody(vehicle: Vehicle): void {
  const box = vehicleBox(vehicle);
  const shape = VEHICLES[vehicle.kind];
  vehicle.body.half.x = box.width / 2;
  vehicle.body.half.y = box.height / 2;
  vehicle.body.half.z = box.length / 2;
  vehicle.body.mass = shape.mass;
}

function hold(vehicle: Vehicle): void {
  const body = vehicle.body;
  body.position.x = vehicle.lateral;
  body.position.y = body.half.y;
  body.position.z = vehicle.distance;
  body.velocity.x = vehicle.latVel;
  body.velocity.y = 0;
  body.velocity.z = (vehicle.pace + vehicle.shove) * vehicle.direction;
  setBodyYaw(body, vehicle.steerYaw);
  body.spin.x = 0;
  body.spin.y = 0;
  body.spin.z = 0;
}

function place(traffic: Traffic, vehicle: Vehicle, riderDistance: number, range: readonly [number, number], random: TrafficRandom, forceSameWay: boolean = false): void {
  const lanes = activeLanes(traffic);
  const sameWayLanes = lanes.filter((lane) => laneDirection(traffic, lane) === 1);
  vehicle.kind = pickKind(random);
  vehicle.shove = 0;
  vehicle.latVel = 0;
  vehicle.steerYaw = 0;
  vehicle.braking = false;
  vehicle.nearMissed = false;
  vehicle.palette = Math.floor(random() * TRAFFIC.palettes);
  vehicle.flying = false;
  vehicle.wreckSeconds = 0;
  vehicle.hitCooldown = 0;
  for (let attempt = 0; attempt < 24; attempt++) {
    const candidateLanes = forceSameWay ? (sameWayLanes.length > 0 ? sameWayLanes : lanes) : lanes;
    const pickedLane = candidateLanes[Math.floor(random() * candidateLanes.length)] ?? 0;
    const direction = laneDirection(traffic, pickedLane);
    const span = direction < 0 ? TRAFFIC.oncomingSpawnAhead : range;
    vehicle.distance = riderDistance + span[0] + (span[1] - span[0]) * random();
    if (!traffic.twoWay && vehicle.distance < riderDistance) {
      vehicle.lateral = TRAFFIC.overtakingLanes[Math.floor(random() * TRAFFIC.overtakingLanes.length)] ?? pickedLane;
    } else {
      vehicle.lateral = pickedLane;
    }
    vehicle.targetLane = vehicle.lateral;
    vehicle.direction = laneDirection(traffic, vehicle.lateral);
    if (Math.abs(vehicle.distance - riderDistance) < TRAFFIC.clearOfRider) continue;
    const crowded = traffic.vehicles.some((other) => other !== vehicle && !other.flying && Math.abs(other.lateral - vehicle.lateral) < TRAFFIC.laneTolerance && alongGap(vehicle, other) < TRAFFIC.laneGap);
    if (!crowded) break;
  }
  const speedRange = vehicle.direction < 0 ? TRAFFIC.oncomingSpeeds : TRAFFIC.speeds;
  vehicle.speed = speedRange[0] + (speedRange[1] - speedRange[0]) * random();
  vehicle.pace = vehicle.speed;
  shapeBody(vehicle);
  placeBody(vehicle.body, vehicle.lateral, vehicle.distance, vehicle.pace * vehicle.direction);
}

export function createVehicle(kind: VehicleKind, distance: number, lateral: number, speed: number, direction: 1 | -1 = 1): Vehicle {
  const box = VEHICLE_MODELS[kind][0] ?? VEHICLES[kind];
  const shape = VEHICLES[kind];
  const vehicle: Vehicle = {
    kind,
    distance,
    lateral,
    latVel: 0,
    targetLane: lateral,
    direction,
    steerYaw: 0,
    speed,
    pace: speed,
    shove: 0,
    braking: false,
    nearMissed: false,
    flying: false,
    wreckSeconds: 0,
    hitCooldown: 0,
    palette: 0,
    body: createBody(vec(box.width / 2, box.height / 2, box.length / 2), shape.mass),
  };
  placeBody(vehicle.body, lateral, distance, speed * direction);
  return vehicle;
}

export function createTraffic(riderDistance: number, random: TrafficRandom, count: number = TRAFFIC.count, options: TrafficOptions = {}): Traffic {
  const traffic: Traffic = {
    vehicles: [],
    riderDistance,
    riderSpeed: 0,
    combo: 0,
    comboSeconds: 0,
    kicked: 0,
    twoWay: options.twoWay ?? false,
    lanes: options.lanes ?? TRAFFIC.lanes,
    nearMissStreak: 0,
    nearMissSeconds: 0,
  };
  for (let i = 0; i < count; i++) {
    const vehicle = createVehicle('car', 0, 0, 0);
    traffic.vehicles.push(vehicle);
    place(traffic, vehicle, riderDistance, TRAFFIC.firstSpawnAhead, random);
  }
  return traffic;
}

export interface Banked {
  readonly points: number;
  readonly combo: number;
}

export function bankHit(traffic: Traffic, points: number): Banked {
  traffic.combo += 1;
  traffic.comboSeconds = TRAFFIC.comboSeconds;
  traffic.kicked += 1;
  return { points: points * traffic.combo, combo: traffic.combo };
}

function score(traffic: Traffic, vehicle: Vehicle, domino: boolean): Launch {
  return { vehicle, ...bankHit(traffic, VEHICLES[vehicle.kind].points), domino };
}

function setFlying(vehicle: Vehicle): void {
  if (!vehicle.flying) hold(vehicle);
  vehicle.flying = true;
  vehicle.braking = false;
  vehicle.wreckSeconds = 0;
  wake(vehicle.body);
}

const heft = (kind: VehicleKind): number => (VEHICLES.car.mass / VEHICLES[kind].mass) ** TRAFFIC.kickHeft;

export function kickTraffic(traffic: Traffic, riderDistance: number, riderLateral: number, side: 1 | -1): Launch | null {
  let nearest: Vehicle | null = null, nearestGap = Number.POSITIVE_INFINITY;
  for (const vehicle of traffic.vehicles) {
    if (vehicle.flying && !vehicle.body.resting) continue;
    const box = vehicleBox(vehicle);
    if (Math.abs(vehicle.distance - riderDistance) > box.length / 2 + TRAFFIC.kickAlong) continue;
    const gap = (vehicle.lateral - riderLateral) * side - box.width / 2;
    if (gap < TRAFFIC.kickSideGap[0] || gap > TRAFFIC.kickSideGap[1] || gap >= nearestGap) continue;
    nearest = vehicle;
    nearestGap = gap;
  }
  if (!nearest) return null;
  const forward = nearest.flying ? 0 : nearest.pace * nearest.direction;
  setFlying(nearest);
  const lift = heft(nearest.kind), body = nearest.body;
  body.velocity.x = side * TRAFFIC.kickSideSpeed * lift;
  body.velocity.y = TRAFFIC.kickLift * lift;
  body.velocity.z = forward + TRAFFIC.kickForward;
  body.spin.x = TRAFFIC.kickPitch;
  body.spin.y = side * TRAFFIC.kickYaw;
  body.spin.z = -side * TRAFFIC.kickRoll * lift;
  return score(traffic, nearest, false);
}

export function bumpedVehicle(traffic: Traffic, riderDistance: number, riderLateral: number): Vehicle | null {
  for (const vehicle of traffic.vehicles) {
    if (vehicle.flying) continue;
    const box = vehicleBox(vehicle);
    if (Math.abs(vehicle.distance - riderDistance) > box.length / 2 + TRAFFIC.riderHalfLength) continue;
    if (Math.abs(vehicle.lateral - riderLateral) < box.width / 2 + TRAFFIC.riderHalfWidth) return vehicle;
  }
  return null;
}

export interface BumpableRider {
  readonly distance: number;
  readonly lateral: number;
  readonly forwardSpeed: number;
  readonly speed: number;
  vx: number;
  vz: number;
}

export function bumpRider(traffic: Traffic, rider: BumpableRider): Vehicle | null {
  const bumped = bumpedVehicle(traffic, rider.distance, rider.lateral);
  if (!bumped || rider.forwardSpeed <= bumped.pace) return null;
  const keep = (bumped.pace * TRAFFIC.bumpKeep) / Math.max(rider.speed, TRAFFIC.slowestBumpSpeed);
  rider.vx *= keep;
  rider.vz *= keep;
  bumped.shove = TRAFFIC.bumpShove;
  return bumped;
}

export interface Rammer {
  readonly distance: number;
  readonly lateral: number;
  readonly tx: number;
  readonly tz: number;
  readonly mass: number;
  readonly halfWidth: number;
  readonly halfLength?: number;
  readonly halfHeight?: number;
  readonly yawOffset?: number;
  readonly speedFloor?: boolean;
  vx: number;
  vz: number;
}

export interface Ram {
  readonly vehicle: Vehicle;
  readonly impact: number;
  readonly nx: number;
  readonly nz: number;
  readonly pushX: number;
  readonly pushZ: number;
  readonly yawKick: number;
  readonly scraping: boolean;
}

const rammerBody = createBody(vec(TRAFFIC.riderHalfWidth, TRAFFIC.riderHalfHeight, TRAFFIC.riderHalfLength), 1);

export function ramTraffic(traffic: Traffic, rammer: Rammer, wrecksOnly: boolean, dt: number = 1 / 120): Ram | null {
  const nx = rammer.tz, nz = -rammer.tx;
  const startAcross = rammer.vx * nx + rammer.vz * nz;
  const startAlong = rammer.vx * rammer.tx + rammer.vz * rammer.tz;
  rammerBody.mass = rammer.mass;
  rammerBody.half.x = rammer.halfWidth;
  rammerBody.half.y = rammer.halfHeight ?? TRAFFIC.riderHalfHeight;
  rammerBody.half.z = rammer.halfLength ?? TRAFFIC.riderHalfLength;
  placeBody(rammerBody, rammer.lateral, rammer.distance, startAlong);
  rammerBody.velocity.x = startAcross;
  setBodyYaw(rammerBody, rammer.yawOffset ?? 0);

  let bestVehicle: Vehicle | null = null;
  let bestImpact = -1;
  let bestOx = 0, bestOz = 0;
  let yawKick = 0;
  let scraping = false;
  let anyGlancing = false;
  let anySquare = false;
  let squareFloor = Number.POSITIVE_INFINITY;
  let anyTouch = false;

  for (const vehicle of traffic.vehicles) {
    if (wrecksOnly && !vehicle.flying) continue;
    if ((vehicle.hitCooldown ?? 0) > 0) continue;
    const hit = touching(rammerBody, vehicle.body);
    if (!hit) continue;
    anyTouch = true;
    const wasDriving = !vehicle.flying;
    const share = rammerBody.mass / (rammerBody.mass + vehicle.body.mass);
    const relVx = rammerBody.velocity.x - vehicle.body.velocity.x;
    const relVz = rammerBody.velocity.z - vehicle.body.velocity.z;
    const dx = rammerBody.position.x - vehicle.body.position.x;
    const pushSide = dx === 0 ? (Math.sign(hit.normal.x) || 1) : Math.sign(dx);
    const lateralOverlap = rammerBody.half.x + vehicle.body.half.x - Math.abs(dx);
    const lateralClosing = -(relVx * pushSide);
    const contactClosing = -(relVx * hit.normal.x + relVz * hit.normal.z);
    const sideNormal = Math.abs(hit.normal.x) >= TRAFFIC.scrapeSideNormalMin;
    const glancing = sideNormal || (lateralOverlap >= 0 && lateralOverlap <= TRAFFIC.glancingOverlapMax);
    const sideBrush = wasDriving && glancing && contactClosing < TRAFFIC.scrapeToWreckImpact;

    if (sideBrush) {
      if (sideNormal) {
        rammerBody.position.x += hit.normal.x * hit.depth * (1 - share);
        rammerBody.position.z += hit.normal.z * hit.depth * (1 - share);
        vehicle.lateral -= hit.normal.x * hit.depth * share;
        vehicle.distance -= hit.normal.z * hit.depth * share;
      } else {
        const sep = Math.max(lateralOverlap, 0.02) + 0.02;
        rammerBody.position.x += pushSide * sep * (1 - share);
        vehicle.lateral -= pushSide * sep * share;
      }
      const scrapeClosing = Math.max(lateralClosing, contactClosing);
      if (scrapeClosing > 0) {
        scraping = true;
        vehicle.latVel -= pushSide * Math.min(Math.max(scrapeClosing, TRAFFIC.scrapeShove), 8) * share;
        vehicle.steerYaw = clamp(vehicle.steerYaw - pushSide * 0.08 * share, -TRAFFIC.laneChangeMaxYaw, TRAFFIC.laneChangeMaxYaw);
        rammerBody.velocity.x += pushSide * Math.min(scrapeClosing * (1.1 - share * 0.5) + 1.0, TRAFFIC.maxSideDeflect);
        rammerBody.velocity.z *= Math.exp(-TRAFFIC.scrapeFrictionPerSecond * dt);
        const leverZ = hit.point.z - rammerBody.position.z;
        yawKick += clamp(-leverZ * pushSide * Math.max(scrapeClosing, 1.5) * TRAFFIC.scrapeYawKick, -TRAFFIC.maxScrapeYawRate, TRAFFIC.maxScrapeYawRate) * dt;
      }
      hold(vehicle);
      const effectiveImpact = lateralClosing > 0 ? Math.max(0.5, Math.min(Math.max(lateralClosing, 0.5), 4.5)) : 0;
      if (effectiveImpact > bestImpact) {
        bestImpact = effectiveImpact;
        bestVehicle = vehicle;
        bestOx = -(pushSide * nx);
        bestOz = -(pushSide * nz);
      }
      continue;
    }

    if (glancing) {
      anyGlancing = true;
      if (wasDriving) setFlying(vehicle);
      vehicle.hitCooldown = TRAFFIC.wreckHitCooldown;
      const sep = Math.max(lateralOverlap, 0.05) + 0.04;
      rammerBody.position.x += pushSide * sep * (1 - share);
      vehicle.body.position.x -= pushSide * sep * share;
      const shoveSide = Math.min(Math.max(lateralClosing, TRAFFIC.glancingShoveMinClosing) * TRAFFIC.glancingShoveGain + TRAFFIC.glancingShoveBase, TRAFFIC.glancingShoveMax);
      const shoveAlong = Math.max(0, startAlong - vehicle.body.velocity.z) * 0.35;
      applyImpulse(vehicle.body, hit.point, vec(-pushSide * vehicle.body.mass * shoveSide, vehicle.body.mass * 2.2, vehicle.body.mass * shoveAlong));
      vehicle.distance = vehicle.body.position.z;
      vehicle.lateral = vehicle.body.position.x;
      rammerBody.velocity.x += pushSide * Math.min(Math.max(lateralClosing, 2) * 0.55 + 1.5, TRAFFIC.maxSideDeflect);
      rammerBody.velocity.z *= TRAFFIC.glancingSpeedKeep;
      const leverZ = hit.point.z - rammerBody.position.z;
      yawKick += clamp(-Math.sign(leverZ || 1) * pushSide * TRAFFIC.glancingYawKick, -TRAFFIC.glancingYawKick, TRAFFIC.glancingYawKick);
      const effectiveImpact = Math.max(4, Math.min(Math.hypot(lateralClosing, relVz * 0.25), 14));
      if (effectiveImpact > bestImpact) {
        bestImpact = effectiveImpact;
        bestVehicle = vehicle;
        bestOx = -(pushSide * nx);
        bestOz = -(pushSide * nz);
      }
      continue;
    }

    if (wasDriving) setFlying(vehicle);
    const impact = collide(rammerBody, vehicle.body, hit);
    if (wasDriving && impact <= 0) {
      vehicle.flying = false;
      vehicle.lateral = vehicle.body.position.x;
      vehicle.distance = vehicle.body.position.z;
      hold(vehicle);
      if (!bestVehicle) {
        bestImpact = 0;
        bestVehicle = vehicle;
        bestOx = -(hit.normal.x * nx + hit.normal.z * rammer.tx);
        bestOz = -(hit.normal.x * nz + hit.normal.z * rammer.tz);
      }
      continue;
    }
    anySquare = true;
    squareFloor = Math.min(squareFloor, TRAFFIC.ramSpeedFloor[vehicle.kind]);
    vehicle.hitCooldown = TRAFFIC.wreckHitCooldown;
    if (vehicle.flying) {
      if (Math.abs(dx) > 0.15) vehicle.body.velocity.x -= pushSide * Math.min(impact * 0.25, 6);
      vehicle.distance = vehicle.body.position.z;
      vehicle.lateral = vehicle.body.position.x;
    }
    const leverX = hit.point.x - rammerBody.position.x;
    const leverZ = hit.point.z - rammerBody.position.z;
    const torque = (leverZ * hit.normal.x - leverX * hit.normal.z) * Math.max(impact, 1) * TRAFFIC.ramYawKick;
    yawKick += clamp(torque, -TRAFFIC.maxYawKick, TRAFFIC.maxYawKick);
    const normalLen = Math.hypot(hit.normal.x, hit.normal.z) || 1;
    const ox = -(hit.normal.x * nx + hit.normal.z * rammer.tx) / normalLen;
    const oz = -(hit.normal.x * nz + hit.normal.z * rammer.tz) / normalLen;
    const recordedImpact = Math.max(impact, 0.25);
    if (recordedImpact > bestImpact) {
      bestImpact = recordedImpact;
      bestVehicle = vehicle;
      bestOx = ox;
      bestOz = oz;
    }
  }

  if (!anyTouch || !bestVehicle) return null;
  let dvAcross = rammerBody.velocity.x - startAcross;
  let dvAlong = rammerBody.velocity.z - startAlong;
  if (rammer.speedFloor !== false && startAlong > 8) {
    if (anySquare && squareFloor < 1) {
      const minAlong = startAlong * squareFloor;
      if (startAlong + dvAlong < minAlong) dvAlong = minAlong - startAlong;
    } else if (anyGlancing) {
      const minAlong = startAlong * TRAFFIC.glancingSpeedKeep;
      if (startAlong + dvAlong < minAlong) dvAlong = minAlong - startAlong;
    }
  }
  rammer.vx += dvAcross * nx + dvAlong * rammer.tx;
  rammer.vz += dvAcross * nz + dvAlong * rammer.tz;
  const sepAcross = rammerBody.position.x - rammer.lateral;
  const sepAlong = rammerBody.position.z - rammer.distance;
  return {
    vehicle: bestVehicle,
    impact: bestImpact,
    nx: bestOx,
    nz: bestOz,
    pushX: sepAcross * nx + sepAlong * rammer.tx,
    pushZ: sepAcross * nz + sepAlong * rammer.tz,
    yawKick: clamp(yawKick, -TRAFFIC.maxYawKick, TRAFFIC.maxYawKick),
    scraping: scraping && !anySquare && !anyGlancing,
  };
}

export function resolveCarTraffic(traffic: Traffic, car: CarState, track: Track, isRider: boolean, wrecksOnly: boolean, dt: number = 1 / 120): Ram | null {
  const along = sampleAt(track, car.trackIndex);
  const yawOffset = wrapAngle(car.yaw - Math.atan2(along.tx, along.tz));
  const rammer: Rammer = { distance: car.distance, lateral: car.lateral, tx: along.tx, tz: along.tz, ...(isRider ? TRAFFIC.rammer.rider : TRAFFIC.rammer.car), yawOffset, speedFloor: !isRider, vx: car.vx, vz: car.vz };
  const hit = ramTraffic(traffic, rammer, wrecksOnly, dt);
  if (!hit) return null;
  car.vx = rammer.vx;
  car.vz = rammer.vz;
  car.x += hit.pushX;
  car.z += hit.pushZ;
  car.yawRate += hit.yawKick;
  const loc = locate(track, car.x, car.z, car.trackIndex);
  const clamped = sampleAt(track, loc.index);
  const wallLimit = Math.max(0, track.wallOffset - carWallReach(car.yaw, clamped.nx, clamped.nz, clamped.curvature));
  if (Math.abs(loc.lateral) > wallLimit) {
    const over = Math.abs(loc.lateral) - wallLimit;
    const side = Math.sign(loc.lateral);
    car.x -= clamped.nx * side * over;
    car.z -= clamped.nz * side * over;
    car.lateral = side * wallLimit;
  } else {
    car.lateral = loc.lateral;
  }
  let advanced = loc.progress - car.progress;
  if (advanced > track.length / 2) advanced -= track.length;
  if (advanced < -track.length / 2) advanced += track.length;
  car.distance += advanced;
  car.progress = loc.progress;
  car.trackIndex = loc.index;
  car.wallContact = car.wallContact || hit.scraping;
  strikeCar(car, hit.impact, hit.nx, hit.nz);
  return hit;
}

export function checkNearMisses(traffic: Traffic, playerDistance: number, playerLateral: number, playerSpeed: number): NearMiss[] {
  if (playerSpeed < TRAFFIC.nearMissMinSpeed) return [];
  const misses: NearMiss[] = [];
  for (const vehicle of traffic.vehicles) {
    if (vehicle.flying || vehicle.nearMissed) continue;
    const box = vehicleBox(vehicle);
    if (Math.abs(vehicle.distance - playerDistance) > box.length / 2 + TRAFFIC.nearMissAlong) continue;
    const sideClearance = Math.abs(vehicle.lateral - playerLateral) - (box.width / 2 + TRAFFIC.rammer.car.halfWidth);
    if (sideClearance < 0.05 || sideClearance > TRAFFIC.nearMissSideGap) continue;
    vehicle.nearMissed = true;
    const streak = (traffic.nearMissStreak ?? 0) + 1;
    traffic.nearMissStreak = streak;
    traffic.nearMissSeconds = TRAFFIC.nearMissStreakSeconds;
    const oncoming = vehicle.direction < 0;
    const base = oncoming ? TRAFFIC.nearMissOncomingPoints : TRAFFIC.nearMissPoints;
    const boostGain = oncoming ? TRAFFIC.nearMissOncomingBoost : TRAFFIC.nearMissBoost;
    misses.push({ vehicle, oncoming, points: base * streak, boostGain, streak });
  }
  return misses;
}

function wreckAhead(wrecks: readonly Vehicle[], vehicle: Vehicle): boolean {
  const box = vehicleBox(vehicle);
  for (const wreck of wrecks) {
    const reach = Math.hypot(wreck.body.half.x, wreck.body.half.z);
    if (Math.abs(wreck.body.position.x - vehicle.lateral) > box.width / 2 + reach) continue;
    const gap = (wreck.body.position.z - vehicle.distance) * vehicle.direction - box.length / 2 - reach;
    if (gap > -reach && gap < TRAFFIC.wreckBrakeGap) return true;
  }
  return false;
}

function adjacentFreeLane(traffic: Traffic, wrecks: readonly Vehicle[], vehicle: Vehicle): number | null {
  if (!traffic.twoWay) return null;
  const sameSide = activeLanes(traffic).filter((lane) => laneDirection(traffic, lane) === vehicle.direction && Math.abs(lane - vehicle.targetLane) > 0.5);
  for (const candidate of sameSide) {
    const blockedByCar = traffic.vehicles.some((other) => other !== vehicle && !other.flying && Math.abs(other.lateral - candidate) < TRAFFIC.laneTolerance && alongGap(vehicle, other) < TRAFFIC.overtakeClearGap);
    if (blockedByCar) continue;
    const blockedByWreck = wrecks.some((wreck) => Math.abs(wreck.body.position.x - candidate) < vehicleBox(vehicle).width + 1.5 && Math.abs(wreck.body.position.z - vehicle.distance) < TRAFFIC.wreckBrakeGap);
    if (!blockedByWreck) return candidate;
  }
  return null;
}

function drive(traffic: Traffic, wrecks: readonly Vehicle[], vehicle: Vehicle, dt: number, curvatureAt: CurvatureLookup | null): void {
  const previousPace = vehicle.pace;
  let desiredPace = vehicle.speed;
  if (curvatureAt) {
    const curve = Math.abs(curvatureAt(vehicle.distance + 18 * vehicle.direction));
    if (curve > 0.002) desiredPace = Math.min(desiredPace, Math.max(TRAFFIC.minCornerSpeed, Math.sqrt(TRAFFIC.cornerLatAccel / curve)));
  }

  let blockedBySlower = false;
  for (const other of traffic.vehicles) {
    if (other === vehicle || other.flying || other.direction !== vehicle.direction) continue;
    if (Math.abs(other.lateral - vehicle.lateral) > TRAFFIC.laneTolerance) continue;
    const ahead = (other.distance - vehicle.distance) * vehicle.direction;
    if (ahead <= 0) continue;
    const gap = alongGap(vehicle, other);
    if (gap < TRAFFIC.overtakeTriggerGap && other.pace + 1.2 < vehicle.speed) blockedBySlower = true;
    if (gap < TRAFFIC.followZone) {
      const share = clamp((gap - TRAFFIC.followGap) / (TRAFFIC.followZone - TRAFFIC.followGap), 0, 1);
      desiredPace = Math.min(desiredPace, other.pace + (desiredPace - other.pace) * share);
    }
  }

  const wreckInLane = wrecks.length > 0 && wreckAhead(wrecks, vehicle);
  if ((blockedBySlower || wreckInLane) && Math.abs(vehicle.lateral - vehicle.targetLane) < 0.15) {
    const open = adjacentFreeLane(traffic, wrecks, vehicle);
    if (open !== null) vehicle.targetLane = open;
  }
  if (wreckInLane) desiredPace = 0;

  let pace: number;
  if (desiredPace < vehicle.pace) {
    const decel = wreckInLane ? TRAFFIC.wreckBrake : TRAFFIC.followBrake;
    pace = Math.max(desiredPace, vehicle.pace - decel * dt);
  } else {
    pace = Math.min(desiredPace, vehicle.pace + TRAFFIC.accel * dt);
  }

  vehicle.braking = pace < previousPace - 0.015 || (wreckInLane && pace < 0.5);
  vehicle.pace = pace;
  vehicle.distance += (vehicle.pace + vehicle.shove) * vehicle.direction * dt;

  const laneError = vehicle.targetLane - vehicle.lateral;
  const latAccel = laneError * TRAFFIC.laneSpring - vehicle.latVel * TRAFFIC.laneDamping;
  vehicle.latVel = clamp(vehicle.latVel + latAccel * dt, -TRAFFIC.maxLaneSpeed, TRAFFIC.maxLaneSpeed);
  vehicle.lateral += vehicle.latVel * dt;
  if (Math.abs(laneError) < 0.01 && Math.abs(vehicle.latVel) < 0.02) {
    vehicle.lateral = vehicle.targetLane;
    vehicle.latVel = 0;
  }
  const targetYaw = Math.abs(vehicle.latVel) > 0.04
    ? clamp(Math.atan2(vehicle.latVel * vehicle.direction, Math.max(vehicle.pace, 5)), -TRAFFIC.laneChangeMaxYaw, TRAFFIC.laneChangeMaxYaw)
    : 0;
  vehicle.steerYaw += (targetYaw - vehicle.steerYaw) * Math.min(1, 10 * dt);

  settle(vehicle.body);
  hold(vehicle);
  vehicle.shove = 0;
}

function knock(traffic: Traffic, wreck: Vehicle, other: Vehicle, launches: Launch[]): void {
  const hit = touching(wreck.body, other.body);
  if (!hit) return;
  const wasDriving = !other.flying;
  if (wasDriving) setFlying(other);
  const impact = collide(wreck.body, other.body, hit);
  if (!wasDriving) return;
  if (impact < TRAFFIC.dominoFrom) {
    other.flying = false;
    other.pace = 0;
    hold(other);
    return;
  }
  const strength = clamp(impact / (TRAFFIC.dominoFrom * 3), 0.35, 1);
  const side = Math.sign(other.body.position.x - wreck.body.position.x) || 1;
  applyImpulse(other.body, other.body.position, vec(0, other.body.mass * TRAFFIC.dominoLift * strength, 0));
  other.body.spin.z -= side * TRAFFIC.dominoRoll * strength;
  launches.push(score(traffic, other, true));
}

export function stepTraffic(traffic: Traffic, riderDistance: number, dt: number, random: TrafficRandom, terrain: Terrain = FLAT_TERRAIN, curvatureAt: CurvatureLookup | null = null): Launch[] {
  const launches: Launch[] = [];
  const measured = clamp((riderDistance - traffic.riderDistance) / dt, 0, TRAFFIC.fastestRider);
  traffic.riderSpeed += (measured - traffic.riderSpeed) * Math.min(1, TRAFFIC.riderSpeedRate * dt);
  traffic.riderDistance = riderDistance;
  traffic.comboSeconds = Math.max(0, traffic.comboSeconds - dt);
  if (traffic.comboSeconds === 0) traffic.combo = 0;
  if ((traffic.nearMissSeconds ?? 0) > 0) {
    traffic.nearMissSeconds = Math.max(0, (traffic.nearMissSeconds ?? 0) - dt);
    if (traffic.nearMissSeconds === 0) traffic.nearMissStreak = 0;
  }
  const wrecks = traffic.vehicles.filter((vehicle) => vehicle.flying);
  for (const vehicle of traffic.vehicles) {
    if ((vehicle.hitCooldown ?? 0) > 0) vehicle.hitCooldown = Math.max(0, (vehicle.hitCooldown ?? 0) - dt);
    if (!vehicle.flying) {
      drive(traffic, wrecks, vehicle, dt, curvatureAt);
      continue;
    }
    stepBody(vehicle.body, terrain, dt);
    vehicle.wreckSeconds += dt;
    vehicle.distance = vehicle.body.position.z;
    vehicle.lateral = vehicle.body.position.x;
  }
  const count = traffic.vehicles.length;
  for (let i = 0; i < count; i++) {
    const wreck = traffic.vehicles[i];
    if (!wreck?.flying || wreck.body.resting) continue;
    for (let j = 0; j < count; j++) {
      const other = traffic.vehicles[j];
      if (!other || other === wreck || (other.flying && !other.body.resting && j < i)) continue;
      knock(traffic, wreck, other, launches);
    }
  }
  for (const vehicle of traffic.vehicles) {
    const behind = riderDistance - vehicle.distance;
    const gone = vehicle.flying
      ? behind > TRAFFIC.dropBehind || vehicle.body.position.y < TRAFFIC.sunkBelow || vehicle.wreckSeconds > TRAFFIC.wreckLongestSeconds || (vehicle.wreckSeconds > TRAFFIC.wreckSeconds && behind > TRAFFIC.wreckBehindRider)
      : behind > TRAFFIC.dropBehind || vehicle.distance > riderDistance + TRAFFIC.oncomingSpawnAhead[1] * 1.4;
    const outrun = !vehicle.flying && vehicle.direction > 0 && -behind > TRAFFIC.outrunAhead && vehicle.pace > traffic.riderSpeed + TRAFFIC.outrunMargin;
    if (outrun) place(traffic, vehicle, riderDistance, TRAFFIC.spawnBehind, random, true);
    else if (gone) place(traffic, vehicle, riderDistance, TRAFFIC.spawnAhead, random);
  }
  return launches;
}
