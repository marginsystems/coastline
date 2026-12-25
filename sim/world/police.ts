import { interceptRoute, pursuitTarget, type PursuitPlan } from './pursuit-route.ts';
import { driveRoadCar, laneTarget } from './road-driver.ts';
import { CHASSIS, createChassis, strikeBody, wheelAt, type Chassis } from '../chassis.ts';
import { strikeCar, type CarState } from '../car.ts';
import { clamp, wrapAngle } from '../math.ts';
import { isSegmentBlockedBySmoke, type SmokeCloud } from '../throwables.ts';
import {
  computeFlankTarget,
  createPursuitTactics,
  PURSUIT_TACTICS,
  resetPursuitTactics,
  stepPursuitTactics,
  type AheadRoadPoint,
  type PursuitDispatchTone,
  type PursuitTacticsState,
} from './pursuit-tactics.ts';
import { roadIndexAt, roadPointAt, roadSample, type Road } from './roads.ts';
import { exchangeMomentum, obbOverlap, VEHICLES } from './vehicle-contact.ts';
import { responseTarget } from './emergency-traffic.ts';
import type { RoadUser } from './road-users.ts';
import { groundHeight, nearestRoadTo, pushOutOfBlocks, type World } from './world.ts';

export { obbOverlap } from './vehicle-contact.ts';

export type CopMode = 'patrol' | 'chase' | 'returning' | 'wrecked';

export interface Cop {
  plan?: PursuitPlan;
  pursuingLocal?: boolean;
  deployed?: boolean;
  crewless?: boolean;
  watched?: boolean;
  relief?: boolean;
  empStallSeconds?: number;
  structure?: Chassis;
  readonly id: number;
  x: number;
  z: number;
  yaw: number;
  prevX: number;
  prevZ: number;
  prevYaw: number;
  speed: number;
  slip: number;
  yawRate?: number;
  shoveTimer?: number;
  returningPose?: import('./contact-return.ts').ContactReturn;
  steer?: number;
  braking?: boolean;
  mode: CopMode;
  road: Road;
  s: number;
  dir: 1 | -1;
  health: number;
  wreckSeconds: number;
  hitCooldown: number;
  reverseSeconds: number;
  stuckSeconds: number;
  readonly home: { readonly road: Road; readonly s: number };
}

export interface Heat {
  level: number;
  points: number;
  chaseSeconds: number;
  nextEscalation: number;
  evadeSeconds: number;
  bustSeconds: number;
  pullOverSeconds: number;
  wrongLaneSeconds: number;
  ticketGraceSeconds: number;
  lastCrime: Crime;
}

export interface Police {
  pedestrianHit?: readonly [number, number, number, number, number];
  localContacts?: boolean;
  report?: (crime: Crime) => void;
  readonly cops: Cop[];
  readonly heat: Heat;
  readonly tactics: PursuitTacticsState;
  nextId: number;
  recruitRetry?: number;
}

export interface PoliceStealthContext {
  readonly shelter: number;
  readonly headlightsOff: boolean;
}

export type Crime = 'hit-cop' | 'wrecked-cop' | 'hit-traffic' | 'speeding' | 'wrong-lane' | 'jump' | 'chase';

export type PoliceEvent =
  | { readonly kind: 'wanted'; readonly level: number; readonly crime: Crime }
  | { readonly kind: 'heat'; readonly points: number; readonly crime: Crime }
  | { readonly kind: 'cop-hit'; readonly cop: Cop; readonly impact: number }
  | { readonly kind: 'cop-wrecked'; readonly cop: Cop }
  | { readonly kind: 'ticket'; readonly fine: number; readonly crime: Crime }
  | { readonly kind: 'escaped'; readonly level: number }
  | { readonly kind: 'busted' }
  | { readonly kind: 'dispatch'; readonly line: string; readonly tone: PursuitDispatchTone }
  | { readonly kind: 'spike-hit'; readonly count: number };

