import { createHouseholds, type FamilyRole } from './households.ts';
import { roadPointAt } from './roads.ts';
import { M } from '../dmath.ts';
import { clamp, lerp, mod } from '../math.ts';
import { createRng } from '../rng.ts';
import { advanceCitizenMood, type CitizenMemory } from './citizen-mood.ts';
import {
  assignParkingStall,
  buildLeisureStrollLoop,
  buildParkingIndex,
  type ParkingStall,
  type StrollLoop,
} from './citizen-parking.ts';
import {
  atHomeSchedule,
  evaluateCitizenState,
  pickCitizenSchedule,
  placeLunchSpot,
  type CitizenSchedule,
  type LunchAnchor,
  worksFromHome,
} from './citizen-schedule.ts';
import {
  buildDoorExitPoint,
  collectWorkplaceSites,
  computeHomeAnchor,
  type CitizenWorkRole,
} from './citizen-workplaces.ts';
import { roadGraphFor, findRoute, spotNear, type RoadSpot } from './gps.ts';
import type { GardenPad, HouseLot } from './neighborhoods.ts';
import { townCrossings } from './town.ts';
import { openGround } from './citizen-route.ts';
import { townsfolkWalks, townsfolkProfile, type TownsfolkOuting } from './townsfolk.ts';
import { decomposeWorldTime, WORLD_CLOCK } from './world-clock.ts';
import type { World } from './world.ts';

export { type CitizenSchedule, type CitizenShiftKind, isWorkDay } from './citizen-schedule.ts';
export { type ParkingStall, type StrollLoop } from './citizen-parking.ts';
export { type CitizenWorkRole } from './citizen-workplaces.ts';

export const CITIZENS = {
  seed: 90265,
  homeBatch: 8,
  walkBatch: 16,
  cellMetres: 64,
  bucketMinutes: 5,
  bucketsPerDay: 288,
  routeSnapMetres: 1,
  laneOffsetMetres: 2.35,
  cruiseSpeedMs: 13.5,
  walkSpeedMs: 1.55,
  drivewaySpeedMs: 3.6,
  walkTransitionMinutes: 0.28,
  drivewayTransitionMinutes: 0.18,
  minCommuteMinutes: 4,
  maxRouteCache: 2048,
  apartmentsResidents: 1,
  weekendTripShare: 0.64,
  doorSearchMetres: 22,
  paints: [0xe9e8e3, 0x1c1e21, 0x8d9296, 0x2b4468, 0x7a1f1c, 0xb9b4a6, 0x35493b, 0x5b6167, 0xc7a15a, 0xf4f2ec],
} as const;

const FIRST_NAMES = [
  'Maya', 'Daniel', 'Sofia', 'Liam', 'Elena', 'Marcus', 'Chloe', 'Noah',
  'Priya', 'Lucas', 'Hana', 'Mateo', 'Claire', 'Owen', 'Nadia', 'Ethan',
  'Zoe', 'Victor', 'Tessa', 'Caleb', 'Avery', 'Devon', 'Mila', 'Julian',
  'Sienna', 'Gavin', 'Isla', 'Rafael', 'Kira', 'Miles', 'Lydia', 'Soren',
] as const;

const WOMEN = new Set<string>(FIRST_NAMES.filter((_, i) => i % 2 === 0));

export type CitizenBody = 'man' | 'woman';

export function citizenBody(name: string): CitizenBody {
  return WOMEN.has(name.split(' ')[0] ?? '') ? 'woman' : 'man';
}

const LAST_NAMES = [
  'Vega', 'Chen', 'Morales', 'Brooks', 'Patel', 'Sato', 'Keller', 'Ortiz',
  'Bennett', 'Kim', 'Navarro', 'Hayes', 'Silva', 'Grant', 'Park', 'Fletcher',
  'Reyes', 'Walsh', 'Mendoza', 'Cole', 'Diaz', 'Sutton', 'Ramirez', 'Cross',
  'Mercer', 'Foster', 'Delgado', 'Quinn', 'Rivera', 'Holloway', 'Lowe', 'Vance',
] as const;

export interface RoutePolyline {
  readonly id: number;
  readonly xs: Float32Array;
  readonly zs: Float32Array;
  readonly nx: Float32Array;
  readonly nz: Float32Array;
  readonly cumDist: Float32Array;
  readonly totalMetres: number;
}

