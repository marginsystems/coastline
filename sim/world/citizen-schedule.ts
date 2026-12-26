import { M } from '../dmath.ts';
import { clamp, lerp } from '../math.ts';
import { mulberry32, type Rng } from '../rng.ts';
import {
  createBaselineMood,
  moodBehaviorOf,
  type CitizenMemory,
  type CitizenScheduleTimes,
} from './citizen-mood.ts';
import { sampleStrollLoop } from './citizen-parking.ts';
import type { CitizenPhaseKind, CitizenProfile, CitizenRegistry, VirtualCitizenState } from './citizens.ts';
import { sampleRoutePose } from './citizens.ts';
import { spotNear } from './gps.ts';
import { evaluateOuting } from './townsfolk.ts';
import { decomposeWorldTime, WORLD_CLOCK } from './world-clock.ts';
import { pushOutOfBlocks, type World } from './world.ts';

export const CITIZEN_SCHEDULE = {
  earlyShiftShare: 0.18,
  standardShiftShare: 0.78,
  lunchBreakShare: 0.88,
  eveningTripShare: 0.55,
  weekdayOffShare: 0.32,
  homeWorkerShare: 0.3,
  homeWorkerSalt: 0x6b43a9b5,
  lunchMinMetres: 18,
  lunchMaxMetres: 38,
  lunchSpotSearchMetres: 44,
  lunchSidewalkOffset: 2.2,
  lunchWalkMinBound: 6,
  lunchWalkMaxBound: 26,
  lunchStayMinBase: 12,
  lunchStayMinSpan: 14,
  walkSpeedMs: 1.55,
  cruiseSpeedMs: 13.5,
  drivewaySpeedMs: 3.6,
  walkTransitionMinutes: 0.28,
  drivewayTransitionMinutes: 0.18,
  parkTransitionMinutes: 0.2,
  strollLoopCycleMinutes: 34,
} as const;

export type CitizenShiftKind = 'early' | 'standard' | 'late';

export interface CitizenSchedule extends CitizenScheduleTimes {
  readonly shift: CitizenShiftKind;
  readonly offDayMask: number;
  readonly lunchStartMin: number;
  readonly lunchWalkMin: number;
  readonly lunchStayMin: number;
  readonly hasLunchBreak: boolean;
  readonly eveningDepartMin: number;
  readonly eveningReturnMin: number;
  readonly hasEveningTrip: boolean;
  readonly weekendDepartMin: number;
  readonly weekendReturnMin: number;
  readonly hasWeekendTrip: boolean;
}

export interface LunchAnchor {
  readonly x: number;
  readonly z: number;
}

export interface LunchPlacement {
  readonly workExitX: number;
  readonly workExitZ: number;
  readonly lunchX: number;
  readonly lunchZ: number;
  readonly lunchDistanceMetres: number;
}

const ROTATING_OFF_MASKS = [
  (1 << 0) | (1 << 1),
  (1 << 1) | (1 << 2),
  (1 << 2) | (1 << 3),
  (1 << 3) | (1 << 4),
  (1 << 0) | (1 << 6),
  (1 << 2) | (1 << 6),
  (1 << 4) | (1 << 5),
] as const;

const WEEKEND_OFF_MASK = (1 << 5) | (1 << 6);
const EVERY_DAY_MASK = (1 << 7) - 1;

export function isIndoorPhase(phase: CitizenPhaseKind): boolean {
  return phase === 'sleeping' || phase === 'at-home' || phase === 'at-work';
}

export function isWorkDay(schedule: Pick<CitizenSchedule, 'offDayMask'>, dayIndex: number): boolean {
  const safeDay = ((dayIndex % 7) + 7) % 7;
  return (schedule.offDayMask & (1 << safeDay)) === 0;
}

export function resolveClearPoint(
  world: World,
  x: number,
  z: number,
  radius = 0.7,
): { readonly x: number; readonly z: number } {
  let px = x;
  let pz = z;
  for (let iter = 0; iter < 4; iter++) {
    const push = pushOutOfBlocks(world, px, pz, radius, 0, 1.8);
    if (!push) return { x: px, z: pz };
    px += push.x + push.nx * 0.02;
    pz += push.z + push.nz * 0.02;
  }
  if (!pushOutOfBlocks(world, px, pz, radius, 0, 1.8)) return { x: px, z: pz };
  for (const ring of [1.5, 3, 6, 10, 16, 24, 34]) {
    for (let k = 0; k < 8; k++) {
      const ang = (k / 8) * Math.PI * 2;
      const cx = x + M.cos(ang) * ring;
      const cz = z + M.sin(ang) * ring;
      if (!pushOutOfBlocks(world, cx, cz, radius, 0, 1.8)) return { x: cx, z: cz };
    }
  }
  return { x: px, z: pz };
}

