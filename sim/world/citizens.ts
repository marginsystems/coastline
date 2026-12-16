import { M } from '../dmath.ts';
import { clamp, lerp, mod } from '../math.ts';
import { createRng } from '../rng.ts';
import { advanceCitizenMood, type CitizenMemory } from './citizen-mood.ts';
import {
  evaluateCitizenState,
  pickCitizenSchedule,
  placeLunchSpot,
  type CitizenSchedule,
  type LunchAnchor,
} from './citizen-schedule.ts';
import { buildGraph, findRoute, spotNear } from './gps.ts';
import type { GardenPad, HouseLot } from './neighborhoods.ts';
import { decomposeWorldTime, WORLD_CLOCK } from './world-clock.ts';
import type { Block, World } from './world.ts';

export { type CitizenSchedule, type CitizenShiftKind } from './citizen-schedule.ts';

export const CITIZENS = {
  seed: 90265,
  cellMetres: 128,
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
  apartmentsResidents: 2,
  weekendTripShare: 0.52,
  doorSearchMetres: 22,
  paints: [0xe9e8e3, 0x1c1e21, 0x8d9296, 0x2b4468, 0x7a1f1c, 0xb9b4a6, 0x35493b, 0x5b6167, 0xc7a15a, 0xf4f2ec],
} as const;

const FIRST_NAMES = [
  'Maya', 'Daniel', 'Sofia', 'Liam', 'Elena', 'Marcus', 'Chloe', 'Noah',
  'Priya', 'Lucas', 'Hana', 'Mateo', 'Claire', 'Owen', 'Nadia', 'Ethan',
  'Zoe', 'Victor', 'Tessa', 'Caleb', 'Avery', 'Devon', 'Mila', 'Julian',
  'Sienna', 'Gavin', 'Isla', 'Rafael', 'Kira', 'Miles', 'Lydia', 'Soren',
] as const;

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
  readonly homeDrive: GardenPad;
  readonly homeRoadX: number;
  readonly homeRoadZ: number;
  readonly homeRoadYaw: number;
  readonly workBlockIndex: number;
  readonly workDoorId: number | null;
  readonly workX: number;
  readonly workZ: number;
  readonly workExitX: number;
  readonly workExitZ: number;
  readonly lunchX: number;
  readonly lunchZ: number;
  readonly workRoadX: number;
  readonly workRoadZ: number;
  readonly weekendX: number;
  readonly weekendZ: number;
  readonly schedule: CitizenSchedule;
  readonly commuteRouteId: number;
  readonly commuteDurationMin: number;
  readonly weekendRouteId: number | null;
  readonly weekendDurationMin: number;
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
  | 'walking-from-lunch';

export interface VirtualCitizenState {
  readonly citizenId: number;
  readonly phase: CitizenPhaseKind;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly speed: number;
  readonly inVehicle: boolean;
  readonly indoor: boolean;
  readonly carAtHome: boolean;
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
  readonly routes: readonly RoutePolyline[];
  readonly homePrimaryByLot: ReadonlyMap<number, number>;
  readonly homeCells: ReadonlyMap<number, readonly number[]>;
  readonly workCells: ReadonlyMap<number, readonly number[]>;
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
  if (list[list.length - 1] !== id) list.push(id);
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

function findNearestDoorId(world: World, x: number, z: number, maxMetres: number): number | null {
  let bestId: number | null = null;
  let bestDistSq = maxMetres * maxMetres;
  for (const def of world.doors.defs) {
    if (def.y > 2.2 || def.kind === 'elevator') continue;
    const dx = def.x - x;
    const dz = def.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestId = def.id;
    }
  }
  return bestId;
}

function workplaceWeight(block: Block): number {
  switch (block.kind) {
    case 'tower': return 8;
    case 'office': return 5;
    case 'warehouse': return 3;
    case 'shop': return 2;
    case 'cafe': return 2;
    case 'garage': return 2;
    default: return 0;
  }
}