export type CitizenCarLocation = 'home' | 'driving' | 'work-park' | 'leisure-park' | 'none';

export interface CitizenProfile {
  readonly id: number;
  readonly name: string;
  readonly seed: number;
  readonly paint: number;
  readonly homeLotIndex: number;
  readonly isPrimaryHomeDriver: boolean;
  readonly homeDoorId: number | null;
  readonly homeDoorX: number;
  readonly homeDoorZ: number;
  readonly homeInsideX: number;
  readonly homeInsideZ: number;
  readonly homeFloorY: number;
  readonly homeDrive: GardenPad;
  readonly homeRoadX: number;
  readonly homeRoadZ: number;
  readonly homeRoadYaw: number;
  readonly workBlockIndex: number;
  readonly workDoorId: number | null;
  readonly workX: number;
  readonly workZ: number;
  readonly workInsideX: number;
  readonly workInsideZ: number;
  readonly workFloorY: number;
  readonly workYaw: number;
  readonly workRole: CitizenWorkRole;
  readonly workExitX: number;
  readonly workExitZ: number;
  readonly workPark: ParkingStall;
  readonly workWalkMin: number;
  readonly lunchX: number;
  readonly lunchZ: number;
  readonly workRoadX: number;
  readonly workRoadZ: number;
  readonly weekendX: number;
  readonly weekendZ: number;
  readonly leisurePark: ParkingStall;
  readonly leisureLoop: StrollLoop;
  readonly leisureWalkMin: number;
  readonly schedule: CitizenSchedule;
  readonly commuteRouteId: number;
  readonly homeRouteId?: number;
  readonly leisureReturnId?: number;
  readonly commuteDurationMin: number;
  readonly weekendRouteId: number | null;
  readonly weekendDurationMin: number;
  readonly outing?: TownsfolkOuting;
  readonly familyRole?: FamilyRole;
}

export type CitizenPhaseKind =
  | 'sleeping'
  | 'at-home'
  | 'walking-to-car'
  | 'backing-out'
  | 'driving-to-work'
  | 'at-work'
  | 'driving-home'
  | 'pulling-in'
  | 'walking-home'
  | 'driving-leisure'
  | 'at-leisure'
  | 'driving-from-leisure'
  | 'walking-to-lunch'
  | 'at-lunch'
  | 'walking-from-lunch'
  | 'parking-at-work'
  | 'walking-to-work'
  | 'walking-from-work'
  | 'leaving-work-parking'
  | 'parking-at-leisure'
  | 'walking-to-leisure'
  | 'walking-from-leisure'
  | 'leaving-leisure-parking';

export type CitizenTripKind = 'commute' | 'leisure';

export interface VirtualCitizenState {
  readonly citizenId: number;
  readonly phase: CitizenPhaseKind;
  readonly tripKind: CitizenTripKind;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly speed: number;
  readonly inVehicle: boolean;
  readonly indoor: boolean;
  readonly carAtHome: boolean;
  readonly carLocation: CitizenCarLocation;
  readonly routeId: number | null;
  readonly routeS: number;
  readonly routeDirection: 1 | -1;
  readonly doorId: number | null;
  readonly progress: number;
  readonly activityLabel: string;
}

export interface ObserverPoint {
  readonly x: number;
  readonly z: number;
}

export interface CitizenRegistry {
  readonly citizens: readonly CitizenProfile[];
  readonly residents: number;
  readonly routes: readonly RoutePolyline[];
  readonly parkingStalls: readonly ParkingStall[];
  readonly households: ReadonlyMap<number, readonly CitizenProfile[]>;
  readonly homePrimaryByLot: ReadonlyMap<number, number>;
  readonly homeCells: ReadonlyMap<number, readonly number[]>;
  readonly workCells: ReadonlyMap<number, readonly number[]>;
  readonly parkCells: ReadonlyMap<number, readonly number[]>;
  readonly weekdayTransit: ReadonlyMap<number, ReadonlyMap<number, readonly number[]>>;
  readonly weekendTransit: ReadonlyMap<number, ReadonlyMap<number, readonly number[]>>;
}

export function citizenCellKey(x: number, z: number): number {
  const cx = Math.floor(x / CITIZENS.cellMetres);
  const cz = Math.floor(z / CITIZENS.cellMetres);
  return ((cx + 2048) << 12) | ((cz + 2048) & 0xfff);
}

