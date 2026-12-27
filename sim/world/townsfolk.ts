import { M } from '../dmath.ts';
import { mod } from '../math.ts';
import { createRng, type Rng } from '../rng.ts';
import type { ParkingStall, StrollLoop, StrollSample } from './citizen-parking.ts';
import type { CitizenSchedule } from './citizen-schedule.ts';
import type { CitizenProfile, VirtualCitizenState } from './citizens.ts';
import { awakeAtHome, homeForLunch } from './households.ts';
import { onAnyRoad, type Road } from './roads.ts';
import { decomposeWorldTime, WORLD_CLOCK } from './world-clock.ts';
import { pushOutOfBlocks, sandStartAt, shoreAt, type World } from './world.ts';

export const TOWNSFOLK = {
  seed: 5923,
  body: 0.45,
  bodyHeight: 1.8,
  outbound: 1.95,
  inbound: 2.85,
  lanes: [1.65, 1.95, 2.25, 2.55, 2.85, 3.15],
  sidestep: 0.95,
  lookMetres: 0.7,
  roadGap: 0.4,
  leg: [26, 84],
  metresPerWalker: { downtown: 26, residential: 78, beach: 21 },
  waypointMetres: 12,
  shoreGap: [8, 13],
  beachMinimum: 26,
  beachEdge: 40,
  outFromMinutes: [4 * 60 + 40, 7 * 60 + 20],
  outUntilMinutes: [20 * 60 + 40, 23 * 60 + 50],
  walkSpeedMs: 1.38,
  secondsPerMinute: 60,
  offEveryDay: 0x7f,
} as const;

export interface TownsfolkOuting {
  readonly fromMinute: number;
  readonly untilMinute: number;
  readonly phase: number;
}

type Point = { readonly x: number; readonly z: number };

function loopThrough(points: readonly Point[]): StrollLoop | null {
  const first = points[0];
  if (!first || points.length < 2) return null;
  const waypoints = [...points, first];
  const segLengths = waypoints.slice(1).map((b, i) => M.hypot(b.x - (waypoints[i]?.x ?? b.x), b.z - (waypoints[i]?.z ?? b.z)));
  return { waypoints, segLengths, totalLength: segLengths.reduce((sum, length) => sum + length, 0) };
}

const standsClear = (world: World, x: number, z: number): boolean =>
  !onAnyRoad(world.index, x, z, TOWNSFOLK.roadGap) && !pushOutOfBlocks(world, x, z, TOWNSFOLK.body, 0, TOWNSFOLK.bodyHeight);

const pathClear = (world: World, a: Point, b: Point): boolean => {
  const parts = Math.ceil(M.hypot(b.x - a.x, b.z - a.z) / TOWNSFOLK.lookMetres);
  for (let i = 1; i < parts; i++) if (!standsClear(world, a.x + (b.x - a.x) * i / parts, a.z + (b.z - a.z) * i / parts)) return false;
  return true;
};