export function pickCitizenSchedule(
  rng: Rng,
  commuteDurationMin: number,
  weekendDurationMin: number,
  hasWeekendTrip: boolean,
  lunchDistanceMetres: number,
  allowWeekdayOff = true,
): CitizenSchedule {
  const shiftRoll = rng.next();
  let shift: CitizenShiftKind;
  let wakeMin: number;
  let departMin: number;
  let workEndMin: number;
  let sleepMin: number;

  if (shiftRoll < CITIZEN_SCHEDULE.earlyShiftShare) {
    shift = 'early';
    wakeMin = Math.round(4 * 60 + 50 + rng.next() * 55);
    departMin = wakeMin + 32 + Math.round(rng.next() * 20);
    workEndMin = clamp(departMin + Math.round(commuteDurationMin) + 5 * 60 + 30 + Math.round((rng.next() - 0.5) * 45), 11 * 60 + 45, 13 * 60 + 45);
    sleepMin = clamp(21 * 60 + 45 + Math.round(rng.next() * 65), 21 * 60 + 30, 22 * 60 + 50);
  } else if (shiftRoll < CITIZEN_SCHEDULE.standardShiftShare) {
    shift = 'standard';
    wakeMin = Math.round(6 * 60 + 10 + rng.next() * 85);
    departMin = wakeMin + 38 + Math.round(rng.next() * 22);
    workEndMin = clamp(departMin + Math.round(commuteDurationMin) + 8 * 60 + Math.round((rng.next() - 0.5) * 65), 15 * 60 + 45, 18 * 60 + 30);
    sleepMin = clamp(22 * 60 + 15 + Math.round(rng.next() * 75), 21 * 60 + 45, 23 * 60 + 35);
  } else {
    shift = 'late';
    wakeMin = Math.round(8 * 60 + 15 + rng.next() * 115);
    departMin = wakeMin + 40 + Math.round(rng.next() * 25);
    workEndMin = clamp(departMin + Math.round(commuteDurationMin) + 7 * 60 + 45 + Math.round((rng.next() - 0.5) * 60), 18 * 60 + 15, 21 * 60 + 15);
    sleepMin = clamp(23 * 60 + 5 + Math.round(rng.next() * 45), 22 * 60 + 50, 23 * 60 + 50);
  }

  const offDayMask = allowWeekdayOff && rng.next() < CITIZEN_SCHEDULE.weekdayOffShare
    ? (ROTATING_OFF_MASKS[Math.floor(rng.next() * ROTATING_OFF_MASKS.length)] ?? WEEKEND_OFF_MASK)
    : WEEKEND_OFF_MASK;

  const workArriveApprox = departMin + commuteDurationMin + 2;
  const lunchWalkMin = clamp(
    Math.round((lunchDistanceMetres / CITIZEN_SCHEDULE.walkSpeedMs) * 10) / 10,
    CITIZEN_SCHEDULE.lunchWalkMinBound,
    CITIZEN_SCHEDULE.lunchWalkMaxBound,
  );
  const lunchStayMin = Math.round(CITIZEN_SCHEDULE.lunchStayMinBase + rng.next() * CITIZEN_SCHEDULE.lunchStayMinSpan);
  const totalLunchMin = lunchWalkMin * 2 + lunchStayMin;
  const earliestLunch = Math.round(workArriveApprox + 120);
  const latestLunch = Math.round(workEndMin - totalLunchMin - 55);
  const hasLunchBreak = rng.next() < CITIZEN_SCHEDULE.lunchBreakShare && latestLunch > earliestLunch + 20;
  const midShift = (workArriveApprox + workEndMin) * 0.5 - totalLunchMin * 0.5;
  const lunchShift = (rng.next() - 0.5) * 90;
  const lunchStartMin = hasLunchBreak
    ? Math.round(clamp(midShift + lunchShift, earliestLunch, latestLunch))
    : Math.round(midShift);

  const weekendDepartMin = 9 * 60 + 15 + Math.round(rng.next() * 240);
  const weekendReturnMin = weekendDepartMin + Math.round(weekendDurationMin) + 85 + Math.round(rng.next() * 125);

  const eveningBase = Math.max(workEndMin + Math.round(commuteDurationMin) + 15, shift === 'early' ? 15 * 60 + 15 : 17 * 60 + 30);
  const eveningDepartMin = eveningBase + Math.round(rng.next() * 45);
  const eveningReturnMin = eveningDepartMin + Math.round(weekendDurationMin) + 28 + Math.round(rng.next() * 32);
  const hasEveningTrip =
    hasWeekendTrip &&
    shift !== 'late' &&
    rng.next() < CITIZEN_SCHEDULE.eveningTripShare &&
    eveningReturnMin + Math.round(weekendDurationMin) + 12 < sleepMin;

  return {
    shift,
    offDayMask,
    wakeMin,
    departMin,
    workEndMin,
    sleepMin,
    lunchStartMin,
    lunchWalkMin,
    lunchStayMin,
    hasLunchBreak,
    eveningDepartMin,
    eveningReturnMin,
    hasEveningTrip,
    weekendDepartMin,
    weekendReturnMin,
    hasWeekendTrip,
  };
}

export function worksFromHome(seed: number): boolean {
  return mulberry32(seed ^ CITIZEN_SCHEDULE.homeWorkerSalt)() < CITIZEN_SCHEDULE.homeWorkerShare;
}

export function atHomeSchedule(schedule: CitizenSchedule): CitizenSchedule {
  return { ...schedule, offDayMask: EVERY_DAY_MASK, hasWeekendTrip: false, hasEveningTrip: false };
}