export const POLICE = {
  patrolSpeed: 13,
  dismountDistance: 10, stopForFoot: 7,
  laneShare: 0.45,
  chaseSpeeds: [0, 29, 34, 39, 44, 50],
  maxChasers: [0, 1, 2, 3, 4, 5],
  maxCops: 14,
  accel: 9.2,
  brake: 26,
  cornerSpeed: 13.5,
  sharpTurn: 0.45,
  turnRate: 1.85,
  lead: 0.5,
  backOffShare: 0.65,
  radius: 1.3,
  bodyOffsets: [1.2, -1.2],
  playerHalfWidth: VEHICLES.coupe.halfWidth,
  playerHalfLength: VEHICLES.coupe.halfLength,
  copHalfWidth: VEHICLES.cruiser.halfWidth,
  copHalfLength: VEHICLES.cruiser.halfLength,
  slipDamping: 2.8,
  patrolRecentering: 1.3,
  hitFrom: 3,
  hardHit: 9,
  health: 3,
  burnIgniteShare: 0.22,
  burnSeconds: 6,
  hitCooldownSeconds: 2.0,
  wreckSeconds: 25,
  sightRange: 115,
  sightPerLevel: 12,
  evadeSeconds: 5.5,
  evadePerLevel: 1.5,
  bustRadius: 8,
  bustSpeed: 9,
  bustSeconds: 4,
  bustRecovery: 1.2,
  bustMaxCops: 3,
  bustTouchBonus: 1,
  bustTouchGap: 4.8,
  enforceRange: 48,
  speedLimit: 30,
  wrongLaneMinSpeed: 8,
  wrongLaneOffset: 1.4,
  wrongLaneAlign: 0.55,
  wrongLaneEdgeMargin: 0.3,
  wrongLaneGraceSeconds: 0.65,
  wrongLaneDecayRate: 2,
  pullOverBehind: 7.5,
  pullOverSpeed: 3.5,
  pullOverRadius: 20,
  pullOverSeconds: 2.2,
  pullOverRecovery: 1.2,
  pullOverStopMargin: 1.5,
  pullOverApproachGain: 2.5,
  ticketFine: 250,
  ticketGraceSeconds: 5,
  witnessRange: 70,
  spawnBehind: [170, 260],
  spawnAheadShare: 0.2,
  spawnAheadMinLevel: 2,
  spawnSpeedShare: 0.8,
  leashMetres: 420,
  recruitRange: 650,
  recruitRetrySeconds: 0.25,
  stuckSpeed: 2.5,
  stuckSeconds: 1.6,
  reverseSeconds: 1.1,
  reverseSpeed: -8,
  rejoinMetres: 4,
  escalateEverySeconds: 35,
  roadblockLookaheadMetres: 88,
  roadblockMinSpeed: 7,
  roadblockMaxRoadGap: 18,
  roadNameTolerance: 8,
  thresholds: [1, 5, 11, 19, 30],
  points: { 'hit-cop': 1, 'wrecked-cop': 4, 'hit-traffic': 1, speeding: 1, 'wrong-lane': 1, jump: 1, chase: 2 } satisfies Record<Crime, number>,
} as const;

export function levelFor(points: number): number {
  let level = 0;
  for (const threshold of POLICE.thresholds) if (points >= threshold) level++;
  return level;
}

export const sightRange = (level: number): number => POLICE.sightRange + POLICE.sightPerLevel * level;
export const evadeNeeded = (level: number): number => POLICE.evadeSeconds + POLICE.evadePerLevel * level;

function patrolPose(cop: Cop): void {
  const sample = roadPointAt(cop.road, cop.s);
  const lateral = -cop.dir * cop.road.halfWidth * POLICE.laneShare;
  cop.x = sample.x + sample.nx * lateral;
  cop.z = sample.z + sample.nz * lateral;
  cop.yaw = Math.atan2(sample.tx * cop.dir, sample.tz * cop.dir);
}

function snapPrevious(cop: Cop): void {
  cop.prevX = cop.x;
  cop.prevZ = cop.z;
  cop.prevYaw = cop.yaw;
}

const isReinforcement = (cop: Cop, world: World): boolean => cop.id > world.map.patrols.length;

function inSight(cop: Cop, world: World, player: { readonly x: number; readonly z: number }, level: number): boolean {
  if (cop.watched !== undefined) return cop.watched;
  const range = sightRange(level);
  if (Math.hypot(cop.x - player.x, cop.z - player.z) <= range) return true;
  if (isReinforcement(cop, world)) return false;
  const home = roadSample(cop.home.road, roadIndexAt(cop.home.road, cop.home.s));
  return Math.hypot(home.x - player.x, home.z - player.z) <= range;
}

function makeCop(police: Police, road: Road, s: number, dir: 1 | -1): Cop {
  const cop: Cop = {
    id: police.nextId++, x: 0, z: 0, yaw: 0, prevX: 0, prevZ: 0, prevYaw: 0, speed: POLICE.patrolSpeed, slip: 0, mode: 'patrol', road, s, dir, health: POLICE.health,
    wreckSeconds: 0, hitCooldown: 0, reverseSeconds: 0, stuckSeconds: 0, home: { road, s },
  };
  patrolPose(cop);
  snapPrevious(cop);
  return cop;
}

export function restoreCruiser(police: Police, world: World, id: number, x: number, z: number, dir: number) {
  const existing = police.cops.find(c => c.id === id);
  if (existing) return existing;
  if (id <= 0 || id > 1000000 || police.cops.length >= world.map.patrols.length + 32) return;
  const hit = nearestRoadTo(world, x, z);
  if (!hit) return;
  const cop = { ...makeCop(police, hit.road, roadSample(hit.road, hit.index).s, dir === -1 ? -1 : 1), id };
  police.cops.push(cop);
  police.nextId = Math.max(police.nextId, id + 1);
  return cop;
}

