import type { Chassis } from '../chassis.ts';
import type { CarState } from '../car.ts';
import { clamp, lerp, mod, smoothstep } from '../math.ts';
import { filletRoute, NPC_MOTION, routeReach, steerTowardsYaw, stepNaturalSteer } from './npc-motion.ts';
import { DRIVE } from './drive.ts';
import { MALIBU_OVERPASS } from './malibu.ts';
import { roadIndexAt, roadSample, type Road } from './roads.ts';
import { VEHICLES } from './vehicle-contact.ts';
import { pushOutOfBlocks, type World } from './world.ts';

export const TOWN = {
  signals: [['harbor', 475], ['avenue-0', 315], ['avenue-200', 520], ['street-320', 630], ['coast-loop', 2110]],
  bridge: MALIBU_OVERPASS,
  offsets: [0, 8, 16, 23, 5],
  greenSeconds: 15,
  amberSeconds: 3,
  allRedSeconds: 1.5,
  walkSeconds: 12.5,
  clearSeconds: 4,
  crossWidth: 3.6, sidewalkPad: 25,
  curbHeight: 0.17,
  curbWidth: 0.24,
  sidewalkWidth: 4,
  waitingInset: 0.8,
  stopOffset: 5.4,
  pedestriansPerCrossing: 2,
  walkSpeed: 1.52,
  paceVariation: 0.14,
  sidewalkLeg: 10,
  pedRadius: 0.29,
  pedHeight: 1.76,
  curbRampMetres: 0.68,
  walkLookRate: 3.5,
  fallSeconds: 2.45,
  recoverGrace: 0.9,
  impactFloor: 0.85,
  impulseShare: 0.16,
  maxImpulse: 4.5,
  fallDamping: 4.8,
  carImpactLoss: 0.095,
  carApproach: 50,
  vehicleSpeed: 12,
  highwaySpeed: 19,
  vehicleAccel: 3,
  vehicleDecel: 5,
  vehicleHalfLength: VEHICLES.sedan.halfLength,
  impactSpring: 1.15,
  movingTolerance: 0.005,
  followingDistance: 9,
  loopLateral: 0.55,
  turnaroundSpeed: 3.1,
  turnFromEnds: 28,
  signalApproach: 4,
  playerLaneReach: 2.1,
  traffic: [['harbor', 188, 382, 610], ['avenue-0', 118, 414, 830], ['coast-loop', 580, 2860, 3810], ['avenue-0', 348], ['avenue-0', 375]],
} as const;

export const STREET_CROSSING = {
  halfWidth: TOWN.crossWidth / 2 + 0.54,
  taper: 1.55,
  landingY: 0.023,
  landingEnd: 0.82,
  walkY: TOWN.curbHeight - 0.01,
  roadY: 0.015,
} as const;

export type SignalPhase = 'green' | 'amber' | 'all-red' | 'walk' | 'clear';
export interface SignalState { readonly phase: SignalPhase; readonly remaining: number }
const PHASES: readonly (readonly [SignalPhase, number])[] = [
  ['green', TOWN.greenSeconds], ['amber', TOWN.amberSeconds], ['all-red', TOWN.allRedSeconds],
  ['walk', TOWN.walkSeconds], ['clear', TOWN.clearSeconds],
];
export const SIGNAL_CYCLE = PHASES.reduce((total, [, length]) => total + length, 0);

export interface Crossing {
  readonly road: Road;
  readonly s: number;
  readonly offset: number;
  readonly x: number;
  readonly z: number;
  readonly tx: number;
  readonly tz: number;
  readonly nx: number;
  readonly nz: number;
}

export function townFrame(road: Road, distance: number, offset: number = 0): Crossing {
  const sample = roadSample(road, roadIndexAt(road, distance));
  return { road, s: sample.s, offset, x: sample.x, z: sample.z, tx: sample.tx, tz: sample.tz, nx: sample.nx, nz: sample.nz };
}