function pavementWalks(world: World, road: Road, side: 1 | -1, rng: Rng): StrollLoop[] {
  const walks: StrollLoop[] = [];
  const at = (index: number, lateral: number): Point | null => {
    const sample = road.samples[index];
    return sample ? { x: sample.x + sample.nx * side * (road.halfWidth + lateral), z: sample.z + sample.nz * side * (road.halfWidth + lateral) } : null;
  };
  const track = (wanted: number): (number | null)[] => {
    const lanes = [...TOWNSFOLK.lanes].sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted));
    let last: { readonly lateral: number; readonly point: Point } | null = null;
    return road.samples.map((_, index) => {
      const before = last;
      last = null;
      for (const lateral of lanes) {
        if (before && Math.abs(lateral - before.lateral) > TOWNSFOLK.sidestep) continue;
        const point = at(index, lateral);
        if (!point || !standsClear(world, point.x, point.z) || (before && !pathClear(world, before.point, point))) continue;
        last = { lateral, point };
        return lateral;
      }
      return null;
    });
  };
  const outward = track(TOWNSFOLK.outbound), homeward = track(TOWNSFOLK.inbound);
  const free = (index: number): boolean => typeof outward[index] === 'number' && typeof homeward[index] === 'number';
  const step = Math.max(1, Math.round(TOWNSFOLK.waypointMetres / road.spacing));
  const add = (from: number, to: number): void => {
    const points: Point[] = [];
    const push = (lanes: readonly (number | null)[], index: number, end: boolean): void => {
      const lateral = lanes[index], bends = lateral !== lanes[index - 1] || lateral !== lanes[index + 1];
      const point = typeof lateral === 'number' && (end || bends || (index - from) % step === 0) ? at(index, lateral) : null;
      if (point) points.push(point);
    };
    for (let i = from; i <= to; i++) push(outward, i, i === from || i === to);
    for (let i = to; i >= from; i--) push(homeward, i, i === from || i === to);
    const loop = loopThrough(points);
    if (loop) walks.push(loop);
  };
  const share = road.residential ? TOWNSFOLK.metresPerWalker.residential : TOWNSFOLK.metresPerWalker.downtown;
  let from = -1, owed = rng.next() * share;
  for (let i = 0; i <= road.samples.length; i++) {
    if (i < road.samples.length && free(i)) {
      if (from < 0) from = i;
      continue;
    }
    const run = from < 0 ? 0 : (i - 1 - from) * road.spacing;
    if (run >= TOWNSFOLK.leg[0]) {
      owed += run;
      while (owed >= share) {
        owed -= share;
        const length = Math.min(run, rng.range(...TOWNSFOLK.leg));
        const start = from + Math.floor(rng.next() * (run - length) / road.spacing);
        add(start, start + Math.floor(length / road.spacing));
      }
    }
    from = -1;
  }
  return walks;
}

function beachWalks(world: World, rng: Rng): StrollLoop[] {
  const walks: StrollLoop[] = [], { minX, maxX } = world.map.bounds;
  for (let x = minX + TOWNSFOLK.beachEdge; x < maxX - TOWNSFOLK.beachEdge - TOWNSFOLK.leg[1]; x += TOWNSFOLK.metresPerWalker.beach * rng.range(0.6, 1.4)) {
    const length = rng.range(...TOWNSFOLK.leg), points: Point[] = [];
    const legs = [[TOWNSFOLK.shoreGap[0], 1], [TOWNSFOLK.shoreGap[1], -1]] as const;
    for (const [gap, heading] of legs) for (let along = 0; along <= length; along += TOWNSFOLK.waypointMetres / 4) {
      const px = x + (heading > 0 ? along : length - along);
      points.push({ x: px, z: shoreAt(world.map, px) - gap });
    }
    if (points.some((point) => shoreAt(world.map, point.x) - sandStartAt(world, point.x) < TOWNSFOLK.beachMinimum || !standsClear(world, point.x, point.z))) continue;
    const loop = loopThrough(points);
    if (loop?.waypoints.every((point, i, all) => i === 0 || pathClear(world, all[i - 1] ?? point, point))) walks.push(loop);
  }
  return walks;
}

export function planTownsfolkWalks(world: World, seed: number = TOWNSFOLK.seed): StrollLoop[] {
  return Array.from(townsfolkWalks(world, seed));
}

export function* townsfolkWalks(world: World, seed: number = TOWNSFOLK.seed): Generator<StrollLoop> {
  const rng = createRng(world.map.seed + seed);
  for (const road of world.roads) {
    if (road.kind === 'street') for (const side of [1, -1] as const) yield* pavementWalks(world, road, side, rng);
  }
  yield* beachWalks(world, rng);
}