function pushCell(map: Map<number, number[]>, key: number, id: number): void {
  let list = map.get(key);
  if (!list) {
    list = [];
    map.set(key, list);
  }
  if (!list.includes(id)) list.push(id);
}

function pushTransit(
  index: Map<number, Map<number, number[]>>,
  cellKey: number,
  bucket: number,
  citizenId: number,
): void {
  const safeBucket = Math.floor(mod(bucket, CITIZENS.bucketsPerDay));
  let byBucket = index.get(cellKey);
  if (!byBucket) {
    byBucket = new Map();
    index.set(cellKey, byBucket);
  }
  let list = byBucket.get(safeBucket);
  if (!list) {
    list = [];
    byBucket.set(safeBucket, list);
  }
  if (list[list.length - 1] !== citizenId) list.push(citizenId);
}

function makePolyline(id: number, points: readonly (readonly [number, number])[]): RoutePolyline {
  const cleaned: (readonly [number, number])[] = [];
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (!pt) continue;
    const prev = cleaned[cleaned.length - 1];
    const minSpacing = i === points.length - 1 ? 0.5 : 1.8;
    if (!prev || M.hypot(pt[0] - prev[0], pt[1] - prev[1]) >= minSpacing) {
      cleaned.push(pt);
    }
  }
  const source = cleaned.length >= 2 ? cleaned : points;
  const count = Math.max(2, source.length);
  const xs = new Float32Array(count);
  const zs = new Float32Array(count);
  const nx = new Float32Array(count);
  const nz = new Float32Array(count);
  const cumDist = new Float32Array(count);
  let total = 0;
  for (let i = 0; i < count; i++) {
    const pt = source[Math.min(i, source.length - 1)] ?? [0, 0];
    xs[i] = pt[0];
    zs[i] = pt[1];
    if (i > 0) {
      total += M.hypot((xs[i] ?? 0) - (xs[i - 1] ?? 0), (zs[i] ?? 0) - (zs[i - 1] ?? 0));
    }
    cumDist[i] = total;
  }
  const segCount = count - 1;
  const segRx = new Float32Array(segCount);
  const segRz = new Float32Array(segCount);
  let lastRx = 0;
  let lastRz = 1;
  for (let i = 0; i < segCount; i++) {
    const dx = (xs[i + 1] ?? 0) - (xs[i] ?? 0);
    const dz = (zs[i + 1] ?? 0) - (zs[i] ?? 0);
    const len = M.hypot(dx, dz);
    if (len > 1e-4) {
      lastRx = -dz / len;
      lastRz = dx / len;
    }
    segRx[i] = lastRx;
    segRz[i] = lastRz;
  }
  nx[0] = segRx[0] ?? 0;
  nz[0] = segRz[0] ?? 1;
  nx[count - 1] = segRx[segCount - 1] ?? 0;
  nz[count - 1] = segRz[segCount - 1] ?? 1;
  for (let i = 1; i < count - 1; i++) {
    const r0x = segRx[i - 1] ?? 0;
    const r0z = segRz[i - 1] ?? 1;
    const r1x = segRx[i] ?? r0x;
    const r1z = segRz[i] ?? r0z;
    const sx = r0x + r1x;
    const sz = r0z + r1z;
    const slen = M.hypot(sx, sz);
    if (slen > 1e-4) {
      const mx = sx / slen;
      const mz = sz / slen;
      const dot = mx * r1x + mz * r1z;
      const scale = clamp(1 / Math.max(0.55, dot), 1, 1.45);
      nx[i] = mx * scale;
      nz[i] = mz * scale;
    } else {
      nx[i] = r1x;
      nz[i] = r1z;
    }
  }
  return { id, xs, zs, nx, nz, cumDist, totalMetres: Math.max(1, total) };
}