export function townCrossings(world: Pick<World, 'roads'>): Crossing[] {
  return TOWN.signals.flatMap(([id, distance], index) => {
    const road = world.roads.find((candidate) => candidate.id === id);
    return road ? [townFrame(road, distance, TOWN.offsets[index] ?? 0)] : [];
  });
}

export function townBridge(world: Pick<World, 'roads'>): Crossing | null {
  const road = world.roads.find((candidate) => candidate.id === TOWN.bridge.road);
  return road ? townFrame(road, TOWN.bridge.at) : null;
}

export function signalAt(seconds: number, offset: number): SignalState {
  let t = mod(seconds + offset, SIGNAL_CYCLE);
  for (const [phase, length] of PHASES) {
    if (t < length) return { phase, remaining: length - t };
    t -= length;
  }
  return { phase: 'green', remaining: TOWN.greenSeconds };
}

export interface WalkPoint { readonly x: number; readonly z: number; readonly needsWalk: boolean; readonly y: number }
export interface PedestrianBody {
  x: number; z: number; y: number; yaw: number; stride: number; walking: boolean; waiting: boolean;
  down: number; grace: number; vx: number; vz: number;
  speed?: number; turnRate?: number; lookYaw?: number; talking?: number;
}

export interface Pedestrian extends PedestrianBody {
  readonly crossing: Crossing;
  readonly route: readonly WalkPoint[];
  readonly cruiseSpeed: number;
  speed: number;
  turnRate: number;
  next: number; crossingStarted: boolean;
}

export function crossingPoint(crossing: Crossing, lateral: number, longitudinal: number): { x: number; z: number } {
  return { x: crossing.x + crossing.nx * lateral + crossing.tx * longitudinal, z: crossing.z + crossing.nz * lateral + crossing.tz * longitudinal };
}

export function createPedestrian(crossing: Crossing, index: number): Pedestrian {
  const sign = index % 2 === 0 ? 1 : -1;
  const curb = crossing.road.halfWidth + TOWN.waitingInset;
  const outer = curb + 1.05;
  const offset = sign * TOWN.waitingInset;
  const street = crossing.road.kind === 'street';
  const landingY = street ? STREET_CROSSING.landingY : TOWN.curbHeight;
  const walkY = street ? STREET_CROSSING.walkY : TOWN.curbHeight;
  const pt = (lat: number, along: number, y: number, needsWalk = false): WalkPoint => ({
    ...crossingPoint(crossing, lat, along), y, needsWalk,
  });
  const near = pt(sign * curb, offset, landingY, false);
  const far = pt(-sign * curb, offset, landingY, true);
  const farOut = pt(-sign * outer, offset - sign * 2.2, walkY, false);
  const endOuter = pt(-sign * outer, offset - sign * TOWN.sidewalkLeg, walkY, false);
  const endInner = pt(-sign * curb, offset - sign * TOWN.sidewalkLeg, walkY, false);
  const farReturn = pt(-sign * curb, offset, landingY, false);
  const nearReturn = pt(sign * curb, offset, landingY, true);
  const nearOut = pt(sign * outer, offset + sign * 2.2, walkY, false);
  const startOuter = pt(sign * outer, offset + sign * TOWN.sidewalkLeg, walkY, false);
  const startInner = pt(sign * curb, offset + sign * TOWN.sidewalkLeg, walkY, false);
  const raw = [{ ...near, keep: true }, far, farOut, endOuter, endInner, farReturn, nearReturn, nearOut, startOuter, startInner];
  const smoothed = filletRoute(raw, 0.85, true).map((p): WalkPoint => ({
    x: p.x, z: p.z, y: p.y ?? walkY, needsWalk: p.needsWalk ?? false,
  }));
  const first = smoothed[0] ?? near;
  const last = smoothed[smoothed.length - 1] ?? startInner;
  const cruiseSpeed = TOWN.walkSpeed + (index % 2) * TOWN.paceVariation;
  return {
    crossing, route: smoothed,
    cruiseSpeed, speed: 0, turnRate: 0, ...last,
    yaw: Math.atan2(first.x - last.x, first.z - last.z), stride: 0, walking: false, waiting: false,
    next: 0, crossingStarted: false, down: 0, grace: 0, vx: 0, vz: 0,
  };
}