export function placeLunchSpot(
  world: World,
  workX: number,
  workZ: number,
  workRoadX: number,
  workRoadZ: number,
  anchors: readonly LunchAnchor[],
  rng: Rng,
): LunchPlacement {
  const pushExit = resolveClearPoint(world, workX, workZ, 0.7);
  const workExitX = pushExit.x;
  const workExitZ = pushExit.z;

  const nearby: LunchAnchor[] = [];
  for (const anchor of anchors) {
    const d = M.hypot(anchor.x - workExitX, anchor.z - workExitZ);
    if (d >= CITIZEN_SCHEDULE.lunchMinMetres && d <= CITIZEN_SCHEDULE.lunchSpotSearchMetres) {
      nearby.push(anchor);
    }
  }
  if (nearby.length > 0) {
    const pick = nearby[Math.floor(rng.next() * nearby.length)] ?? nearby[0];
    if (pick) {
      const clear = resolveClearPoint(world, pick.x, pick.z, 0.7);
      const dist = M.hypot(clear.x - workExitX, clear.z - workExitZ);
      if (dist >= 12) {
        return { workExitX, workExitZ, lunchX: clear.x, lunchZ: clear.z, lunchDistanceMetres: dist };
      }
    }
  }

  const roadSpot = spotNear(world, workExitX, workExitZ);
  if (roadSpot) {
    const road = roadSpot.road;
    const dir = rng.next() < 0.5 ? 1 : -1;
    const walkDist = CITIZEN_SCHEDULE.lunchMinMetres + rng.next() * (CITIZEN_SCHEDULE.lunchMaxMetres - CITIZEN_SCHEDULE.lunchMinMetres);
    const targetS = clamp(roadSpot.s + dir * walkDist, 6, Math.max(6, road.length - 6));
    const idx = clamp(Math.floor(targetS / road.spacing), 0, Math.max(0, road.samples.length - 1));
    const sample = road.samples[idx];
    if (sample) {
      const sideSign = (workExitX - sample.x) * sample.nx + (workExitZ - sample.z) * sample.nz >= 0 ? 1 : -1;
      const offset = road.halfWidth + CITIZEN_SCHEDULE.lunchSidewalkOffset;
      const rawX = sample.x + sample.nx * sideSign * offset;
      const rawZ = sample.z + sample.nz * sideSign * offset;
      const clear = resolveClearPoint(world, rawX, rawZ, 0.7);
      const dist = Math.max(CITIZEN_SCHEDULE.lunchMinMetres, M.hypot(clear.x - workExitX, clear.z - workExitZ));
      return { workExitX, workExitZ, lunchX: clear.x, lunchZ: clear.z, lunchDistanceMetres: dist };
    }
  }

  const dx = workRoadX - workExitX;
  const dz = workRoadZ - workExitZ;
  const len = Math.max(1e-4, M.hypot(dx, dz));
  const tangentX = -dz / len;
  const tangentZ = dx / len;
  const sign = rng.next() < 0.5 ? 1 : -1;
  const fallbackDist = 24;
  const clear = resolveClearPoint(world, workExitX + tangentX * sign * fallbackDist, workExitZ + tangentZ * sign * fallbackDist, 0.7);
  return {
    workExitX,
    workExitZ,
    lunchX: clear.x,
    lunchZ: clear.z,
    lunchDistanceMetres: Math.max(12, M.hypot(clear.x - workExitX, clear.z - workExitZ)),
  };
}

function interpolateSegment(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  t: number,
  fallbackYaw: number,
): { readonly x: number; readonly z: number; readonly yaw: number } {
  const f = clamp(t, 0, 1);
  const dx = bx - ax;
  const dz = bz - az;
  const yaw = M.hypot(dx, dz) > 0.05 ? M.atan2(dx, dz) : fallbackYaw;
  return { x: lerp(ax, bx, f), z: lerp(az, bz, f), yaw };
}