export function createPolice(world: World): Police {
  const police: Police = {
    cops: [],
    heat: {
      level: 0, points: 0, chaseSeconds: 0, nextEscalation: POLICE.escalateEverySeconds,
      evadeSeconds: 0, bustSeconds: 0, pullOverSeconds: 0, wrongLaneSeconds: 0, ticketGraceSeconds: 0, lastCrime: 'speeding',
    },
    tactics: createPursuitTactics(),
    nextId: 1,
  };
  world.map.patrols.forEach((patrol, i) => {
    const road = world.roads.find((candidate) => candidate.id === patrol.road);
    if (road) police.cops.push(makeCop(police, road, patrol.at, i % 2 === 0 ? 1 : -1));
  });
  return police;
}

export function clearHeat(police: Police, world: World, player: { x: number; z: number }): void {
  const heat = police.heat;
  heat.level = 0;
  heat.points = 0;
  heat.chaseSeconds = 0;
  police.recruitRetry = 0;
  heat.nextEscalation = POLICE.escalateEverySeconds;
  heat.evadeSeconds = 0;
  heat.bustSeconds = 0;
  heat.pullOverSeconds = 0;
  heat.wrongLaneSeconds = 0;
  resetPursuitTactics(police.tactics);
  for (const cop of police.cops) {
    if (cop.mode !== 'chase') continue;
    if (cop.deployed || inSight(cop, world, player, 0)) cop.mode = 'returning';
    else sendHome(cop);
  }
  police.cops.splice(0, police.cops.length, ...police.cops.filter((cop) => cop.id <= world.map.patrols.length || cop.mode === 'returning' || cop.mode === 'wrecked'));
}

function sendHome(cop: Cop): void {
  if (cop.mode === 'wrecked' || cop.crewless) cop.structure = createChassis('cruiser');
  cop.deployed = cop.crewless = false;
  cop.relief = true;
  cop.wreckSeconds = 0;
  delete cop.plan;
  cop.mode = 'patrol';
  cop.road = cop.home.road;
  cop.s = cop.home.s;
  cop.speed = POLICE.patrolSpeed;
  cop.slip = 0;
  cop.steer = 0; cop.yawRate = 0;
  cop.health = POLICE.health;
  cop.reverseSeconds = 0;
  cop.stuckSeconds = 0;
  patrolPose(cop);
  snapPrevious(cop);
}

export function reportCrime(police: Police, crime: Crime, witnessed: boolean): PoliceEvent | null {
  const heat = police.heat;
  if (heat.level === 0 && !witnessed) return null;
  if (police.report) { police.report(crime); return null; }
  heat.points += POLICE.points[crime];
  const level = Math.max(1, levelFor(heat.points));
  if (heat.level === 0) heat.points = Math.max(heat.points, POLICE.thresholds[0]);
  heat.evadeSeconds = 0;
  heat.lastCrime = crime;
  if (level > heat.level) {
    heat.level = level;
    return { kind: 'wanted', level, crime };
  }
  return { kind: 'heat', points: heat.points, crime };
}

export function isWrongLane(world: World, car: CarState): boolean {
  if (car.forwardSpeed <= POLICE.wrongLaneMinSpeed) return false;
  const hit = nearestRoadTo(world, car.x, car.z);
  if (!hit || hit.distance >= hit.road.halfWidth - POLICE.wrongLaneEdgeMargin) return false;
  const sample = roadSample(hit.road, hit.index);
  const along = Math.sin(car.yaw) * sample.tx + Math.cos(car.yaw) * sample.tz;
  if (Math.abs(along) < POLICE.wrongLaneAlign) return false;
  const lateral = (car.x - sample.x) * sample.nx + (car.z - sample.z) * sample.nz;
  return along * lateral > POLICE.wrongLaneOffset;
}

export function copWitnesses(police: Police, x: number, z: number, range: number = POLICE.witnessRange): boolean {
  return police.cops.some((cop) => cop.mode !== 'wrecked' && !cop.crewless && Math.hypot(cop.x - x, cop.z - z) < range);
}

function stepPatrol(cop: Cop, world: World, dt: number, users: readonly RoadUser[]): void {
  const target = laneTarget(cop, cop.dir, POLICE.laneShare);
  cop.dir = target.dir;
  drive(cop, world, target.x, target.z, Math.min(target.limit, POLICE.patrolSpeed), false, dt, users);
}