export function stepPedestrianFall(ped: PedestrianBody, dt: number): boolean {
  ped.grace = Math.max(0, ped.grace - dt);
  ped.walking = false;
  ped.waiting = false;
  if (ped.down > 0) {
    ped.down = Math.max(0, ped.down - dt);
    ped.speed = 0;
    ped.turnRate = 0;
    const decay = Math.exp(-TOWN.fallDamping * dt);
    ped.vx *= decay;
    ped.vz *= decay;
    ped.x += ped.vx * dt;
    ped.z += ped.vz * dt;
    return true;
  }
  return false;
}

export function stepPedestrian(ped: Pedestrian, signal: SignalState, dt: number): void {
  if (stepPedestrianFall(ped, dt)) return;
  const goal = ped.route[ped.next];
  if (!goal) return;
  const dx = goal.x - ped.x, dz = goal.z - ped.z;
  const distance = Math.hypot(dx, dz);
  if (goal.needsWalk && !ped.crossingStarted) {
    if (signal.phase !== 'walk' || signal.remaining + TOWN.clearSeconds < distance / ped.cruiseSpeed) {
      ped.speed = Math.max(0, ped.speed - NPC_MOTION.decel * dt);
      const desiredYaw = distance > 1e-4 ? Math.atan2(dx, dz) : ped.yaw;
      const turned = steerTowardsYaw(ped.yaw, ped.turnRate, desiredYaw, NPC_MOTION.maxTurnRate * 0.85, dt);
      ped.yaw = turned.yaw;
      ped.turnRate = turned.turnRate;
      const pivoting = Math.abs(ped.turnRate) > NPC_MOTION.pivotTurnThreshold;
      if (pivoting) ped.stride += Math.abs(ped.turnRate) * NPC_MOTION.pivotStepPerRad * dt;
      ped.walking = pivoting;
      ped.waiting = !pivoting;
      return;
    }
    ped.crossingStarted = true;
  }
  const following = ped.route[(ped.next + 1) % ped.route.length];
  const stopping = Boolean(following?.needsWalk && !ped.crossingStarted);
  const res = stepNaturalSteer(ped, {
    targetX: goal.x,
    targetZ: goal.z,
    cruiseSpeed: ped.cruiseSpeed,
    stopping,
    maxTurnRate: NPC_MOTION.maxTurnRate,
    reach: routeReach(ped.route, ped.next),
  }, dt);
  const c = ped.crossing;
  const lateral = Math.abs((ped.x - c.x) * c.nx + (ped.z - c.z) * c.nz);
  const along = Math.abs((ped.x - c.x) * c.tx + (ped.z - c.z) * c.tz);
  const ramp = smoothstep(STREET_CROSSING.halfWidth, STREET_CROSSING.halfWidth + STREET_CROSSING.taper, along);
  const walkY = c.road.kind === 'street' ? lerp(STREET_CROSSING.landingY, STREET_CROSSING.walkY, ramp) : goal.y;
  ped.y = lerp(STREET_CROSSING.roadY, walkY, smoothstep(c.road.halfWidth - TOWN.curbRampMetres / 2, c.road.halfWidth + TOWN.curbRampMetres / 2, lateral));
  if (res.arrived) {
    ped.next = (ped.next + 1) % ped.route.length;
    ped.crossingStarted = false;
  }
}

function segmentDistanceSquared(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / Math.max(dx * dx + dz * dz, 1e-8), 0, 1);
  return (px - ax - dx * t) ** 2 + (pz - az - dz * t) ** 2;
}