function evaluateLeisureTrip(
  registry: CitizenRegistry,
  citizen: CitizenProfile,
  m: number,
  departMin: number,
  returnMin: number,
  driveSpeed: number,
  walkSpeed: number,
  walkDur: number,
  driveDur: number,
  outLabel: string,
  stayLabel: string,
): VirtualCitizenState | null {
  if (citizen.weekendRouteId === null) return null;
  const parkDur = CITIZEN_SCHEDULE.parkTransitionMinutes;
  const lWalkDur = citizen.leisureWalkMin;
  const walkToCarEnd = departMin + walkDur;
  const outDriveStart = walkToCarEnd + driveDur;
  const outArrive = outDriveStart + citizen.weekendDurationMin;
  const parkDone = outArrive + parkDur;
  const strollStart = parkDone + lWalkDur;
  const backDriveStart = Math.max(strollStart + 18, returnMin);
  const strollEnd = Math.max(strollStart + 6, backDriveStart - lWalkDur - parkDur);
  const leaveParkStart = backDriveStart - parkDur;
  const backArrive = backDriveStart + citizen.weekendDurationMin;
  const pullInDone = backArrive + driveDur;
  const backDone = pullInDone + walkDur;
  if (m < departMin || m >= backDone) return null;

  const park = citizen.leisurePark;
  const loopStart = citizen.leisureLoop.waypoints[0] ?? { x: park.x, z: park.z };

  if (m < walkToCarEnd) {
    const p = clamp((m - departMin) / walkDur, 0, 1);
    const pos = interpolateSegment(citizen.homeDoorX, citizen.homeDoorZ, citizen.homeDrive.x, citizen.homeDrive.z, p, citizen.homeDrive.yaw);
    return {
      citizenId: citizen.id, phase: 'walking-to-car', tripKind: 'leisure', x: pos.x, z: pos.z, yaw: pos.yaw, speed: walkSpeed,
      inVehicle: false, indoor: false, carAtHome: true, carLocation: 'home', routeId: citizen.weekendRouteId, routeS: 0, routeDirection: 1,
      doorId: citizen.homeDoorId, progress: p, activityLabel: 'Heading to car',
    };
  }
  if (m < outDriveStart) {
    const p = clamp((m - walkToCarEnd) / driveDur, 0, 1);
    const pos = interpolateSegment(citizen.homeDrive.x, citizen.homeDrive.z, citizen.homeRoadX, citizen.homeRoadZ, p, citizen.homeRoadYaw);
    return {
      citizenId: citizen.id, phase: 'backing-out', tripKind: 'leisure', x: pos.x, z: pos.z, yaw: pos.yaw, speed: CITIZEN_SCHEDULE.drivewaySpeedMs,
      inVehicle: true, indoor: false, carAtHome: false, carLocation: 'driving', routeId: citizen.weekendRouteId, routeS: 0, routeDirection: 1,
      doorId: citizen.homeDoorId, progress: p, activityLabel: 'Heading out',
    };
  }
  if (m < outArrive) {
    const route = registry.routes[citizen.weekendRouteId];
    const p = clamp((m - outDriveStart) / Math.max(0.5, citizen.weekendDurationMin), 0, 1);
    const s = route ? p * route.totalMetres : 0;
    const pose = route ? sampleRoutePose(route, s, 1) : { x: citizen.homeRoadX, z: citizen.homeRoadZ, yaw: citizen.homeRoadYaw };
    return {
      citizenId: citizen.id, phase: 'driving-leisure', tripKind: 'leisure', x: pose.x, z: pose.z, yaw: pose.yaw, speed: driveSpeed,
      inVehicle: true, indoor: false, carAtHome: false, carLocation: 'driving', routeId: citizen.weekendRouteId, routeS: s, routeDirection: 1,
      doorId: null, progress: p, activityLabel: outLabel,
    };
  }
  if (m < parkDone) {
    const p = clamp((m - outArrive) / parkDur, 0, 1);
    const pos = interpolateSegment(park.roadX, park.roadZ, park.x, park.z, p, park.yaw);
    return {
      citizenId: citizen.id, phase: 'parking-at-leisure', tripKind: 'leisure', x: pos.x, z: pos.z, yaw: p > 0.65 ? park.yaw : pos.yaw, speed: CITIZEN_SCHEDULE.drivewaySpeedMs,
      inVehicle: true, indoor: false, carAtHome: false, carLocation: 'driving', routeId: citizen.weekendRouteId, routeS: 0, routeDirection: 1,
      doorId: null, progress: p, activityLabel: 'Parking for outing',
    };
  }
  if (m < strollStart) {
    const p = clamp((m - parkDone) / Math.max(0.05, lWalkDur), 0, 1);
    const pos = interpolateSegment(park.x, park.z, loopStart.x, loopStart.z, p, park.yaw);
    return {
      citizenId: citizen.id, phase: 'walking-to-leisure', tripKind: 'leisure', x: pos.x, z: pos.z, yaw: pos.yaw, speed: walkSpeed,
      inVehicle: false, indoor: false, carAtHome: false, carLocation: 'leisure-park', routeId: null, routeS: 0, routeDirection: 1,
      doorId: null, progress: p, activityLabel: 'Heading out on foot',
    };
  }
  if (m < strollEnd) {
    const elapsedMin = m - strollStart;
    const spanMin = Math.max(1, strollEnd - strollStart);
    const loops = Math.max(1, Math.round(spanMin / CITIZEN_SCHEDULE.strollLoopCycleMinutes));
    const loopFrac = ((elapsedMin / spanMin) * loops) % 1;
    const sample = sampleStrollLoop(citizen.leisureLoop, loopFrac);
    return {
      citizenId: citizen.id, phase: 'at-leisure', tripKind: 'leisure', x: sample.x, z: sample.z, yaw: sample.yaw, speed: sample.speed,
      inVehicle: false, indoor: false, carAtHome: false, carLocation: 'leisure-park', routeId: null, routeS: 0, routeDirection: 1,
      doorId: null, progress: loopFrac, activityLabel: stayLabel,
    };
  }
  if (m < leaveParkStart) {
    const p = clamp((m - strollEnd) / Math.max(0.05, leaveParkStart - strollEnd), 0, 1);
    const pos = interpolateSegment(loopStart.x, loopStart.z, park.x, park.z, p, park.yaw);
    return {
      citizenId: citizen.id, phase: 'walking-from-leisure', tripKind: 'leisure', x: pos.x, z: pos.z, yaw: pos.yaw, speed: walkSpeed,
      inVehicle: false, indoor: false, carAtHome: false, carLocation: 'leisure-park', routeId: citizen.leisureReturnId ?? citizen.weekendRouteId, routeS: 0, routeDirection: -1,
      doorId: null, progress: p, activityLabel: 'Returning to parked car',
    };
  }
  if (m < backDriveStart) {
    const p = clamp((m - leaveParkStart) / parkDur, 0, 1);
    const pos = interpolateSegment(park.x, park.z, park.roadX, park.roadZ, p, park.roadYaw);
    return {
      citizenId: citizen.id, phase: 'leaving-leisure-parking', tripKind: 'leisure', x: pos.x, z: pos.z, yaw: pos.yaw, speed: CITIZEN_SCHEDULE.drivewaySpeedMs,
      inVehicle: true, indoor: false, carAtHome: false, carLocation: 'driving', routeId: citizen.leisureReturnId ?? citizen.weekendRouteId, routeS: 0, routeDirection: -1,
      doorId: null, progress: p, activityLabel: 'Pulling out of parking',
    };
  }
  if (m < backArrive) {
    const route = registry.routes[citizen.leisureReturnId ?? citizen.weekendRouteId];
    const p = clamp((m - backDriveStart) / Math.max(0.5, citizen.weekendDurationMin), 0, 1);
    const s = route ? (1 - p) * route.totalMetres : 0;
    const pose = route ? sampleRoutePose(route, s, -1) : { x: citizen.homeRoadX, z: citizen.homeRoadZ, yaw: citizen.homeRoadYaw };
    return {
      citizenId: citizen.id, phase: 'driving-from-leisure', tripKind: 'leisure', x: pose.x, z: pose.z, yaw: pose.yaw, speed: driveSpeed,
      inVehicle: true, indoor: false, carAtHome: false, carLocation: 'driving', routeId: citizen.leisureReturnId ?? citizen.weekendRouteId, routeS: s, routeDirection: -1,
      doorId: citizen.homeDoorId, progress: p, activityLabel: 'Heading home',
    };
  }
  if (m < pullInDone) {
    const p = clamp((m - backArrive) / driveDur, 0, 1);
    const pos = interpolateSegment(citizen.homeRoadX, citizen.homeRoadZ, citizen.homeDrive.x, citizen.homeDrive.z, p, citizen.homeDrive.yaw);
    return {
      citizenId: citizen.id, phase: 'pulling-in', tripKind: 'leisure', x: pos.x, z: pos.z, yaw: citizen.homeDrive.yaw, speed: 0,
      inVehicle: true, indoor: false, carAtHome: false, carLocation: 'driving', routeId: citizen.leisureReturnId ?? citizen.weekendRouteId, routeS: 0, routeDirection: -1,
      doorId: citizen.homeDoorId, progress: p, activityLabel: 'Pulling into driveway',
    };
  }
  const p = clamp((m - pullInDone) / walkDur, 0, 1);
  const pos = interpolateSegment(citizen.homeDrive.x, citizen.homeDrive.z, citizen.homeDoorX, citizen.homeDoorZ, p, citizen.homeDrive.yaw);
  return {
    citizenId: citizen.id, phase: 'walking-home', tripKind: 'leisure', x: pos.x, z: pos.z, yaw: pos.yaw, speed: walkSpeed,
    inVehicle: false, indoor: false, carAtHome: true, carLocation: 'home', routeId: null, routeS: 0, routeDirection: -1,
    doorId: citizen.homeDoorId, progress: p, activityLabel: 'Walking inside home',
  };
}