function drive(cop: Cop, world: World, targetX: number, targetZ: number, targetSpeed: number, pinning: boolean, dt: number, users: readonly RoadUser[]): void {
  if (cop.mode !== 'patrol' && !pinning) {
    const target = pursuitTarget(world, cop, { x: targetX, z: targetZ }, targetSpeed, dt);
    targetX = target.x;
    targetZ = target.z;
    targetSpeed = target.speed;
  }
  const reversing = cop.reverseSeconds > 0;
  cop.reverseSeconds = Math.max(0, cop.reverseSeconds - dt);
  const path = responseTarget(cop, 'cruiser', users, world, targetX, targetZ, reversing ? POLICE.reverseSpeed : targetSpeed, POLICE.brake, cop.mode === 'chase');
  cop.slip = driveRoadCar(cop, VEHICLES.cruiser, path.x, path.z, path.speed,
    cop.slip, POLICE.accel, POLICE.brake, dt);
  const blocked = pushCopOutOfBlocks(cop, world);
  if (blocked && Math.abs(cop.speed) > POLICE.stuckSpeed) cop.speed *= 0.6;
  cop.stuckSeconds = Math.abs(cop.speed) < POLICE.stuckSpeed && cop.reverseSeconds <= 0 && !pinning ? cop.stuckSeconds + dt : 0;
  if (cop.stuckSeconds > POLICE.stuckSeconds) {
    cop.stuckSeconds = 0;
    delete cop.plan;
    cop.reverseSeconds = POLICE.reverseSeconds;
  }
}

function spawnChaser(police: Police, world: World, car: CarState, random: () => number): Cop | null {
  const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
  const top = POLICE.chaseSpeeds[police.heat.level] ?? POLICE.patrolSpeed;
  for (let attempt = 0; attempt < 12; attempt++) {
    const ahead = police.heat.level >= POLICE.spawnAheadMinLevel && random() < POLICE.spawnAheadShare;
    const closing = Math.max(0, top - car.speed);
    const reach = sightRange(police.heat.level) + closing * evadeNeeded(police.heat.level);
    const distance = Math.min(Math.max(POLICE.spawnBehind[0], reach), POLICE.spawnBehind[0] + (POLICE.spawnBehind[1] - POLICE.spawnBehind[0]) * random());
    const angle = (attempt === 0 ? 0 : (random() - 0.5) * 1.6) + (ahead ? 0 : Math.PI);
    const x = car.x + (fx * Math.cos(angle) + fz * Math.sin(angle)) * distance;
    const z = car.z + (fz * Math.cos(angle) - fx * Math.sin(angle)) * distance;
    const hit = nearestRoadTo(world, x, z);
    if (!hit) continue;
    const sample = roadSample(hit.road, hit.index);
    if (Math.hypot(sample.x - car.x, sample.z - car.z) < POLICE.spawnBehind[0] * 0.8) continue;
    const route = interceptRoute(world, sample, car, Math.max(POLICE.spawnBehind[0], reach));
    const lead = route?.points[1];
    if (!lead) continue;
    const dir = (lead[0] - sample.x) * sample.tx + (lead[1] - sample.z) * sample.tz >= 0 ? 1 : -1;
    const cop = makeCop(police, hit.road, sample.s, dir);
    cop.mode = 'chase';
    snapPrevious(cop);
    cop.speed = Math.max(POLICE.patrolSpeed, Math.min(car.speed * POLICE.spawnSpeedShare, top));
    police.cops.push(cop);
    return cop;
  }
  return null;
}

function staffChase(police: Police, world: World, car: CarState, random: () => number): void {
  const want = POLICE.maxChasers[police.heat.level] ?? 0;
  let chasing = police.cops.filter((cop) => cop.mode === 'chase' && !cop.crewless).length;
  if (chasing >= want) return;
  const level = police.heat.level;
  const closing = Math.max(0, (POLICE.chaseSpeeds[level] ?? 0) - car.speed);
  const reach = Math.min(POLICE.recruitRange, sightRange(level) + closing * evadeNeeded(level));
  const idle = police.cops
    .filter((cop) => (cop.mode === 'patrol' || cop.mode === 'returning') && !cop.crewless)
    .map((cop) => ({ cop, d: interceptRoute(world, cop, car, reach)?.metres ?? Infinity }))
    .filter((entry) => entry.d < POLICE.recruitRange)
    .sort((a, b) => a.d - b.d);
  for (const { cop } of idle) {
    if (chasing >= want) break;
    delete cop.plan;
    cop.mode = 'chase';
    chasing++;
  }
  while (chasing < want && police.cops.length < POLICE.maxCops) {
    if (!spawnChaser(police, world, car, random)) break;
    chasing++;
  }
  if (chasing < want) police.recruitRetry = POLICE.recruitRetrySeconds;
}

function pushCopOutOfBlocks(cop: Cop, world: World): boolean {
  const { halfWidth, halfLength, height } = VEHICLES.cruiser;
  const push = pushOutOfBlocks(world, cop.x, cop.z, Math.hypot(halfWidth, halfLength), 0, height, { yaw: cop.yaw, halfWidth, halfLength });
  if (!push) return false;
  cop.x += push.x; cop.z += push.z;
  return true;
}