const IDLE_SCHEDULE: CitizenSchedule = {
  shift: 'late', offDayMask: TOWNSFOLK.offEveryDay, wakeMin: 0, departMin: 0, workEndMin: 0, sleepMin: WORLD_CLOCK.minutesPerDay,
  lunchStartMin: 0, lunchWalkMin: 0, lunchStayMin: 0, hasLunchBreak: false, eveningDepartMin: 0, eveningReturnMin: 0,
  hasEveningTrip: false, weekendDepartMin: 0, weekendReturnMin: 0, hasWeekendTrip: false,
};

export function townsfolkProfile(id: number, name: string, seed: number, loop: StrollLoop, rng: Rng): CitizenProfile {
  const { x, z } = loop.waypoints[0] ?? { x: 0, z: 0 };
  const stall: ParkingStall = { id: -1, kind: 'curb', x, z, yaw: 0, roadX: x, roadZ: z, roadYaw: 0 };
  return {
    id, name, seed, paint: 0, homeLotIndex: -1, isPrimaryHomeDriver: false,
    homeDoorId: null, homeDoorX: x, homeDoorZ: z, homeInsideX: x, homeInsideZ: z, homeFloorY: 0,
    homeDrive: { x, z, yaw: 0, width: 0, length: 0 }, homeRoadX: x, homeRoadZ: z, homeRoadYaw: 0,
    workBlockIndex: -1, workDoorId: null, workX: x, workZ: z, workInsideX: x, workInsideZ: z, workFloorY: 0, workYaw: 0,
    workRole: 'street', workExitX: x, workExitZ: z, workPark: stall, workWalkMin: 0, lunchX: x, lunchZ: z, workRoadX: x, workRoadZ: z,
    weekendX: x, weekendZ: z, leisurePark: stall, leisureLoop: loop, leisureWalkMin: 0, schedule: IDLE_SCHEDULE,
    commuteRouteId: 0, commuteDurationMin: 0, weekendRouteId: null, weekendDurationMin: 0,
    outing: {
      fromMinute: rng.range(...TOWNSFOLK.outFromMinutes), untilMinute: rng.range(...TOWNSFOLK.outUntilMinutes), phase: rng.next(),
    },
  };
}

export function evaluateOuting(profile: CitizenProfile, outing: TownsfolkOuting, totalMinutes: number, stroll: (loop: StrollLoop, progress: number) => StrollSample): VirtualCitizenState {
  const minute = decomposeWorldTime(totalMinutes).minuteOfDay;
  const lunch = homeForLunch(profile, minute);
  const out = minute >= outing.fromMinute && minute < outing.untilMinute && !lunch;
  if (!out && profile.familyRole) {
    const awake = awakeAtHome(profile, minute);
    return {
      citizenId: profile.id, phase: awake ? 'at-home' : 'sleeping', tripKind: 'leisure',
      x: profile.homeInsideX, z: profile.homeInsideZ, yaw: profile.homeRoadYaw, speed: 0, inVehicle: false, indoor: true,
      carAtHome: false, carLocation: 'none', routeId: null, routeS: 0, routeDirection: 1, doorId: profile.homeDoorId, progress: 0,
      activityLabel: !awake ? 'Sleeping at home' : lunch ? 'Home for lunch' : 'At home with family',
    };
  }
  const lapSeconds = profile.leisureLoop.totalLength / TOWNSFOLK.walkSpeedMs;
  const lapMinutes = lapSeconds * WORLD_CLOCK.defaultScale / TOWNSFOLK.secondsPerMinute;
  const progress = mod(outing.phase + totalMinutes / lapMinutes, 1);
  const sample = stroll(profile.leisureLoop, progress);
  return {
    citizenId: profile.id, phase: out ? 'at-leisure' : 'sleeping', tripKind: 'leisure', x: sample.x, z: sample.z, yaw: sample.yaw,
    speed: out ? sample.speed : 0, inVehicle: false, indoor: !out, carAtHome: false, carLocation: 'none', routeId: null, routeS: 0,
    routeDirection: 1, doorId: null, progress, activityLabel: out ? 'Strolling around town' : 'Sleeping at home',
  };
}
