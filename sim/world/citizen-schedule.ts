import { M } from '../dmath.ts';
import { clamp, lerp } from '../math.ts';
import type { Rng } from '../rng.ts';
import {
  createBaselineMood,
  moodBehaviorOf,
  type CitizenMemory,
  type CitizenScheduleTimes,
} from './citizen-mood.ts';
import type { CitizenPhaseKind, CitizenProfile, CitizenRegistry, VirtualCitizenState } from './citizens.ts';
import { sampleRoutePose } from './citizens.ts';
import { spotNear } from './gps.ts';
import { decomposeWorldTime, WORLD_CLOCK } from './world-clock.ts';
import { pushOutOfBlocks, type World } from './world.ts';

export const CITIZEN_SCHEDULE = {
  earlyShiftShare: 0.18,
  standardShiftShare: 0.78,
  lunchBreakShare: 0.88,
  eveningTripShare: 0.55,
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
} as const;

export type CitizenShiftKind = 'early' | 'standard' | 'late';

export interface CitizenSchedule extends CitizenScheduleTimes {
  readonly shift: CitizenShiftKind;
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

export function isIndoorPhase(phase: CitizenPhaseKind): boolean {
  return phase === 'sleeping' || phase === 'at-home' || phase === 'at-work';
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

  const workArriveApprox = departMin + commuteDurationMin + 1;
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
  const lunchStartMin = hasLunchBreak
    ? Math.round(clamp(midShift + (rng.next() - 0.5) * 90, earliestLunch, latestLunch))
    : Math.round(midShift);

  const weekendDepartMin = 9 * 60 + 30 + Math.round(rng.next() * 220);
  const weekendReturnMin = weekendDepartMin + Math.round(weekendDurationMin) + 85 + Math.round(rng.next() * 125);

  const eveningBase = Math.max(workEndMin + Math.round(commuteDurationMin) + 15, shift === 'early' ? 15 * 60 + 15 : 17 * 60 + 30);
  const eveningDepartMin = eveningBase + Math.round(rng.next() * 45);
  const eveningReturnMin = eveningDepartMin + Math.round(weekendDurationMin) + 20 + Math.round(rng.next() * 25);
  const hasEveningTrip =
    hasWeekendTrip &&
    shift !== 'late' &&
    rng.next() < CITIZEN_SCHEDULE.eveningTripShare &&
    eveningReturnMin + Math.round(weekendDurationMin) + 12 < sleepMin;

  return {
    shift,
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
  walkDur: number,
  driveDur: number,
  outLabel: string,
  stayLabel: string,
): VirtualCitizenState | null {
  if (citizen.weekendRouteId === null) return null;
  const outDriveStart = departMin + walkDur + driveDur;
  const outArrive = outDriveStart + citizen.weekendDurationMin;
  const backStart = Math.max(outArrive + 20, returnMin);
  const backArrive = backStart + citizen.weekendDurationMin;
  const backDone = backArrive + driveDur + walkDur;
  if (m < departMin || m >= backDone) return null;

  if (m < outDriveStart) {
    const p = clamp((m - departMin) / (walkDur + driveDur), 0, 1);
    const pos = interpolateSegment(citizen.homeDrive.x, citizen.homeDrive.z, citizen.homeRoadX, citizen.homeRoadZ, p, citizen.homeRoadYaw);
    return {
      citizenId: citizen.id, phase: 'backing-out', x: pos.x, z: pos.z, yaw: pos.yaw, speed: CITIZEN_SCHEDULE.drivewaySpeedMs,
      inVehicle: true, indoor: false, carAtHome: false, routeId: citizen.weekendRouteId, routeS: 0, routeDirection: 1,
      doorId: citizen.homeDoorId, progress: p, activityLabel: 'Heading out',
    };
  }
  if (m < outArrive) {
    const route = registry.routes[citizen.weekendRouteId];
    const p = clamp((m - outDriveStart) / Math.max(0.5, citizen.weekendDurationMin), 0, 1);
    const s = route ? p * route.totalMetres : 0;
    const pose = route ? sampleRoutePose(route, s, 1) : { x: citizen.homeRoadX, z: citizen.homeRoadZ, yaw: citizen.homeRoadYaw };
    return {
      citizenId: citizen.id, phase: 'driving-leisure', x: pose.x, z: pose.z, yaw: pose.yaw, speed: driveSpeed,
      inVehicle: true, indoor: false, carAtHome: false, routeId: citizen.weekendRouteId, routeS: s, routeDirection: 1,
      doorId: null, progress: p, activityLabel: outLabel,
    };
  }
  if (m < backStart) {
    return {
      citizenId: citizen.id, phase: 'at-leisure', x: citizen.weekendX, z: citizen.weekendZ, yaw: 0, speed: 0,
      inVehicle: false, indoor: false, carAtHome: false, routeId: null, routeS: 0, routeDirection: 1,
      doorId: null, progress: 0, activityLabel: stayLabel,
    };
  }
  if (m < backArrive) {
    const route = registry.routes[citizen.weekendRouteId];
    const p = clamp((m - backStart) / Math.max(0.5, citizen.weekendDurationMin), 0, 1);
    const s = route ? (1 - p) * route.totalMetres : 0;
    const pose = route ? sampleRoutePose(route, s, -1) : { x: citizen.homeRoadX, z: citizen.homeRoadZ, yaw: citizen.homeRoadYaw };
    return {
      citizenId: citizen.id, phase: 'driving-from-leisure', x: pose.x, z: pose.z, yaw: pose.yaw, speed: driveSpeed,
      inVehicle: true, indoor: false, carAtHome: false, routeId: citizen.weekendRouteId, routeS: s, routeDirection: -1,
      doorId: citizen.homeDoorId, progress: p, activityLabel: 'Heading home',
    };
  }
  const p = clamp((m - backArrive) / (driveDur + walkDur), 0, 1);
  const pos = interpolateSegment(citizen.homeRoadX, citizen.homeRoadZ, citizen.homeDrive.x, citizen.homeDrive.z, p, citizen.homeDrive.yaw);
  return {
    citizenId: citizen.id, phase: 'pulling-in', x: pos.x, z: pos.z, yaw: pos.yaw, speed: CITIZEN_SCHEDULE.drivewaySpeedMs,
    inVehicle: true, indoor: false, carAtHome: false, routeId: citizen.weekendRouteId, routeS: 0, routeDirection: -1,
    doorId: citizen.homeDoorId, progress: p, activityLabel: 'Pulling into driveway',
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
      citizenId, phase: 'sleeping', x: 0, z: 0, yaw: 0, speed: 0,
      inVehicle: false, indoor: true, carAtHome: true, routeId: null, routeS: 0, routeDirection: 1,
      doorId: null, progress: 0, activityLabel: 'At home',
    };
  }

  const time = decomposeWorldTime(totalMinutes);
  const m = time.minuteOfDay;
  const mood = memory ?? createBaselineMood();
  const behavior = moodBehaviorOf(mood);
  const delay = memory ? memory.delayMinutes : 0;
  const oversleep = behavior.oversleepMinutes;
  const walkDur = CITIZEN_SCHEDULE.walkTransitionMinutes;
  const driveDur = CITIZEN_SCHEDULE.drivewayTransitionMinutes;
  const walkSpeed = CITIZEN_SCHEDULE.walkSpeedMs * behavior.walkSpeedScale;
  const driveSpeed = CITIZEN_SCHEDULE.cruiseSpeedMs * behavior.driveSpeedScale;
  const sch = citizen.schedule;
  const carUsable = !memory || memory.carWreckedUntilMinute <= totalMinutes;

  const homeState = (phase: 'sleeping' | 'at-home', label: string): VirtualCitizenState => ({
    citizenId, phase, x: citizen.homeInsideX, z: citizen.homeInsideZ, yaw: citizen.homeDrive.yaw, speed: 0,
    inVehicle: false, indoor: true, carAtHome: carUsable, routeId: null, routeS: 0, routeDirection: 1,
    doorId: citizen.homeDoorId, progress: 0, activityLabel: label,
  });

  if (time.isWeekday) {
    const leaveStart = sch.departMin + oversleep + delay;
    const backOutStart = leaveStart + walkDur;
    const driveWorkStart = backOutStart + driveDur;
    const workArrive = driveWorkStart + citizen.commuteDurationMin;
    const leaveWorkStart = Math.max(workArrive + 30, sch.workEndMin + delay);
    const homeRoadArrive = leaveWorkStart + citizen.commuteDurationMin;
    const parkDone = homeRoadArrive + driveDur;
    const walkInDone = parkDone + walkDur;
    const bedtime = sch.sleepMin + (memory ? memory.pendingSleepShiftMinutes : 0);

    if (m < sch.wakeMin + oversleep) return homeState('sleeping', 'Sleeping at home');
    if (m < leaveStart) return homeState('at-home', 'Getting ready for work');
    if (!carUsable) {
      if (m >= bedtime) return homeState('sleeping', 'Sleeping at home');
      if (memory && memory.wreckX !== null && memory.wreckZ !== null) {
        return {
          citizenId, phase: 'at-leisure', x: memory.wreckX, z: memory.wreckZ, yaw: memory.wreckYaw, speed: 0,
          inVehicle: false, indoor: false, carAtHome: false, routeId: null, routeS: 0, routeDirection: 1,
          doorId: null, progress: 0, activityLabel: 'Stranded (car wrecked)',
        };
      }
      return homeState('at-home', 'Home (car in repair)');
    }
    if (m < backOutStart) {
      const p = (m - leaveStart) / walkDur;
      const pos = interpolateSegment(citizen.homeDoorX, citizen.homeDoorZ, citizen.homeDrive.x, citizen.homeDrive.z, p, citizen.homeDrive.yaw);
      return {
        citizenId, phase: 'walking-to-car', x: pos.x, z: pos.z, yaw: pos.yaw, speed: walkSpeed,
        inVehicle: false, indoor: false, carAtHome: true, routeId: citizen.commuteRouteId, routeS: 0, routeDirection: 1,
        doorId: citizen.homeDoorId, progress: p, activityLabel: 'Heading to car',
      };
    }
    if (m < driveWorkStart) {
      const p = (m - backOutStart) / driveDur;
      const pos = interpolateSegment(citizen.homeDrive.x, citizen.homeDrive.z, citizen.homeRoadX, citizen.homeRoadZ, p, citizen.homeRoadYaw);
      return {
        citizenId, phase: 'backing-out', x: pos.x, z: pos.z, yaw: pos.yaw, speed: CITIZEN_SCHEDULE.drivewaySpeedMs,
        inVehicle: true, indoor: false, carAtHome: false, routeId: citizen.commuteRouteId, routeS: 0, routeDirection: 1,
        doorId: citizen.homeDoorId, progress: p, activityLabel: 'Leaving driveway',
      };
    }
    if (m < workArrive) {
      const route = registry.routes[citizen.commuteRouteId];
      const p = clamp((m - driveWorkStart) / Math.max(0.5, citizen.commuteDurationMin), 0, 1);
      const s = route ? p * route.totalMetres : 0;
      const pose = route ? sampleRoutePose(route, s, 1) : { x: citizen.homeRoadX, z: citizen.homeRoadZ, yaw: citizen.homeRoadYaw };
      return {
        citizenId, phase: 'driving-to-work', x: pose.x, z: pose.z, yaw: pose.yaw, speed: driveSpeed,
        inVehicle: true, indoor: false, carAtHome: false, routeId: citizen.commuteRouteId, routeS: s, routeDirection: 1,
        doorId: citizen.workDoorId, progress: p, activityLabel: 'Driving to work',
      };
    }
    if (m < leaveWorkStart) {
      if (sch.hasLunchBreak) {
        const lunchStart = sch.lunchStartMin + delay * 0.25;
        const lunchArrive = lunchStart + sch.lunchWalkMin;
        const lunchLeave = lunchArrive + sch.lunchStayMin;
        const lunchDone = lunchLeave + sch.lunchWalkMin;
        if (lunchStart > workArrive + 15 && lunchDone < leaveWorkStart - 10) {
          if (m >= lunchStart && m < lunchArrive) {
            const p = clamp((m - lunchStart) / Math.max(0.5, sch.lunchWalkMin), 0, 1);
            const pos = interpolateSegment(citizen.workExitX, citizen.workExitZ, citizen.lunchX, citizen.lunchZ, p, 0);
            return {
              citizenId, phase: 'walking-to-lunch', x: pos.x, z: pos.z, yaw: pos.yaw, speed: walkSpeed,
              inVehicle: false, indoor: false, carAtHome: false, routeId: null, routeS: 0, routeDirection: 1,
              doorId: citizen.workDoorId, progress: p, activityLabel: 'Heading out for lunch',
            };
          }
          if (m >= lunchArrive && m < lunchLeave) {
            const yaw = M.atan2(citizen.workExitX - citizen.lunchX, citizen.workExitZ - citizen.lunchZ);
            return {
              citizenId, phase: 'at-lunch', x: citizen.lunchX, z: citizen.lunchZ, yaw, speed: 0,
              inVehicle: false, indoor: false, carAtHome: false, routeId: null, routeS: 0, routeDirection: 1,
              doorId: null, progress: 0, activityLabel: 'On lunch break',
            };
          }
          if (m >= lunchLeave && m < lunchDone) {
            const p = clamp((m - lunchLeave) / Math.max(0.5, sch.lunchWalkMin), 0, 1);
            const pos = interpolateSegment(citizen.lunchX, citizen.lunchZ, citizen.workExitX, citizen.workExitZ, p, 0);
            return {
              citizenId, phase: 'walking-from-lunch', x: pos.x, z: pos.z, yaw: pos.yaw, speed: walkSpeed,
              inVehicle: false, indoor: false, carAtHome: false, routeId: null, routeS: 0, routeDirection: -1,
              doorId: citizen.workDoorId, progress: p, activityLabel: 'Heading back to work',
            };
          }
        }
      }
      return {
        citizenId, phase: 'at-work', x: citizen.workX, z: citizen.workZ, yaw: 0, speed: 0,
        inVehicle: false, indoor: true, carAtHome: false, routeId: null, routeS: 0, routeDirection: 1,
        doorId: citizen.workDoorId, progress: 0, activityLabel: 'At work',
      };
    }
    if (m < homeRoadArrive) {
      const route = registry.routes[citizen.commuteRouteId];
      const p = clamp((m - leaveWorkStart) / Math.max(0.5, citizen.commuteDurationMin), 0, 1);
      const s = route ? (1 - p) * route.totalMetres : 0;
      const pose = route ? sampleRoutePose(route, s, -1) : { x: citizen.homeRoadX, z: citizen.homeRoadZ, yaw: citizen.homeRoadYaw };
      return {
        citizenId, phase: 'driving-home', x: pose.x, z: pose.z, yaw: pose.yaw, speed: driveSpeed,
        inVehicle: true, indoor: false, carAtHome: false, routeId: citizen.commuteRouteId, routeS: s, routeDirection: -1,
        doorId: citizen.homeDoorId, progress: p, activityLabel: 'Driving home from work',
      };
    }
    if (m < parkDone) {
      const p = (m - homeRoadArrive) / driveDur;
      const pos = interpolateSegment(citizen.homeRoadX, citizen.homeRoadZ, citizen.homeDrive.x, citizen.homeDrive.z, p, citizen.homeDrive.yaw);
      return {
        citizenId, phase: 'pulling-in', x: pos.x, z: pos.z, yaw: pos.yaw, speed: CITIZEN_SCHEDULE.drivewaySpeedMs,
        inVehicle: true, indoor: false, carAtHome: false, routeId: citizen.commuteRouteId, routeS: 0, routeDirection: -1,
        doorId: citizen.homeDoorId, progress: p, activityLabel: 'Pulling into driveway',
      };
    }
    if (m < walkInDone) {
      const p = (m - parkDone) / walkDur;
      const pos = interpolateSegment(citizen.homeDrive.x, citizen.homeDrive.z, citizen.homeDoorX, citizen.homeDoorZ, p, citizen.homeDrive.yaw);
      return {
        citizenId, phase: 'walking-home', x: pos.x, z: pos.z, yaw: pos.yaw, speed: walkSpeed,
        inVehicle: false, indoor: false, carAtHome: true, routeId: null, routeS: 0, routeDirection: -1,
        doorId: citizen.homeDoorId, progress: p, activityLabel: 'Walking inside home',
      };
    }
    if (sch.hasEveningTrip && delay < 25 && sch.eveningDepartMin > walkInDone + 15 && sch.eveningReturnMin + citizen.weekendDurationMin + 10 < bedtime) {
      const evening = evaluateLeisureTrip(
        registry, citizen, m, sch.eveningDepartMin, sch.eveningReturnMin, driveSpeed, walkDur, driveDur,
        'Evening errand', 'Evening outing',
      );
      if (evening) return evening;
    }
    return m >= bedtime ? homeState('sleeping', 'Sleeping at home') : homeState('at-home', 'Home for the evening');
  }

  const weekendWake = sch.wakeMin + 75 + oversleep;
  if (m < weekendWake) return homeState('sleeping', 'Sleeping in');
  if (!sch.hasWeekendTrip || citizen.weekendRouteId === null || !carUsable) {
    if (m >= Math.min(WORLD_CLOCK.minutesPerDay - 10, sch.sleepMin + 45)) return homeState('sleeping', 'Sleeping at home');
    if (!carUsable && memory && memory.wreckX !== null && memory.wreckZ !== null) {
      return {
        citizenId, phase: 'at-leisure', x: memory.wreckX, z: memory.wreckZ, yaw: memory.wreckYaw, speed: 0,
        inVehicle: false, indoor: false, carAtHome: false, routeId: null, routeS: 0, routeDirection: 1,
        doorId: null, progress: 0, activityLabel: 'Stranded (car wrecked)',
      };
    }
    return homeState('at-home', !carUsable ? 'Home (car in repair)' : 'Relaxing at home (weekend)');
  }

  const weekendTrip = evaluateLeisureTrip(
    registry, citizen, m, sch.weekendDepartMin + delay, sch.weekendReturnMin + delay, driveSpeed, walkDur, driveDur,
    'Weekend errand', 'Enjoying weekend',
  );
  if (weekendTrip) return weekendTrip;
  if (m < sch.weekendDepartMin + delay) return homeState('at-home', 'Weekend morning at home');
  return m >= Math.min(WORLD_CLOCK.minutesPerDay - 10, sch.sleepMin + 45)
    ? homeState('sleeping', 'Sleeping at home')
    : homeState('at-home', 'Home for the evening');
}