function drivePadForLot(lot: HouseLot): GardenPad {
  if (lot.car) return lot.car;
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
  const stepMetres = 55;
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
  const rng = createRng(seed);
  const graph = buildGraph(world);
  const routes: RoutePolyline[] = [];
  const routeCache = new Map<string, RoutePolyline>();

  const getOrCreateRoute = (ax: number, az: number, bx: number, bz: number): RoutePolyline => {
    const start = spotNear(world, ax, az);
    const goal = spotNear(world, bx, bz);
    if (!start || !goal) {
      const fallback = makePolyline(routes.length, [[ax, az], [bx, bz]]);
      routes.push(fallback);
      return fallback;
    }
    const sA = Math.round(start.s / CITIZENS.routeSnapMetres);
    const sB = Math.round(goal.s / CITIZENS.routeSnapMetres);
    const key = `${start.road.id}:${sA}->${goal.road.id}:${sB}`;
    const existing = routeCache.get(key);
    if (existing) return existing;
    const found = findRoute(graph, start, goal);
    const pts = found && found.points.length >= 2 ? found.points : [[ax, az] as const, [bx, bz] as const];
    const poly = makePolyline(routes.length, pts);
    routes.push(poly);
    if (routeCache.size < CITIZENS.maxRouteCache) routeCache.set(key, poly);
    return poly;
  };

  const workplaces: {
    readonly blockIndex: number;
    readonly x: number;
    readonly z: number;
    readonly doorId: number | null;
    readonly weight: number;
  }[] = [];
  world.blocks.forEach((block, blockIndex) => {
    const weight = workplaceWeight(block);
    if (weight <= 0) return;
    const cx = (block.minX + block.maxX) * 0.5;
    const cz = (block.minZ + block.maxZ) * 0.5;
    const doorId = findNearestDoorId(world, cx, cz, CITIZENS.doorSearchMetres);
    const doorDef = doorId !== null ? world.doors.defs[doorId] : undefined;
    workplaces.push({
      blockIndex,
      x: doorDef ? doorDef.x : cx,
      z: doorDef ? doorDef.z : cz,
      doorId,
      weight,
    });
  });

  const weightedWork: number[] = [];
  workplaces.forEach((wp, idx) => {
    for (let k = 0; k < wp.weight; k++) weightedWork.push(idx);
  });

  const leisureSpots: LunchAnchor[] = [];
  for (const [px, pz] of world.map.parks) leisureSpots.push({ x: px, z: pz });
  if (world.grocery) leisureSpots.push({ x: world.grocery.store.door.x, z: world.grocery.store.door.z });
  for (const wp of workplaces) {
    const b = world.blocks[wp.blockIndex];
    if (b && (b.kind === 'cafe' || b.kind === 'shop')) leisureSpots.push({ x: wp.x, z: wp.z });
  }
  if (leisureSpots.length === 0) leisureSpots.push({ x: 0, z: 220 });

  const citizens: CitizenProfile[] = [];
  const homePrimaryByLot = new Map<number, number>();
  const homeCells = new Map<number, number[]>();
  const workCells = new Map<number, number[]>();
  const weekdayTransit = new Map<number, Map<number, number[]>>();
  const weekendTransit = new Map<number, Map<number, number[]>>();

  for (let lotIndex = 0; lotIndex < world.houseLots.length; lotIndex++) {
    const lot = world.houseLots[lotIndex];
    if (!lot) continue;
    const residentCount = lot.style === 'apartments' ? CITIZENS.apartmentsResidents : 1;
    const drive = drivePadForLot(lot);
    const doorId = findNearestDoorId(world, lot.path.x, lot.path.z, CITIZENS.doorSearchMetres);
    const doorDef = doorId !== null ? world.doors.defs[doorId] : undefined;
    const homeDoorX = doorDef ? doorDef.x : lot.path.x;
    const homeDoorZ = doorDef ? doorDef.z : lot.path.z;
    const homeInsideX = lot.x;
    const homeInsideZ = lot.z;
    const roadSpot = spotNear(world, drive.x, drive.z);

    for (let r = 0; r < residentCount; r++) {
      const id = citizens.length;
      const first = FIRST_NAMES[Math.floor(rng.next() * FIRST_NAMES.length)] ?? 'Maya';
      const last = LAST_NAMES[Math.floor(rng.next() * LAST_NAMES.length)] ?? 'Vega';
      const workPickIdx = weightedWork[Math.floor(rng.next() * weightedWork.length)] ?? 0;
      const work = workplaces[workPickIdx] ?? { blockIndex: 0, x: 0, z: 0, doorId: null, weight: 1 };
      const route = getOrCreateRoute(drive.x, drive.z, work.x, work.z);
      const startPose = sampleRoutePose(route, 0, 1);
      const endPose = sampleRoutePose(route, route.totalMetres, 1);
      const commuteDurationMin = Math.max(
        CITIZENS.minCommuteMinutes,
        Math.round((route.totalMetres / CITIZENS.cruiseSpeedMs) * 10) / 10,
      );

      const lunch = placeLunchSpot(world, work.x, work.z, endPose.x, endPose.z, leisureSpots, rng);
      const hasWeekendTrip = rng.next() < CITIZENS.weekendTripShare;
      let leisure = leisureSpots[Math.floor(rng.next() * leisureSpots.length)] ?? { x: 0, z: 220 };
      if (hasWeekendTrip && rng.next() < 0.7) {
        const nearest: { readonly spot: LunchAnchor; readonly dist: number }[] = [];
        for (const cand of leisureSpots) {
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
      const weekendRoute = hasWeekendTrip ? getOrCreateRoute(drive.x, drive.z, leisure.x, leisure.z) : null;
      const weekendDurationMin = weekendRoute
        ? Math.max(CITIZENS.minCommuteMinutes, Math.round((weekendRoute.totalMetres / CITIZENS.cruiseSpeedMs) * 10) / 10)
        : 0;
      const schedule = pickCitizenSchedule(
        rng,
        commuteDurationMin,
        weekendDurationMin,
        hasWeekendTrip,
        lunch.lunchDistanceMetres,
      );

      const paint = CITIZENS.paints[Math.floor((lot.tone * 997 + r * 3)) % CITIZENS.paints.length] ?? 0xe9e8e3;
      const profile: CitizenProfile = {
        id,
        name: `${first} ${last}`,
        seed: (seed + id * 7919) >>> 0,
        paint,
        homeLotIndex: lotIndex,
        isPrimaryHomeDriver: r === 0,
        homeDoorId: doorId,
        homeDoorX,
        homeDoorZ,
        homeInsideX,
        homeInsideZ,
        homeDrive: drive,
        homeRoadX: roadSpot ? startPose.x : drive.x,
        homeRoadZ: roadSpot ? startPose.z : drive.z,
        homeRoadYaw: startPose.yaw,
        workBlockIndex: work.blockIndex,
        workDoorId: work.doorId,
        workX: work.x,
        workZ: work.z,
        workExitX: lunch.workExitX,
        workExitZ: lunch.workExitZ,
        lunchX: lunch.lunchX,
        lunchZ: lunch.lunchZ,
        workRoadX: endPose.x,
        workRoadZ: endPose.z,
        weekendX: leisure.x,
        weekendZ: leisure.z,
        schedule,
        commuteRouteId: route.id,
        commuteDurationMin,
        weekendRouteId: weekendRoute ? weekendRoute.id : null,
        weekendDurationMin,
      };
      citizens.push(profile);
      if (r === 0) homePrimaryByLot.set(lotIndex, id);
      pushCell(homeCells, citizenCellKey(drive.x, drive.z), id);
      const workCell = citizenCellKey(work.x, work.z);
      pushCell(workCells, workCell, id);
      const lunchCell = citizenCellKey(lunch.lunchX, lunch.lunchZ);
      if (lunchCell !== workCell) pushCell(workCells, lunchCell, id);
      registerRouteTransit(weekdayTransit, route, schedule.departMin, commuteDurationMin, 1, id);
      registerRouteTransit(weekdayTransit, route, schedule.workEndMin, commuteDurationMin, -1, id);
      if (weekendRoute) {
        registerRouteTransit(weekendTransit, weekendRoute, schedule.weekendDepartMin, weekendDurationMin, 1, id);
        registerRouteTransit(weekendTransit, weekendRoute, schedule.weekendReturnMin, weekendDurationMin, -1, id);
        if (schedule.hasEveningTrip) {
          registerRouteTransit(weekdayTransit, weekendRoute, schedule.eveningDepartMin, weekendDurationMin, 1, id);
          registerRouteTransit(weekdayTransit, weekendRoute, schedule.eveningReturnMin, weekendDurationMin, -1, id);
        }
      }
    }
  }

  return {
    citizens,
    routes,
    homePrimaryByLot,
    homeCells,
    workCells,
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

  for (const obs of observers) {
    const baseCx = Math.floor(obs.x / CITIZENS.cellMetres);
    const baseCz = Math.floor(obs.z / CITIZENS.cellMetres);
    for (let dx = -cellSpan; dx <= cellSpan; dx++) {
      for (let dz = -cellSpan; dz <= cellSpan; dz++) {
        const key = (((baseCx + dx) + 2048) << 12) | (((baseCz + dz) + 2048) & 0xfff);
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