export function bumpPedestrian(ped: PedestrianBody, car: CarState, fromX: number, fromZ: number, bottom: number): boolean {
  const speed = Math.hypot(car.vx, car.vz);
  if (ped.down > 0 || ped.grace > 0 || bottom > ped.y + TOWN.pedHeight || speed < TOWN.impactFloor) return false;
  let nearest = Infinity;
  for (const offset of DRIVE.bodyOffsets) {
    const fx = Math.sin(car.yaw) * offset, fz = Math.cos(car.yaw) * offset;
    nearest = Math.min(nearest, segmentDistanceSquared(ped.x, ped.z, fromX + fx, fromZ + fz, car.x + fx, car.z + fz));
  }
  if (nearest > (DRIVE.bodyRadius + TOWN.pedRadius) ** 2) return false;
  const impulse = Math.min(TOWN.maxImpulse, speed * TOWN.impulseShare);
  ped.vx = car.vx / speed * impulse;
  ped.vz = car.vz / speed * impulse;
  ped.down = TOWN.fallSeconds;
  ped.grace = TOWN.fallSeconds + TOWN.recoverGrace;
  car.vx *= 1 - TOWN.carImpactLoss;
  car.vz *= 1 - TOWN.carImpactLoss;
  return true;
}

export interface TownCar {
  taken?: boolean;
  structure?: Chassis;
  integrity?: number;
  readonly ambulance?: boolean;
  readonly road: Road;
  readonly paint: number;
  s: number; speed: number; turn: number; direction: 1 | -1; x: number; z: number; yaw: number; braking: boolean;
  offsetX: number; offsetZ: number; shoveX: number; shoveZ: number;
}

const PAINTS = [0x828d88, 0x572d30, 0x494b53, 0xaba091, 0x2c4654] as const;

function poseTraffic(car: TownCar): void {
  const coordinate = car.s / car.road.spacing;
  const at = Math.floor(coordinate), t = coordinate - at;
  const a = roadSample(car.road, at), b = roadSample(car.road, at + 1);
  const nx = lerp(a.nx, b.nx, t), nz = lerp(a.nz, b.nz, t);
  const tx = lerp(a.tx, b.tx, t), tz = lerp(a.tz, b.tz, t);
  const lane = car.road.halfWidth * TOWN.loopLateral * car.direction;
  const lateral = -lane * Math.cos(car.turn), ahead = lane * Math.sin(car.turn);
  car.x = lerp(a.x, b.x, t) + nx * lateral + tx * ahead + car.offsetX;
  car.z = lerp(a.z, b.z, t) + nz * lateral + tz * ahead + car.offsetZ;
  car.yaw = Math.atan2((tx * Math.cos(car.turn) + nx * Math.sin(car.turn)) * car.direction, (tz * Math.cos(car.turn) + nz * Math.sin(car.turn)) * car.direction);
}

export function createTownTraffic(world: World): TownCar[] {
  return TOWN.traffic.flatMap(([id, ...positions], roadIndex) => {
    const road = world.roads.find((candidate) => candidate.id === id);
    if (!road) return [];
    return positions.map((s, index): TownCar => {
      const car: TownCar = { road, s, speed: TOWN.vehicleSpeed, turn: 0, direction: index === 1 ? -1 : 1, x: 0, z: 0, yaw: 0, braking: false, offsetX: 0, offsetZ: 0, shoveX: 0, shoveZ: 0, paint: PAINTS[(index + roadIndex) % PAINTS.length] ?? 0x888888 };
      poseTraffic(car);
      return index === 2 && roadIndex < 2 ? { ...car, ambulance: true, paint: 0xffffff } : car;
    });
  });
}

function signedDistance(car: TownCar, to: number): number {
  const delta = (to - car.s) * car.direction;
  return car.road.closed ? mod(delta, car.road.length) : delta;
}