export function sampleRoutePose(
  route: RoutePolyline,
  distance: number,
  direction: 1 | -1,
  laneOffset: number = CITIZENS.laneOffsetMetres,
): { readonly x: number; readonly z: number; readonly yaw: number; readonly tx: number; readonly tz: number } {
  const s = clamp(distance, 0, route.totalMetres);
  const count = route.xs.length;
  let lo = 0;
  let hi = count - 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((route.cumDist[mid + 1] ?? 0) < s) lo = mid + 1;
    else hi = mid;
  }
  const d0 = route.cumDist[lo] ?? 0;
  const d1 = route.cumDist[lo + 1] ?? d0 + 1;
  const span = Math.max(1e-5, d1 - d0);
  const t = clamp((s - d0) / span, 0, 1);
  const offset = laneOffset * direction;
  const ax = (route.xs[lo] ?? 0) + (route.nx[lo] ?? 0) * offset;
  const az = (route.zs[lo] ?? 0) + (route.nz[lo] ?? 0) * offset;
  const bx = (route.xs[lo + 1] ?? 0) + (route.nx[lo + 1] ?? 0) * offset;
  const bz = (route.zs[lo + 1] ?? 0) + (route.nz[lo + 1] ?? 0) * offset;
  let rawDx = (bx - ax) * direction;
  let rawDz = (bz - az) * direction;
  let segLen = M.hypot(rawDx, rawDz);
  if (segLen < 1e-4) {
    rawDx = ((route.xs[lo + 1] ?? 0) - (route.xs[lo] ?? 0)) * direction;
    rawDz = ((route.zs[lo + 1] ?? 0) - (route.zs[lo] ?? 0)) * direction;
    segLen = Math.max(1e-5, M.hypot(rawDx, rawDz));
  }
  const tx = rawDx / segLen;
  const tz = rawDz / segLen;
  return {
    x: lerp(ax, bx, t),
    z: lerp(az, bz, t),
    yaw: M.atan2(tx, tz),
    tx,
    tz,
  };
}

function drivePadForLot(lot: HouseLot): GardenPad {
  if (lot.berth) return lot.berth;
  if (lot.drive) return lot.drive;
  const forwardX = M.sin(lot.yaw);
  const forwardZ = M.cos(lot.yaw);
  return {
    x: lot.path.x + forwardX * 4,
    z: lot.path.z + forwardZ * 4,
    yaw: lot.yaw,
    width: 4.5,
    length: 6,
  };
}

function registerRouteTransit(
  index: Map<number, Map<number, number[]>>,
  route: RoutePolyline,
  startMin: number,
  durationMin: number,
  direction: 1 | -1,
  citizenId: number,
): void {
  const stepMetres = CITIZENS.cellMetres * 0.45;
  const steps = Math.max(2, Math.ceil(route.totalMetres / stepMetres));
  for (let i = 0; i <= steps; i++) {
    const frac = i / steps;
    const s = direction === 1 ? frac * route.totalMetres : (1 - frac) * route.totalMetres;
    const pose = sampleRoutePose(route, s, direction);
    const tMin = startMin + frac * durationMin;
    const bucket = Math.floor(mod(tMin, WORLD_CLOCK.minutesPerDay) / CITIZENS.bucketMinutes);
    pushTransit(index, citizenCellKey(pose.x, pose.z), bucket, citizenId);
  }
}