function touchPlayer(cop: Cop, car: CarState, world: World): number {
  const shape = VEHICLES[car.structure?.kind ?? 'coupe'];
  const hit = obbOverlap(
    car.x, car.z, car.yaw, shape.halfWidth, shape.halfLength,
    cop.x, cop.z, cop.yaw, POLICE.copHalfWidth, POLICE.copHalfLength,
  );
  if (!hit) return 0;
  const fx = Math.sin(cop.yaw), fz = Math.cos(cop.yaw);
  const body = { x: cop.x, z: cop.z, vx: fx * cop.speed + fz * cop.slip, vz: fz * cop.speed - fx * cop.slip };
  const closing = exchangeMomentum(car, body, shape.mass, VEHICLES.cruiser.mass, hit);
  cop.x = body.x; cop.z = body.z;
  cop.speed = body.vx * fx + body.vz * fz;
  cop.slip = body.vx * fz - body.vz * fx;
  if (closing > 1.4) {
    const lateral = (car.x - cop.x) * hit.nz - (car.z - cop.z) * hit.nx;
    const bias = clamp(lateral / (shape.halfWidth + POLICE.copHalfWidth), -1, 1);
    const forceB = closing * shape.mass / (shape.mass + VEHICLES.cruiser.mass);
    cop.yawRate = clamp((cop.yawRate ?? 0) + bias * forceB * CHASSIS.spinShare * 1.55, -5, 5);
    cop.shoveTimer = Math.max(cop.shoveTimer ?? 0, closing > POLICE.hitFrom ? 0.95 : 0.45);
  }
  pushCopOutOfBlocks(cop, world);
  if (cop.hitCooldown <= 0) {
    strikeCar(car, closing * VEHICLES.cruiser.mass / (shape.mass + VEHICLES.cruiser.mass), -hit.nx, -hit.nz);
    if (cop.structure) strikeBody(cop, closing * shape.mass / (shape.mass + VEHICLES.cruiser.mass), hit.nx, hit.nz);
  }
  return closing;
}

function sampleAheadRoad(world: World, car: CarState): AheadRoadPoint | null {
  const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
  const px = car.x + fx * POLICE.roadblockLookaheadMetres;
  const pz = car.z + fz * POLICE.roadblockLookaheadMetres;
  const hit = nearestRoadTo(world, px, pz);
  if (!hit || hit.distance > hit.road.halfWidth + POLICE.roadblockMaxRoadGap) return null;
  const sample = roadSample(hit.road, hit.index);
  const dir = fx * sample.tx + fz * sample.tz >= 0 ? 1 : -1;
  return {
    x: sample.x,
    z: sample.z,
    yaw: Math.atan2(sample.tx * dir, sample.tz * dir),
    halfWidth: hit.road.halfWidth,
    roadName: hit.road.name,
  };
}

export function coastCruiser(cop: Cop, world: World, dt: number) {
  cop.shoveTimer = Math.max(0, (cop.shoveTimer ?? 0) - dt);
  const coast = Math.exp(-1.75 * dt);
  const yr = (cop.yawRate ?? 0) * Math.exp(-2.1 * dt);
  cop.yawRate = yr;
  cop.yaw = wrapAngle(cop.yaw + yr * dt);
  cop.x += (Math.sin(cop.yaw) * cop.speed + Math.cos(cop.yaw) * cop.slip) * dt;
  cop.z += (Math.cos(cop.yaw) * cop.speed - Math.sin(cop.yaw) * cop.slip) * dt;
  cop.speed *= coast;
  cop.slip *= coast;
  pushCopOutOfBlocks(cop, world);
}