export function evaluateCitizenState(
  registry: CitizenRegistry,
  citizenId: number,
  totalMinutes: number,
  memory?: Readonly<CitizenMemory>,
): VirtualCitizenState {
  const citizen = registry.citizens[citizenId];
  if (!citizen) {
    return {
      citizenId, phase: 'sleeping', tripKind: 'commute', x: 0, z: 0, yaw: 0, speed: 0,
      inVehicle: false, indoor: true, carAtHome: true, carLocation: 'home', routeId: null, routeS: 0, routeDirection: 1,
      doorId: null, progress: 0, activityLabel: 'At home',
    };
  }

  if (citizen.outing) return evaluateOuting(citizen, citizen.outing, totalMinutes, sampleStrollLoop);

  const time = decomposeWorldTime(totalMinutes);
  const m = time.minuteOfDay;
  const mood = memory ?? createBaselineMood();
  const behavior = moodBehaviorOf(mood);
  const delay = memory ? memory.delayMinutes : 0;
  const oversleep = behavior.oversleepMinutes;
  const walkDur = CITIZEN_SCHEDULE.walkTransitionMinutes;
  const driveDur = CITIZEN_SCHEDULE.drivewayTransitionMinutes;
  const parkDur = CITIZEN_SCHEDULE.parkTransitionMinutes;
  const walkSpeed = CITIZEN_SCHEDULE.walkSpeedMs * behavior.walkSpeedScale;
  const driveSpeed = CITIZEN_SCHEDULE.cruiseSpeedMs * behavior.driveSpeedScale;
  const sch = citizen.schedule;
  const carUsable = !memory || memory.carWreckedUntilMinute <= totalMinutes;

  const homeState = (phase: 'sleeping' | 'at-home', label: string): VirtualCitizenState => ({
    citizenId, phase, tripKind: 'commute', x: citizen.homeInsideX, z: citizen.homeInsideZ, yaw: citizen.homeDrive.yaw, speed: 0,
    inVehicle: false, indoor: true, carAtHome: carUsable, carLocation: carUsable ? 'home' : 'none', routeId: null, routeS: 0, routeDirection: 1,
    doorId: citizen.homeDoorId, progress: 0, activityLabel: label,
  });

  if (isWorkDay(sch, time.dayIndex)) {
    const leaveStart = sch.departMin + oversleep + delay;
    const backOutStart = leaveStart + walkDur;
    const driveWorkStart = backOutStart + driveDur;
    const workArrive = driveWorkStart + citizen.commuteDurationMin;
    const workParkDone = workArrive + parkDur;
    const workWalkInDone = workParkDone + citizen.workWalkMin;
    const leaveWorkDriveStart = Math.max(workWalkInDone + 25, sch.workEndMin + delay);
    const leaveParkStart = leaveWorkDriveStart - parkDur;
    const leaveWorkWalkStart = leaveParkStart - citizen.workWalkMin;
    const homeRoadArrive = leaveWorkDriveStart + citizen.commuteDurationMin;
    const parkDone = homeRoadArrive + driveDur;
    const walkInDone = parkDone + walkDur;
    const bedtime = Math.min(WORLD_CLOCK.minutesPerDay - 10, sch.sleepMin + (memory ? memory.pendingSleepShiftMinutes : 0));

    if (m < sch.wakeMin + oversleep) return homeState('sleeping', 'Sleeping at home');
    if (m < leaveStart) return homeState('at-home', 'Getting ready for work');
    if (!carUsable) {
      if (m >= bedtime) return homeState('sleeping', 'Sleeping at home');
      if (memory && memory.wreckX !== null && memory.wreckZ !== null) {
        return {
          citizenId, phase: 'at-leisure', tripKind: 'commute', x: memory.wreckX, z: memory.wreckZ, yaw: memory.wreckYaw, speed: 0,
          inVehicle: false, indoor: false, carAtHome: false, carLocation: 'none', routeId: null, routeS: 0, routeDirection: 1,
          doorId: null, progress: 0, activityLabel: 'Stranded (car wrecked)',
        };
      }
      return homeState('at-home', 'Home (car in repair)');
    }
    if (m < backOutStart) {
      const p = (m - leaveStart) / walkDur;
      const pos = interpolateSegment(citizen.homeDoorX, citizen.homeDoorZ, citizen.homeDrive.x, citizen.homeDrive.z, p, citizen.homeDrive.yaw);
      return {
        citizenId, phase: 'walking-to-car', tripKind: 'commute', x: pos.x, z: pos.z, yaw: pos.yaw, speed: walkSpeed,
        inVehicle: false, indoor: false, carAtHome: true, carLocation: 'home', routeId: citizen.commuteRouteId, routeS: 0, routeDirection: 1,
        doorId: citizen.homeDoorId, progress: p, activityLabel: 'Heading to car',
      };
    }
    if (m < driveWorkStart) {
      const p = (m - backOutStart) / driveDur;
      const pos = interpolateSegment(citizen.homeDrive.x, citizen.homeDrive.z, citizen.homeRoadX, citizen.homeRoadZ, p, citizen.homeRoadYaw);
      return {
        citizenId, phase: 'backing-out', tripKind: 'commute', x: pos.x, z: pos.z, yaw: pos.yaw, speed: CITIZEN_SCHEDULE.drivewaySpeedMs,
        inVehicle: true, indoor: false, carAtHome: false, carLocation: 'driving', routeId: citizen.commuteRouteId, routeS: 0, routeDirection: 1,
        doorId: citizen.homeDoorId, progress: p, activityLabel: 'Leaving driveway',
      };
    }
    if (m < workArrive) {
      const route = registry.routes[citizen.commuteRouteId];
      const p = clamp((m - driveWorkStart) / Math.max(0.5, citizen.commuteDurationMin), 0, 1);
      const s = route ? p * route.totalMetres : 0;
      const pose = route ? sampleRoutePose(route, s, 1) : { x: citizen.workRoadX, z: citizen.workRoadZ, yaw: 0 };
      return {
        citizenId, phase: 'driving-to-work', tripKind: 'commute', x: pose.x, z: pose.z, yaw: pose.yaw, speed: driveSpeed,
        inVehicle: true, indoor: false, carAtHome: false, carLocation: 'driving', routeId: citizen.commuteRouteId, routeS: s, routeDirection: 1,
        doorId: citizen.workDoorId, progress: p, activityLabel: 'Driving to work',
      };
    }
    if (m < workParkDone) {
      const p = clamp((m - workArrive) / parkDur, 0, 1);
      const pos = interpolateSegment(citizen.workPark.roadX, citizen.workPark.roadZ, citizen.workPark.x, citizen.workPark.z, p, citizen.workPark.yaw);
      return {
        citizenId, phase: 'parking-at-work', tripKind: 'commute', x: pos.x, z: pos.z, yaw: p > 0.65 ? citizen.workPark.yaw : pos.yaw, speed: CITIZEN_SCHEDULE.drivewaySpeedMs,
        inVehicle: true, indoor: false, carAtHome: false, carLocation: 'driving', routeId: citizen.commuteRouteId, routeS: 0, routeDirection: 1,
        doorId: citizen.workDoorId, progress: p, activityLabel: 'Parking near work',
      };
    }
    if (m < workWalkInDone) {
      const p = clamp((m - workParkDone) / Math.max(0.05, citizen.workWalkMin), 0, 1);
      const pos = interpolateSegment(citizen.workPark.x, citizen.workPark.z, citizen.workExitX, citizen.workExitZ, p, citizen.workPark.yaw);
      return {
        citizenId, phase: 'walking-to-work', tripKind: 'commute', x: pos.x, z: pos.z, yaw: pos.yaw, speed: walkSpeed,
        inVehicle: false, indoor: false, carAtHome: false, carLocation: 'work-park', routeId: null, routeS: 0, routeDirection: 1,
        doorId: citizen.workDoorId, progress: p, activityLabel: 'Walking into work',
      };
    }
    if (m < leaveWorkWalkStart) {
      if (sch.hasLunchBreak) {
        const lunchStart = sch.lunchStartMin + Math.min(delay, 30);
        const lunchArrive = lunchStart + sch.lunchWalkMin;
        const lunchLeave = lunchArrive + sch.lunchStayMin;
        const lunchDone = lunchLeave + sch.lunchWalkMin;
        if (lunchStart > workWalkInDone + 20 && lunchDone < leaveWorkWalkStart - 15) {
          if (m >= lunchStart && m < lunchArrive) {
            const p = clamp((m - lunchStart) / Math.max(0.5, sch.lunchWalkMin), 0, 1);
            const pos = interpolateSegment(citizen.workExitX, citizen.workExitZ, citizen.lunchX, citizen.lunchZ, p, 0);
            return {
              citizenId, phase: 'walking-to-lunch', tripKind: 'commute', x: pos.x, z: pos.z, yaw: pos.yaw, speed: walkSpeed,
              inVehicle: false, indoor: false, carAtHome: false, carLocation: 'work-park', routeId: null, routeS: 0, routeDirection: 1,
              doorId: citizen.workDoorId, progress: p, activityLabel: 'Heading out for lunch',
            };
          }
          if (m >= lunchArrive && m < lunchLeave) {
            const dx = citizen.workExitX - citizen.lunchX;
            const dz = citizen.workExitZ - citizen.lunchZ;
            const yaw = M.hypot(dx, dz) > 0.05 ? M.atan2(dx, dz) : 0;
            return {
              citizenId, phase: 'at-lunch', tripKind: 'commute', x: citizen.lunchX, z: citizen.lunchZ, yaw, speed: 0,
              inVehicle: false, indoor: false, carAtHome: false, carLocation: 'work-park', routeId: null, routeS: 0, routeDirection: 1,
              doorId: null, progress: 0, activityLabel: 'On lunch break',
            };
          }
          if (m >= lunchLeave && m < lunchDone) {
            const p = clamp((m - lunchLeave) / Math.max(0.5, sch.lunchWalkMin), 0, 1);
            const pos = interpolateSegment(citizen.lunchX, citizen.lunchZ, citizen.workExitX, citizen.workExitZ, p, 0);
            return {
              citizenId, phase: 'walking-from-lunch', tripKind: 'commute', x: pos.x, z: pos.z, yaw: pos.yaw, speed: walkSpeed,
              inVehicle: false, indoor: false, carAtHome: false, carLocation: 'work-park', routeId: null, routeS: 0, routeDirection: -1,
              doorId: citizen.workDoorId, progress: p, activityLabel: 'Heading back to work',
            };
          }
        }
      }
      return {
        citizenId, phase: 'at-work', tripKind: 'commute', x: citizen.workInsideX, z: citizen.workInsideZ, yaw: citizen.workYaw, speed: 0,
        inVehicle: false, indoor: true, carAtHome: false, carLocation: 'work-park', routeId: null, routeS: 0, routeDirection: 1,
        doorId: citizen.workDoorId, progress: 0, activityLabel: 'At work',
      };
    }
    if (m < leaveParkStart) {
      const p = clamp((m - leaveWorkWalkStart) / Math.max(0.05, citizen.workWalkMin), 0, 1);
      const pos = interpolateSegment(citizen.workExitX, citizen.workExitZ, citizen.workPark.x, citizen.workPark.z, p, citizen.workPark.yaw);
      return {
        citizenId, phase: 'walking-from-work', tripKind: 'commute', x: pos.x, z: pos.z, yaw: pos.yaw, speed: walkSpeed,
        inVehicle: false, indoor: false, carAtHome: false, carLocation: 'work-park', routeId: citizen.homeRouteId ?? citizen.commuteRouteId, routeS: 0, routeDirection: -1,
        doorId: citizen.workDoorId, progress: p, activityLabel: 'Walking to parked car',
      };
    }
    if (m < leaveWorkDriveStart) {
      const p = clamp((m - leaveParkStart) / parkDur, 0, 1);
      const pos = interpolateSegment(citizen.workPark.x, citizen.workPark.z, citizen.workPark.roadX, citizen.workPark.roadZ, p, citizen.workPark.roadYaw);
      return {
        citizenId, phase: 'leaving-work-parking', tripKind: 'commute', x: pos.x, z: pos.z, yaw: pos.yaw, speed: CITIZEN_SCHEDULE.drivewaySpeedMs,
        inVehicle: true, indoor: false, carAtHome: false, carLocation: 'driving', routeId: citizen.homeRouteId ?? citizen.commuteRouteId, routeS: 0, routeDirection: -1,
        doorId: null, progress: p, activityLabel: 'Pulling out of parking',
      };
    }
    if (m < homeRoadArrive) {
      const route = registry.routes[citizen.homeRouteId ?? citizen.commuteRouteId];
      const p = clamp((m - leaveWorkDriveStart) / Math.max(0.5, citizen.commuteDurationMin), 0, 1);
      const s = route ? (1 - p) * route.totalMetres : 0;
      const pose = route ? sampleRoutePose(route, s, -1) : { x: citizen.homeRoadX, z: citizen.homeRoadZ, yaw: citizen.homeRoadYaw };
      return {
        citizenId, phase: 'driving-home', tripKind: 'commute', x: pose.x, z: pose.z, yaw: pose.yaw, speed: driveSpeed,
        inVehicle: true, indoor: false, carAtHome: false, carLocation: 'driving', routeId: citizen.homeRouteId ?? citizen.commuteRouteId, routeS: s, routeDirection: -1,
        doorId: citizen.homeDoorId, progress: p, activityLabel: 'Driving home from work',
      };
    }
    if (m < parkDone) {
      const p = (m - homeRoadArrive) / driveDur;
      const pos = interpolateSegment(citizen.homeRoadX, citizen.homeRoadZ, citizen.homeDrive.x, citizen.homeDrive.z, p, citizen.homeDrive.yaw);
      return {
        citizenId, phase: 'pulling-in', tripKind: 'commute', x: pos.x, z: pos.z, yaw: citizen.homeDrive.yaw, speed: 0,
        inVehicle: true, indoor: false, carAtHome: false, carLocation: 'driving', routeId: citizen.homeRouteId ?? citizen.commuteRouteId, routeS: 0, routeDirection: -1,
        doorId: citizen.homeDoorId, progress: p, activityLabel: 'Pulling into driveway',
      };
    }
    if (m < walkInDone) {
      const p = (m - parkDone) / walkDur;
      const pos = interpolateSegment(citizen.homeDrive.x, citizen.homeDrive.z, citizen.homeDoorX, citizen.homeDoorZ, p, citizen.homeDrive.yaw);
      return {
        citizenId, phase: 'walking-home', tripKind: 'commute', x: pos.x, z: pos.z, yaw: pos.yaw, speed: walkSpeed,
        inVehicle: false, indoor: false, carAtHome: true, carLocation: 'home', routeId: null, routeS: 0, routeDirection: -1,
        doorId: citizen.homeDoorId, progress: p, activityLabel: 'Walking inside home',
      };
    }
    if (sch.hasEveningTrip && delay < 25 && sch.eveningDepartMin > walkInDone + 15 && sch.eveningReturnMin + citizen.weekendDurationMin + 10 < bedtime) {
      const evening = evaluateLeisureTrip(
        registry, citizen, m, sch.eveningDepartMin, sch.eveningReturnMin, driveSpeed, walkSpeed, walkDur, driveDur,
        'Evening errand', 'Strolling Main Street',
      );
      if (evening) return evening;
    }
    return m >= bedtime ? homeState('sleeping', 'Sleeping at home') : homeState('at-home', 'Home for the evening');
  }

  const offWake = sch.wakeMin + 75 + oversleep;
  if (m < offWake) return homeState('sleeping', 'Sleeping in');
  if (!sch.hasWeekendTrip || citizen.weekendRouteId === null || !carUsable) {
    if (m >= Math.min(WORLD_CLOCK.minutesPerDay - 10, sch.sleepMin + 45)) return homeState('sleeping', 'Sleeping at home');
    if (!carUsable && memory && memory.wreckX !== null && memory.wreckZ !== null) {
      return {
        citizenId, phase: 'at-leisure', tripKind: 'leisure', x: memory.wreckX, z: memory.wreckZ, yaw: memory.wreckYaw, speed: 0,
        inVehicle: false, indoor: false, carAtHome: false, carLocation: 'none', routeId: null, routeS: 0, routeDirection: 1,
        doorId: null, progress: 0, activityLabel: 'Stranded (car wrecked)',
      };
    }
    return homeState('at-home', !carUsable ? 'Home (car in repair)' : sch.offDayMask === EVERY_DAY_MASK ? 'Working from home' : 'Relaxing at home (day off)');
  }

  const dayOffTrip = evaluateLeisureTrip(
    registry, citizen, m, sch.weekendDepartMin + delay, sch.weekendReturnMin + delay, driveSpeed, walkSpeed, walkDur, driveDur,
    'Day-off outing', 'Strolling around town',
  );
  if (dayOffTrip) return dayOffTrip;
  if (m < sch.weekendDepartMin + delay) return homeState('at-home', 'Day-off morning at home');
  return m >= Math.min(WORLD_CLOCK.minutesPerDay - 10, sch.sleepMin + 45)
    ? homeState('sleeping', 'Sleeping at home')
    : homeState('at-home', 'Home for the evening');
}