export function stepTownTraffic(cars: readonly TownCar[], crossings: readonly Crossing[], states: readonly SignalState[], dt: number, player?: { readonly x: number; readonly z: number }, world?: World): void {
  for (const car of cars) {
    if (car.taken || car.integrity === 0) continue;
    settleTraffic(car, dt);
    const road = car.road;
    if (car.turn > 0) {
      car.turn += TOWN.turnaroundSpeed * dt / (road.halfWidth * TOWN.loopLateral);
      if (car.turn >= Math.PI) {
        car.turn = 0;
        car.direction = car.direction > 0 ? -1 : 1;
      }
      poseTraffic(car);
      confineTraffic(car, world);
      continue;
    }
    const cruise = road.kind === 'highway' ? TOWN.highwaySpeed : TOWN.vehicleSpeed;
    let stop = Number.POSITIVE_INFINITY;
    for (let i = 0; i < crossings.length; i++) {
      const crossing = crossings[i], state = states[i];
      if (crossing?.road !== road || !state || state.phase === 'green') continue;
      const distance = signedDistance(car, crossing.s - car.direction * (TOWN.stopOffset + TOWN.vehicleHalfLength));
      if (distance >= 0 && distance < TOWN.carApproach) stop = Math.min(stop, distance);
    }
    for (const other of cars) {
      if (other.taken || other === car || other.road !== road || other.direction !== car.direction) continue;
      const gap = signedDistance(car, other.s);
      if (gap > 0) stop = Math.min(stop, Math.max(0, gap - TOWN.followingDistance));
    }
    if (player) {
      const dx = player.x - car.x, dz = player.z - car.z;
      const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
      const ahead = dx * fx + dz * fz;
      if (ahead > 0 && ahead < TOWN.carApproach && Math.abs(dx * fz - dz * fx) < TOWN.playerLaneReach) {
        stop = Math.min(stop, Math.max(0, ahead - TOWN.followingDistance));
      }
    }
    const terminal = car.direction > 0 ? road.length - TOWN.turnFromEnds : TOWN.turnFromEnds;
    const toEnd = Math.max(0, (terminal - car.s) * car.direction);
    const endPace = road.closed ? cruise : Math.sqrt(TOWN.turnaroundSpeed ** 2 + 2 * TOWN.vehicleDecel * toEnd);
    const tyreGrip = car.structure?.wheels.reduce((grip, w) => grip * (0.55 + 0.45 * w.pressure), 1) ?? 1;
    const pace = Math.min(cruise * tyreGrip, endPace, Math.sqrt(2 * TOWN.vehicleDecel * stop));
    car.braking = pace + 0.1 < car.speed || stop < TOWN.signalApproach;
    car.speed += clamp(pace - car.speed, -TOWN.vehicleDecel * dt, TOWN.vehicleAccel * dt);
    car.s += Math.min(stop, car.speed * dt) * car.direction;
    if (road.closed) car.s = mod(car.s, road.length);
    else if ((car.s - terminal) * car.direction >= 0) {
      car.s = terminal;
      car.speed = TOWN.turnaroundSpeed;
      car.turn = TOWN.turnaroundSpeed * dt / (road.halfWidth * TOWN.loopLateral);
    }
    poseTraffic(car);
    confineTraffic(car, world);
  }
}

function settleTraffic(car: TownCar, dt: number): void {
  const spring = TOWN.impactSpring, keep = Math.exp(-spring * dt);
  const x = (car.shoveX + spring * car.offsetX) * dt, z = (car.shoveZ + spring * car.offsetZ) * dt;
  car.offsetX = (car.offsetX + x) * keep;
  car.offsetZ = (car.offsetZ + z) * keep;
  car.shoveX = (car.shoveX - spring * x) * keep;
  car.shoveZ = (car.shoveZ - spring * z) * keep;
}

function confineTraffic(car: TownCar, world: World | undefined): void {
  if (!world || Math.hypot(car.offsetX, car.offsetZ) < TOWN.movingTolerance) return;
  const { halfWidth, halfLength, height } = car.ambulance ? VEHICLES.ambulance : VEHICLES.sedan;
  const push = pushOutOfBlocks(world, car.x, car.z, Math.hypot(halfWidth, halfLength), 0, height, { yaw: car.yaw, halfWidth, halfLength });
  if (!push) return;
  car.x += push.x; car.z += push.z;
  car.offsetX += push.x; car.offsetZ += push.z;
  const into = Math.min(0, car.shoveX * push.nx + car.shoveZ * push.nz);
  car.shoveX -= into * push.nx; car.shoveZ -= into * push.nz;
}