export function stepPolice(
  police: Police,
  world: World,
  car: CarState,
  dt: number,
  random: () => number,
  bottom = 0,
  onFoot = false,
  smokeClouds?: readonly SmokeCloud[],
  stealthCtx?: PoliceStealthContext,
  users: readonly RoadUser[] = [],
): PoliceEvent[] {
  const events: PoliceEvent[] = [];
  const heat = police.heat;
  const leashed = new Set<Cop>();
  let chaseIdx = 0;
  const searchLkp = police.tactics.lkp.active && !police.tactics.wasSpotted && !police.tactics.chopper.locked;
  for (const cop of police.cops) {
    snapPrevious(cop);
    cop.hitCooldown = Math.max(0, cop.hitCooldown - dt);
    const finished = cop.mode === 'wrecked' ? cop.wreckSeconds > POLICE.wreckSeconds : cop.crewless;
    if (finished && !inSight(cop, world, car, heat.level)) {
      if (isReinforcement(cop, world)) leashed.add(cop);
      else sendHome(cop);
      continue;
    }
    if (cop.empStallSeconds && cop.empStallSeconds > 0) {
      cop.empStallSeconds = Math.max(0, cop.empStallSeconds - dt);
      const coast = Math.exp(-3.6 * dt);
      cop.x += (Math.sin(cop.yaw) * cop.speed + Math.cos(cop.yaw) * cop.slip) * dt;
      cop.z += (Math.cos(cop.yaw) * cop.speed - Math.sin(cop.yaw) * cop.slip) * dt;
      cop.speed *= coast;
      cop.slip *= coast;
      pushCopOutOfBlocks(cop, world);
      continue;
    }
    if (cop.mode === 'wrecked') {
      const coast = Math.exp(-2.6 * dt);
      const yr = (cop.yawRate ?? 0) * Math.exp(-2.4 * dt);
      cop.yawRate = yr;
      cop.yaw = wrapAngle(cop.yaw + yr * dt);
      cop.x += (Math.sin(cop.yaw) * cop.speed + Math.cos(cop.yaw) * cop.slip) * dt;
      cop.z += (Math.cos(cop.yaw) * cop.speed - Math.sin(cop.yaw) * cop.slip) * dt;
      cop.speed *= coast;
      cop.slip *= coast;
      pushCopOutOfBlocks(cop, world);
      cop.wreckSeconds += dt;
      continue;
    }
    const burnLimit = POLICE.health * POLICE.burnIgniteShare;
    if (cop.health > 0 && cop.health <= burnLimit) {
      cop.health = Math.max(0, cop.health - (burnLimit / POLICE.burnSeconds) * dt);
      if (cop.health <= 0) {
        cop.mode = 'wrecked';
        cop.wreckSeconds = 0;
        events.push({ kind: 'cop-wrecked', cop });
        continue;
      }
    }
    if (cop.deployed) {
      const coast = Math.exp(-4 * dt);
      const yr = (cop.yawRate ?? 0) * Math.exp(-2.6 * dt);
      cop.yawRate = yr;
      cop.yaw = wrapAngle(cop.yaw + yr * dt);
      cop.x += (Math.sin(cop.yaw) * cop.speed + Math.cos(cop.yaw) * cop.slip) * dt;
      cop.z += (Math.cos(cop.yaw) * cop.speed - Math.sin(cop.yaw) * cop.slip) * dt;
      cop.speed *= coast;
      cop.slip *= coast;
      pushCopOutOfBlocks(cop, world);
      continue;
    }
    if ((cop.shoveTimer ?? 0) > 0) {
      coastCruiser(cop, world, dt);
    } else if (cop.mode === 'patrol') stepPatrol(cop, world, dt, users);
    else if (cop.mode === 'returning') {
      const target = roadSample(cop.road, roadIndexAt(cop.road, cop.s));
      drive(cop, world, target.x, target.z, POLICE.patrolSpeed, false, dt, users);
      if (Math.hypot(target.x - cop.x, target.z - cop.z) < POLICE.rejoinMetres) {
        if (isReinforcement(cop, world)) {
          leashed.add(cop);
          continue;
        }
        delete cop.plan;
        cop.mode = 'patrol';
      }
    } else {
      const gap = Math.hypot(car.x - cop.x, car.z - cop.z);
      const top = POLICE.chaseSpeeds[heat.level] ?? POLICE.patrolSpeed;
      if (onFoot && gap < POLICE.dismountDistance && (heat.level === 1 || cop.hitCooldown > 0 || cop.id % 2 === 0 || cop.speed < 2)) {
        drive(cop, world, car.x, car.z, Math.max(0, gap - POLICE.stopForFoot), true, dt, users);
      } else if (heat.level === 1) {
        const behindX = car.x - Math.sin(car.yaw) * POLICE.pullOverBehind;
        const behindZ = car.z - Math.cos(car.yaw) * POLICE.pullOverBehind;
        const behindGap = Math.hypot(behindX - cop.x, behindZ - cop.z);
        const slowing = gap < POLICE.pullOverRadius && car.speed < POLICE.pullOverSpeed;
        const baseSpeed = slowing ? Math.min(top, Math.max(0, (behindGap - POLICE.pullOverStopMargin) * POLICE.pullOverApproachGain)) : top;
        const speed = cop.hitCooldown > 0 ? Math.min(baseSpeed, Math.max(POLICE.patrolSpeed * 0.5, car.speed * POLICE.backOffShare)) : baseSpeed;
        drive(cop, world, behindX, behindZ, speed, slowing, dt, users);
      } else {
        const speed = cop.hitCooldown > 0 ? Math.min(top, Math.max(POLICE.patrolSpeed * 0.5, car.speed * POLICE.backOffShare)) : top;
        const myChaseIdx = chaseIdx++;
        if (searchLkp) {
          drive(cop, world, police.tactics.lkp.x, police.tactics.lkp.z, speed, false, dt, users);
        } else if (!onFoot && heat.level >= PURSUIT_TACTICS.pitMinHeat) {
          const flank = computeFlankTarget(cop.x, cop.z, myChaseIdx, car.x, car.z, car.yaw, car.speed, heat.level);
          drive(cop, world, flank.x, flank.z, speed, gap < POLICE.bustRadius, dt, users);
        } else {
          drive(cop, world, car.x + car.vx * POLICE.lead, car.z + car.vz * POLICE.lead, speed, gap < POLICE.bustRadius, dt, users);
        }
      }
      if (gap > POLICE.leashMetres && isReinforcement(cop, world)) {
        leashed.add(cop);
        continue;
      }
    }
    if (cop.structure) {
      const grip = cop.structure.wheels.reduce((factor, w) => factor * (0.55 + 0.45 * w.pressure), 1);
      cop.speed *= Math.exp(-dt * (1 - grip) * 2);
    }
    if (police.localContacts || onFoot || bottom >= VEHICLES.cruiser.height) continue;
    const impact = touchPlayer(cop, car, world);
    if (impact < POLICE.hitFrom || cop.hitCooldown > 0) continue;
    cop.hitCooldown = POLICE.hitCooldownSeconds;
    events.push({ kind: 'cop-hit', cop, impact });
    if (impact > POLICE.hardHit) cop.health--;
    if (cop.health <= 0) {
      cop.mode = 'wrecked';
      cop.wreckSeconds = 0;
      events.push({ kind: 'cop-wrecked', cop });
      const wrecked = reportCrime(police, 'wrecked-cop', true);
      if (wrecked) events.push(wrecked);
    } else {
      const playerAtFault = car.speed > Math.abs(cop.speed) || heat.level === 0;
      const hit = playerAtFault ? reportCrime(police, 'hit-cop', true) : null;
      if (hit) events.push(hit);
      if (cop.mode === 'patrol' && heat.level > 0) cop.mode = 'chase';
    }
  }
  if (leashed.size > 0) police.cops.splice(0, police.cops.length, ...police.cops.filter((cop) => !leashed.has(cop)));

  heat.ticketGraceSeconds = Math.max(0, heat.ticketGraceSeconds - dt);
  if (heat.level === 0) {
    const watched = heat.ticketGraceSeconds <= 0 && copWitnesses(police, car.x, car.z, POLICE.enforceRange);
    if (watched && car.speed > POLICE.speedLimit) {
      heat.wrongLaneSeconds = 0;
      const caught = reportCrime(police, 'speeding', true);
      if (caught) events.push(caught);
    } else if (watched && isWrongLane(world, car)) {
      heat.wrongLaneSeconds += dt;
      if (heat.wrongLaneSeconds >= POLICE.wrongLaneGraceSeconds) {
        heat.wrongLaneSeconds = 0;
        const caught = reportCrime(police, 'wrong-lane', true);
        if (caught) events.push(caught);
      }
    } else {
      heat.wrongLaneSeconds = Math.max(0, heat.wrongLaneSeconds - POLICE.wrongLaneDecayRate * dt);
    }
    stepPursuitTactics(police.tactics, {
      dt, heatLevel: 0, playerX: car.x, playerZ: car.z, playerYaw: car.yaw, playerSpeed: car.speed,
      spotted: false, shelter: 0, headlightsOff: false, roadName: '', aheadRoadPoint: null, onFoot,
    });
    return events;
  }
  police.recruitRetry = Math.max(0, (police.recruitRetry ?? 0) - dt);
  if (police.recruitRetry === 0) staffChase(police, world, car, random);
  heat.chaseSeconds += dt;
  if (heat.chaseSeconds >= heat.nextEscalation) {
    heat.nextEscalation += POLICE.escalateEverySeconds;
    const escalated = reportCrime(police, 'chase', true);
    if (escalated) events.push(escalated);
  }
  const range = sightRange(heat.level);
  const chasers = police.cops.filter((cop) => cop.mode === 'chase' && !cop.crewless);
  const hasSmoke = Boolean(smokeClouds && smokeClouds.length > 0);
  let nearestCopDistance: number | undefined;
  let seenByCops = false;
  for (const cop of chasers) {
    if ((cop.empStallSeconds ?? 0) > 0) continue;
    const dist = Math.hypot(cop.x - car.x, cop.z - car.z);
    if (nearestCopDistance === undefined || dist < nearestCopDistance) nearestCopDistance = dist;
    if (seenByCops || dist >= range) continue;
    if (hasSmoke && smokeClouds) {
      const copY = groundHeight(world, cop.x, cop.z) + 1.2;
      if (!isSegmentBlockedBySmoke(cop.x, copY, cop.z, car.x, bottom + 1.2, car.z, smokeClouds)) seenByCops = true;
    } else {
      seenByCops = true;
    }
  }
  const nearRoad = nearestRoadTo(world, car.x, car.z);
  const roadName = nearRoad && nearRoad.distance < nearRoad.road.halfWidth + POLICE.roadNameTolerance
    ? nearRoad.road.name
    : 'Coast Highway';
  const aheadRoadPoint = !onFoot && heat.level >= PURSUIT_TACTICS.roadblockMinHeat && Math.abs(car.speed) >= POLICE.roadblockMinSpeed
    ? sampleAheadRoad(world, car)
    : null;
  const tacticRes = stepPursuitTactics(police.tactics, {
    dt,
    heatLevel: heat.level,
    playerX: car.x,
    playerZ: car.z,
    playerYaw: car.yaw,
    playerSpeed: car.speed,
    spotted: seenByCops,
    shelter: stealthCtx?.shelter ?? 0,
    headlightsOff: Boolean(stealthCtx?.headlightsOff),
    roadName,
    aheadRoadPoint,
    nearestCopDistance,
    rng: random,
    onFoot,
  });
  if (!onFoot && tacticRes.spikeHit && car.structure) {
    let punctured = 0;
    const tryPuncture = (hit: boolean, wx: number, wz: number): void => {
      if (!hit || !car.structure) return;
      const w = wheelAt(car.structure, wx, wz);
      if (w && !w.punctured) {
        w.punctured = true;
        punctured++;
      }
    };
    tryPuncture(tacticRes.spikeHit.frontLeft, 1, 1);
    tryPuncture(tacticRes.spikeHit.frontRight, -1, 1);
    tryPuncture(tacticRes.spikeHit.rearLeft, 1, -1);
    tryPuncture(tacticRes.spikeHit.rearRight, -1, -1);
    if (punctured > 0) events.push({ kind: 'spike-hit', count: punctured });
  }
  if (tacticRes.dispatchLine && tacticRes.dispatchTone) {
    events.push({ kind: 'dispatch', line: tacticRes.dispatchLine, tone: tacticRes.dispatchTone });
  }
  const seen = seenByCops || tacticRes.chopperSpotted;
  heat.evadeSeconds = seen ? 0 : heat.evadeSeconds + dt * tacticRes.evadeScale;
  if (heat.level === 1) {
    heat.bustSeconds = Math.max(0, heat.bustSeconds - POLICE.bustRecovery * dt);
    const officerClose = chasers.some((cop) => Math.hypot(cop.x - car.x, cop.z - car.z) < POLICE.pullOverRadius);
    if (!onFoot && car.speed < POLICE.pullOverSpeed && officerClose) {
      heat.pullOverSeconds += dt;
      if (heat.pullOverSeconds >= POLICE.pullOverSeconds) {
        const crime = heat.lastCrime;
        clearHeat(police, world, car);
        heat.ticketGraceSeconds = POLICE.ticketGraceSeconds;
        events.push({ kind: 'ticket', fine: POLICE.ticketFine, crime });
        return events;
      }
    } else {
      heat.pullOverSeconds = Math.max(0, heat.pullOverSeconds - POLICE.pullOverRecovery * dt);
    }
    if (heat.evadeSeconds >= evadeNeeded(heat.level)) {
      events.push({ kind: 'escaped', level: heat.level });
      clearHeat(police, world, car);
    }
    return events;
  }
  heat.pullOverSeconds = 0;
  const rate = onFoot ? 0 : bustRate(chasers, car);
  heat.bustSeconds = rate > 0 ? heat.bustSeconds + rate * dt : Math.max(0, heat.bustSeconds - POLICE.bustRecovery * dt);
  if (heat.bustSeconds >= POLICE.bustSeconds) {
    clearHeat(police, world, car);
    events.push({ kind: 'busted' });
  } else if (heat.evadeSeconds >= evadeNeeded(heat.level)) {
    events.push({ kind: 'escaped', level: heat.level });
    clearHeat(police, world, car);
  }
  return events;
}

export function bustRate(chasers: readonly Cop[], car: CarState): number {
  if (car.speed >= POLICE.bustSpeed) return 0;
  let near = 0, touching = false;
  for (const cop of chasers) {
    const gap = Math.hypot(cop.x - car.x, cop.z - car.z);
    if (gap < POLICE.bustRadius) near++;
    if (gap < POLICE.bustTouchGap) touching = true;
  }
  if (near === 0) return 0;
  return Math.min(near, POLICE.bustMaxCops) + (touching ? POLICE.bustTouchBonus : 0);
}

export function evadeShare(police: Police): number {
  return police.heat.level === 0 ? 0 : clamp(police.heat.evadeSeconds / evadeNeeded(police.heat.level), 0, 1);
}

export function bustShare(police: Police): number {
  return clamp(police.heat.bustSeconds / POLICE.bustSeconds, 0, 1);
}

export function pullOverShare(police: Police): number {
  return police.heat.level === 1 ? clamp(police.heat.pullOverSeconds / POLICE.pullOverSeconds, 0, 1) : 0;
}