export function buildCitizenWorld(world: World, seed: number = CITIZENS.seed): CitizenRegistry {
  const steps = planCitizenWorld(world, seed);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

export async function buildCitizenWorldInSlices(world: World, pause: () => Promise<void>, seed: number = CITIZENS.seed): Promise<CitizenRegistry> {
  const steps = planCitizenWorld(world, seed);
  let step = steps.next();
  while (!step.done) {
    await pause();
    step = steps.next();
  }
  return step.value;
}

function* planCitizenWorld(world: World, seed: number): Generator<void, CitizenRegistry> {
  const rng = createRng(seed);
  const graph = roadGraphFor(world);
  yield;
  const parkingIndex = buildParkingIndex(world, townCrossings(world));
  yield;
  const stallUsage = new Map<number, number>();
  const routes: RoutePolyline[] = [];
  const routeCache = new Map<string, RoutePolyline>();

  const parkingSpots = new Map<ParkingStall, RoadSpot | null>();
  const getOrCreateRoute = (ax: number, az: number, start: RoadSpot | null, stall: ParkingStall, curbYaw?: number): RoutePolyline => {
    const { roadX: bx, roadZ: bz } = stall;
    let goal = parkingSpots.get(stall);
    if (goal === undefined) {
      goal = spotNear(world, bx, bz);
      parkingSpots.set(stall, goal);
    }
    if (!start || !goal) {
      const fallback = makePolyline(routes.length, [[ax, az], [bx, bz]]);
      routes.push(fallback);
      return fallback;
    }
    const sA = Math.round(start.s / CITIZENS.routeSnapMetres);
    const sB = Math.round(goal.s / CITIZENS.routeSnapMetres);
    const tangent = roadPointAt(goal.road, goal.s);
    const approach = curbYaw === undefined ? 0 : Math.sign(tangent.tx * M.sin(curbYaw) + tangent.tz * M.cos(curbYaw));
    const key = `${approach}:${start.road.id}:${sA}->${goal.road.id}:${sB}`;
    const existing = routeCache.get(key);
    if (existing) return existing;
    const found = findRoute(graph, start, goal, approach) ?? findRoute(graph, start, goal);
    const pts = found && found.points.length >= 2 ? found.points : [[ax, az] as const, [bx, bz] as const];
    const poly = makePolyline(routes.length, pts);
    routes.push(poly);
    if (routeCache.size < CITIZENS.maxRouteCache) routeCache.set(key, poly);
    return poly;
  };

  const { fixedSites, poolSites, weightedPool, doorTagMap } = collectWorkplaceSites(world);

  const leisureSpots: LunchAnchor[] = [];
  for (const [px, pz] of world.map.parks) leisureSpots.push({ x: px, z: pz });
  if (world.grocery) leisureSpots.push({ x: world.grocery.store.door.x, z: world.grocery.store.door.z });
  for (const shop of world.commercialInteriors.shops) {
    const doorId = doorTagMap.get(shop.doorTag);
    const def = doorId !== undefined ? world.doors.defs[doorId] : undefined;
    if (def) leisureSpots.push({ x: def.x, z: def.z });
  }
  if (leisureSpots.length === 0) leisureSpots.push({ x: 0, z: 220 });

  const citizens: CitizenProfile[] = [];
  const homePrimaryByLot = new Map<number, number>();
  const homeCells = new Map<number, number[]>();
  const workCells = new Map<number, number[]>();
  const parkCells = new Map<number, number[]>();
  const weekdayTransit = new Map<number, Map<number, number[]>>();
  const weekendTransit = new Map<number, Map<number, number[]>>();

  for (let lotIndex = 0; lotIndex < world.houseLots.length; lotIndex++) {
    if (lotIndex % CITIZENS.homeBatch === 0) yield;
    const lot = world.houseLots[lotIndex];
    if (!lot) continue;
    const id = citizens.length;
    const drive = drivePadForLot(lot);
    const home = computeHomeAnchor(world, lot, lotIndex, doorTagMap);
    const roadSpot = spotNear(world, drive.x, drive.z);

    const first = FIRST_NAMES[Math.floor(rng.next() * FIRST_NAMES.length)] ?? 'Maya';
    const last = LAST_NAMES[Math.floor(rng.next() * LAST_NAMES.length)] ?? 'Vega';

    const fixed = id < fixedSites.length ? fixedSites[id] : undefined;
    const poolPickIdx = weightedPool[Math.floor(rng.next() * weightedPool.length)] ?? 0;
    const work = fixed ?? poolSites[poolPickIdx] ?? poolSites[0];
    if (!work) continue;

    const workPark = assignParkingStall(
      parkingIndex,
      work.doorX,
      work.doorZ,
      stallUsage,
      work.doorX,
      work.doorZ,
      work.yaw,
    );
    const doorstep = buildDoorExitPoint(world, work.doorX, work.doorZ, workPark.x, workPark.z);
    const workExit = openGround(world, doorstep.x, doorstep.z);
    const workWalkDist = M.hypot(doorstep.x - workPark.x, doorstep.z - workPark.z);
    const workWalkMin = clamp(
      Math.round((workWalkDist / CITIZENS.walkSpeedMs) * 10) / 10,
      0.35,
      8.5,
    );

    const tripRoute = (stall: ParkingStall, returning: boolean) => getOrCreateRoute(drive.x, drive.z, roadSpot, stall,
      stall.kind === 'curb' ? stall.roadYaw + (returning ? M.PI : 0) : undefined);
    const route = tripRoute(workPark, false);
    const homeRoute = tripRoute(workPark, true);
    const startPose = sampleRoutePose(route, 0, 1);
    const endPose = sampleRoutePose(route, route.totalMetres, 1);
    const commuteDurationMin = Math.max(
      CITIZENS.minCommuteMinutes,
      Math.round((Math.min(route.totalMetres, homeRoute.totalMetres) / CITIZENS.cruiseSpeedMs) * 10) / 10,
    );

    const lunch = placeLunchSpot(world, doorstep.x, doorstep.z, workPark.roadX, workPark.roadZ, leisureSpots, rng);
    const lunchSpot = openGround(world, lunch.lunchX, lunch.lunchZ);
    const hasWeekendTrip = rng.next() < CITIZENS.weekendTripShare;
    let leisure = leisureSpots[Math.floor(rng.next() * leisureSpots.length)] ?? { x: 0, z: 220 };
    if (hasWeekendTrip && rng.next() < 0.72) {
      const nearest: { readonly spot: LunchAnchor; readonly dist: number }[] = [];
      for (let k = 0; k < 24; k++) {
        const cand = leisureSpots[Math.floor(rng.next() * leisureSpots.length)];
        if (!cand) continue;
        const d = M.hypot(cand.x - drive.x, cand.z - drive.z);
        if (d >= 110) nearest.push({ spot: cand, dist: d });
      }
      nearest.sort((a, b) => a.dist - b.dist);
      const pool = Math.min(5, nearest.length);
      if (pool > 0) {
        const picked = nearest[Math.floor(rng.next() * pool)];
        if (picked) leisure = picked.spot;
      }
    }

    const leisurePark = hasWeekendTrip
      ? assignParkingStall(parkingIndex, leisure.x, leisure.z, stallUsage, leisure.x, leisure.z, 0)
      : workPark;
    const leisureLoop = hasWeekendTrip
      ? buildLeisureStrollLoop(world, leisurePark, leisure.x, leisure.z, rng)
      : { waypoints: [{ x: leisurePark.x, z: leisurePark.z }, { x: leisurePark.x, z: leisurePark.z }], segLengths: [1], totalLength: 1 };
    const loopStart = leisureLoop.waypoints[0] ?? { x: leisurePark.x, z: leisurePark.z };
    const leisureWalkMin = clamp(
      Math.round((M.hypot(loopStart.x - leisurePark.x, loopStart.z - leisurePark.z) / CITIZENS.walkSpeedMs) * 10) / 10,
      0.22,
      2.0,
    );

    const weekendRoute = hasWeekendTrip ? tripRoute(leisurePark, false) : null;
    const leisureReturn = hasWeekendTrip ? tripRoute(leisurePark, true) : null;
    const weekendDurationMin = weekendRoute
      ? Math.max(CITIZENS.minCommuteMinutes, Math.round((Math.min(weekendRoute.totalMetres, leisureReturn?.totalMetres ?? Infinity) / CITIZENS.cruiseSpeedMs) * 10) / 10)
      : 0;
    const routine = pickCitizenSchedule(
      rng,
      commuteDurationMin,
      weekendDurationMin,
      hasWeekendTrip,
      lunch.lunchDistanceMetres,
      !work.fixedStaff,
    );
    const personSeed = (seed + id * 7919) >>> 0, schedule = !work.fixedStaff && worksFromHome(personSeed) ? atHomeSchedule(routine) : routine;

    const paint = CITIZENS.paints[Math.floor(lot.tone * 997) % CITIZENS.paints.length] ?? 0xe9e8e3;
    const profile: CitizenProfile = {
      id,
      name: `${first} ${last}`,
      seed: personSeed,
      paint,
      homeLotIndex: lotIndex,
      isPrimaryHomeDriver: true,
      homeDoorId: home.doorId,
      homeDoorX: home.doorX,
      homeDoorZ: home.doorZ,
      homeInsideX: home.insideX,
      homeInsideZ: home.insideZ,
      homeFloorY: home.floorY,
      homeDrive: drive,
      homeRoadX: roadSpot ? startPose.x : drive.x,
      homeRoadZ: roadSpot ? startPose.z : drive.z,
      homeRoadYaw: startPose.yaw,
      workBlockIndex: work.blockIndex,
      workDoorId: work.doorId,
      workX: work.insideX,
      workZ: work.insideZ,
      workInsideX: work.insideX,
      workInsideZ: work.insideZ,
      workFloorY: work.floorY,
      workYaw: work.yaw,
      workRole: work.role,
      workExitX: workExit.x,
      workExitZ: workExit.z,
      workPark,
      workWalkMin,
      lunchX: lunchSpot.x,
      lunchZ: lunchSpot.z,
      workRoadX: workPark.roadX || endPose.x,
      workRoadZ: workPark.roadZ || endPose.z,
      weekendX: loopStart.x,
      weekendZ: loopStart.z,
      leisurePark,
      leisureLoop,
      leisureWalkMin,
      schedule,
      commuteRouteId: route.id, homeRouteId: homeRoute.id, leisureReturnId: leisureReturn?.id,
      commuteDurationMin,
      weekendRouteId: weekendRoute ? weekendRoute.id : null,
      weekendDurationMin,
    };
    citizens.push(profile);
    homePrimaryByLot.set(lotIndex, id);

    pushCell(homeCells, citizenCellKey(drive.x, drive.z), id);
    pushCell(homeCells, citizenCellKey(home.insideX, home.insideZ), id);
    pushCell(workCells, citizenCellKey(work.insideX, work.insideZ), id);
    pushCell(workCells, citizenCellKey(workPark.x, workPark.z), id);
    pushCell(workCells, citizenCellKey(lunchSpot.x, lunchSpot.z), id);
    pushCell(parkCells, citizenCellKey(workPark.x, workPark.z), id);

    if (hasWeekendTrip) {
      pushCell(parkCells, citizenCellKey(leisurePark.x, leisurePark.z), id);
      pushCell(workCells, citizenCellKey(leisurePark.x, leisurePark.z), id);
      for (const wp of leisureLoop.waypoints) {
        pushCell(workCells, citizenCellKey(wp.x, wp.z), id);
      }
    }

    const worksWeekday = (schedule.offDayMask & 0x1f) !== 0x1f;
    const worksWeekend = (schedule.offDayMask & 0x60) !== 0x60;
    const offWeekday = (schedule.offDayMask & 0x1f) !== 0;
    const offWeekend = (schedule.offDayMask & 0x60) !== 0;

    if (worksWeekday) {
      registerRouteTransit(weekdayTransit, route, schedule.departMin, commuteDurationMin, 1, id);
      registerRouteTransit(weekdayTransit, homeRoute, schedule.workEndMin, commuteDurationMin, -1, id);
    }
    if (worksWeekend) {
      registerRouteTransit(weekendTransit, route, schedule.departMin, commuteDurationMin, 1, id);
      registerRouteTransit(weekendTransit, homeRoute, schedule.workEndMin, commuteDurationMin, -1, id);
    }
    if (weekendRoute && leisureReturn && schedule.hasWeekendTrip) {
      if (offWeekend) {
        registerRouteTransit(weekendTransit, weekendRoute, schedule.weekendDepartMin, weekendDurationMin, 1, id);
        registerRouteTransit(weekendTransit, leisureReturn, schedule.weekendReturnMin, weekendDurationMin, -1, id);
      }
      if (offWeekday) {
        registerRouteTransit(weekdayTransit, weekendRoute, schedule.weekendDepartMin, weekendDurationMin, 1, id);
        registerRouteTransit(weekdayTransit, leisureReturn, schedule.weekendReturnMin, weekendDurationMin, -1, id);
      }
      if (schedule.hasEveningTrip) {
        if (worksWeekday) {
          registerRouteTransit(weekdayTransit, weekendRoute, schedule.eveningDepartMin, weekendDurationMin, 1, id);
          registerRouteTransit(weekdayTransit, leisureReturn, schedule.eveningReturnMin, weekendDurationMin, -1, id);
        }
        if (worksWeekend) {
          registerRouteTransit(weekendTransit, weekendRoute, schedule.eveningDepartMin, weekendDurationMin, 1, id);
          registerRouteTransit(weekendTransit, leisureReturn, schedule.eveningReturnMin, weekendDurationMin, -1, id);
        }
      }
    }
  }

  yield;
  const residents = citizens.length;
  const { households, join } = createHouseholds(world, citizens);
  for (const loop of townsfolkWalks(world)) {
    if ((citizens.length - residents) % CITIZENS.walkBatch === 0) yield;
    const id = citizens.length;
    const name = `${rng.pick(FIRST_NAMES) ?? 'Maya'} ${rng.pick(LAST_NAMES) ?? 'Vega'}`;
    const person = join(townsfolkProfile(id, name, (seed + id * 7919) >>> 0, loop, rng));
    citizens.push(person);
    if (person.familyRole) pushCell(homeCells, citizenCellKey(person.homeInsideX, person.homeInsideZ), id);
    for (const { x, z } of loop.waypoints) pushCell(workCells, citizenCellKey(x, z), id);
  }

  return {
    citizens,
    residents,
    households,
    routes,
    parkingStalls: parkingIndex.stalls,
    homePrimaryByLot,
    homeCells,
    workCells,
    parkCells,
    weekdayTransit,
    weekendTransit,
  };
}

export function evaluateCitizen(
  registry: CitizenRegistry,
  citizenId: number,
  totalMinutes: number,
  memory?: Readonly<CitizenMemory>,
): VirtualCitizenState {
  return evaluateCitizenState(registry, citizenId, totalMinutes, memory);
}

export function queryNearbyCitizenCandidates(
  registry: CitizenRegistry,
  observers: readonly ObserverPoint[],
  totalMinutes: number,
  radiusMetres: number,
  memories?: ReadonlyMap<number, CitizenMemory>,
): number[] {
  if (observers.length === 0) return [];
  const time = decomposeWorldTime(totalMinutes);
  const transitIndex = time.isWeekday ? registry.weekdayTransit : registry.weekendTransit;
  const bucketNow = Math.floor(time.minuteOfDay / CITIZENS.bucketMinutes);
  const cellSpan = Math.max(1, Math.ceil(radiusMetres / CITIZENS.cellMetres));
  const seen = new Set<number>();

  const r2 = radiusMetres * radiusMetres;
  for (const obs of observers) {
    const baseCx = Math.floor(obs.x / CITIZENS.cellMetres);
    const baseCz = Math.floor(obs.z / CITIZENS.cellMetres);
    for (let dx = -cellSpan; dx <= cellSpan; dx++) {
      for (let dz = -cellSpan; dz <= cellSpan; dz++) {
        const cx = baseCx + dx;
        const cz = baseCz + dz;
        const cellMinX = cx * CITIZENS.cellMetres;
        const cellMinZ = cz * CITIZENS.cellMetres;
        const nearestX = clamp(obs.x, cellMinX, cellMinX + CITIZENS.cellMetres);
        const nearestZ = clamp(obs.z, cellMinZ, cellMinZ + CITIZENS.cellMetres);
        const ndx = obs.x - nearestX;
        const ndz = obs.z - nearestZ;
        if (ndx * ndx + ndz * ndz > r2) continue;
        const key = ((cx + 2048) << 12) | ((cz + 2048) & 0xfff);
        const homes = registry.homeCells.get(key);
        if (homes) for (const id of homes) seen.add(id);
        const works = registry.workCells.get(key);
        if (works) for (const id of works) seen.add(id);
        const cellTransit = transitIndex.get(key);
        if (cellTransit) {
          for (let offset = -1; offset <= 1; offset++) {
            const bucket = Math.floor(mod(bucketNow + offset, CITIZENS.bucketsPerDay));
            const ids = cellTransit.get(bucket);
            if (ids) for (const id of ids) seen.add(id);
          }
        }
      }
    }
  }

  if (memories && memories.size > 0) {
    for (const [id, mem] of memories) {
      if (mem.delayMinutes >= 3 || mem.pendingSleepShiftMinutes >= 3) seen.add(id);
    }
  }

  return [...seen];
}

export function isHomeLotCarParked(
  registry: CitizenRegistry,
  homeLotIndex: number,
  totalMinutes: number,
  materializedVehicleCitizenIds?: ReadonlySet<number>,
  memories?: ReadonlyMap<number, CitizenMemory>,
): boolean {
  const citizenId = registry.homePrimaryByLot.get(homeLotIndex);
  if (citizenId === undefined) return true;
  if (materializedVehicleCitizenIds?.has(citizenId)) return false;
  const memory = memories?.get(citizenId);
  if (memory) {
    const profile = registry.citizens[citizenId];
    if (profile) {
      const copy: CitizenMemory = { ...memory };
      advanceCitizenMood(copy, profile.schedule, totalMinutes);
      return evaluateCitizen(registry, citizenId, totalMinutes, copy).carAtHome;
    }
  }
  return evaluateCitizen(registry, citizenId, totalMinutes, memory).carAtHome;
}
