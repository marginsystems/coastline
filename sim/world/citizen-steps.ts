import { M } from '../dmath.ts';
import { projectRouteProgress } from './citizen-drive.ts';
import { advanceCitizenMood, type CitizenMemory } from './citizen-mood.ts';
import { STROLL_ACTIVE_SPAN, type StrollWaypoint } from './citizen-parking.ts';
import { curbSidewalkPoint, drivewayDoorSidePoint } from './citizen-walk-nav.ts';
import {
  CITIZENS,
  evaluateCitizen,
  type CitizenCarLocation,
  type CitizenPhaseKind,
  type CitizenProfile,
  type CitizenRegistry,
  type CitizenTripKind,
} from './citizens.ts';

export interface ParkedDestinationCar {
  readonly citizenId: number;
  readonly stallId: number;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly paint: number;
}

export interface PhaseCarHint {
  readonly phase: CitizenPhaseKind;
  readonly inVehicle: boolean;
  readonly wrecked: boolean;
}

export function carLocationForPhase(phase: CitizenPhaseKind, inVehicle: boolean, wrecked: boolean): CitizenCarLocation {
  if (wrecked) return 'none';
  if (inVehicle) return 'driving';
  switch (phase) {
    case 'sleeping':
    case 'at-home':
    case 'walking-to-car':
    case 'walking-home':
      return 'home';
    case 'walking-to-work':
    case 'at-work':
    case 'walking-to-lunch':
    case 'at-lunch':
    case 'walking-from-lunch':
    case 'walking-from-work':
      return 'work-park';
    case 'walking-to-leisure':
    case 'at-leisure':
    case 'walking-from-leisure':
      return 'leisure-park';
    default:
      return 'driving';
  }
}

export function isParkingManeuverPhase(phase: CitizenPhaseKind): boolean {
  return (
    phase === 'pulling-in' ||
    phase === 'backing-out' ||
    phase === 'parking-at-work' ||
    phase === 'leaving-work-parking' ||
    phase === 'parking-at-leisure' ||
    phase === 'leaving-leisure-parking'
  );
}

export function isWalkingTransitionPhase(phase: CitizenPhaseKind): boolean {
  return (
    phase === 'walking-to-car' ||
    phase === 'walking-home' ||
    phase === 'walking-to-lunch' ||
    phase === 'walking-from-lunch' ||
    phase === 'walking-to-work' ||
    phase === 'walking-from-work' ||
    phase === 'walking-to-leisure' ||
    phase === 'walking-from-leisure'
  );
}

export interface ManeuverEndpoints {
  readonly startX: number;
  readonly startZ: number;
  readonly endX: number;
  readonly endZ: number;
  readonly finalYaw: number;
  readonly pullingIntoStall: boolean;
}

export function maneuverEndpointsFor(profile: CitizenProfile, phase: CitizenPhaseKind): ManeuverEndpoints {
  switch (phase) {
    case 'pulling-in':
      return {
        startX: profile.homeRoadX, startZ: profile.homeRoadZ,
        endX: profile.homeDrive.x, endZ: profile.homeDrive.z,
        finalYaw: profile.homeDrive.yaw, pullingIntoStall: true,
      };
    case 'backing-out':
      return {
        startX: profile.homeDrive.x, startZ: profile.homeDrive.z,
        endX: profile.homeRoadX, endZ: profile.homeRoadZ,
        finalYaw: profile.homeRoadYaw, pullingIntoStall: false,
      };
    case 'parking-at-work':
      return {
        startX: profile.workPark.roadX, startZ: profile.workPark.roadZ,
        endX: profile.workPark.x, endZ: profile.workPark.z,
        finalYaw: profile.workPark.yaw, pullingIntoStall: true,
      };
    case 'leaving-work-parking':
      return {
        startX: profile.workPark.x, startZ: profile.workPark.z,
        endX: profile.workPark.roadX, endZ: profile.workPark.roadZ,
        finalYaw: profile.workPark.roadYaw, pullingIntoStall: false,
      };
    case 'parking-at-leisure':
      return {
        startX: profile.leisurePark.roadX, startZ: profile.leisurePark.roadZ,
        endX: profile.leisurePark.x, endZ: profile.leisurePark.z,
        finalYaw: profile.leisurePark.yaw, pullingIntoStall: true,
      };
    default:
      return {
        startX: profile.leisurePark.x, startZ: profile.leisurePark.z,
        endX: profile.leisurePark.roadX, endZ: profile.leisurePark.roadZ,
        finalYaw: profile.leisurePark.roadYaw, pullingIntoStall: false,
      };
  }
}

export interface WalkEndpoints {
  readonly startX: number;
  readonly startZ: number;
  readonly endX: number;
  readonly endZ: number;
  readonly doorId: number | null;
  readonly doorX: number;
  readonly doorZ: number;
  readonly outboundFromDoor: boolean;
  readonly avoidBlocks: boolean;
}

export function walkEndpointsFor(profile: CitizenProfile, phase: CitizenPhaseKind, setOff?: StrollWaypoint): WalkEndpoints {
  const homeSide = drivewayDoorSidePoint(profile.homeDrive, profile.homeDoorX, profile.homeDoorZ);
  const workSide = curbSidewalkPoint(profile.workPark);
  const leisureSide = curbSidewalkPoint(profile.leisurePark);
  const loopStart = profile.leisureLoop.waypoints[0] ?? leisureSide;
  switch (phase) {
    case 'walking-to-car':
      return {
        startX: profile.homeDoorX, startZ: profile.homeDoorZ,
        endX: homeSide.x, endZ: homeSide.z,
        doorId: profile.homeDoorId, doorX: profile.homeDoorX, doorZ: profile.homeDoorZ,
        outboundFromDoor: true, avoidBlocks: false,
      };
    case 'walking-home':
      return {
        startX: homeSide.x, startZ: homeSide.z,
        endX: profile.homeDoorX, endZ: profile.homeDoorZ,
        doorId: profile.homeDoorId, doorX: profile.homeDoorX, doorZ: profile.homeDoorZ,
        outboundFromDoor: false, avoidBlocks: false,
      };
    case 'walking-to-lunch':
      return {
        startX: profile.workExitX, startZ: profile.workExitZ,
        endX: profile.lunchX, endZ: profile.lunchZ,
        doorId: profile.workDoorId, doorX: profile.workExitX, doorZ: profile.workExitZ,
        outboundFromDoor: true, avoidBlocks: true,
      };
    case 'walking-from-lunch':
      return {
        startX: profile.lunchX, startZ: profile.lunchZ,
        endX: profile.workExitX, endZ: profile.workExitZ,
        doorId: profile.workDoorId, doorX: profile.workExitX, doorZ: profile.workExitZ,
        outboundFromDoor: false, avoidBlocks: true,
      };
    case 'walking-to-work':
      return {
        startX: workSide.x, startZ: workSide.z,
        endX: profile.workExitX, endZ: profile.workExitZ,
        doorId: profile.workDoorId, doorX: profile.workExitX, doorZ: profile.workExitZ,
        outboundFromDoor: false, avoidBlocks: true,
      };
    case 'walking-from-work':
      return {
        startX: profile.workExitX, startZ: profile.workExitZ,
        endX: workSide.x, endZ: workSide.z,
        doorId: profile.workDoorId, doorX: profile.workExitX, doorZ: profile.workExitZ,
        outboundFromDoor: true, avoidBlocks: true,
      };
    case 'walking-to-leisure':
      return {
        startX: leisureSide.x, startZ: leisureSide.z,
        endX: loopStart.x, endZ: loopStart.z,
        doorId: null, doorX: loopStart.x, doorZ: loopStart.z,
        outboundFromDoor: false, avoidBlocks: true,
      };
    default:
      return {
        startX: setOff?.x ?? loopStart.x, startZ: setOff?.z ?? loopStart.z,
        endX: leisureSide.x, endZ: leisureSide.z,
        doorId: null, doorX: loopStart.x, doorZ: loopStart.z,
        outboundFromDoor: false, avoidBlocks: true,
      };
  }
}

export function collectParkedDestinationCars(
  registry: CitizenRegistry,
  observerX: number,
  observerZ: number,
  radius: number,
  totalMinutes: number,
  activeVehicleIds: ReadonlySet<number>,
  liveHints: ReadonlyMap<number, PhaseCarHint>,
  memories: ReadonlyMap<number, CitizenMemory> | undefined,
  out: ParkedDestinationCar[],
  locations?: Map<number, CitizenCarLocation>,
  deceased?: ReadonlyMap<number, CitizenCarLocation>,
): void {
  out.length = 0;
  const r2 = radius * radius;
  const baseCx = Math.floor(observerX / CITIZENS.cellMetres);
  const baseCz = Math.floor(observerZ / CITIZENS.cellMetres);
  const span = Math.max(1, Math.ceil(radius / CITIZENS.cellMetres));
  const seenCitizens = new Set<number>();
  const usedStalls = new Set<number>();

  for (let dx = -span; dx <= span; dx++) {
    for (let dz = -span; dz <= span; dz++) {
      const key = (((baseCx + dx) + 2048) << 12) | (((baseCz + dz) + 2048) & 0xfff);
      const ids = registry.parkCells.get(key);
      if (!ids) continue;
      for (const id of ids) {
        if (seenCitizens.has(id) || activeVehicleIds.has(id)) continue;
        seenCitizens.add(id);
        const profile = registry.citizens[id];
        if (!profile) continue;

        let loc: CitizenCarLocation;
        const hint = liveHints.get(id);
        const cached = deceased?.get(id) ?? locations?.get(id);
        if (cached) loc = cached;
        else if (hint) {
          loc = carLocationForPhase(hint.phase, hint.inVehicle, hint.wrecked);
        } else {
          const mem = memories?.get(id);
          if (mem) {
            const copy: CitizenMemory = { ...mem };
            advanceCitizenMood(copy, profile.schedule, totalMinutes);
            loc = evaluateCitizen(registry, id, totalMinutes, copy).carLocation;
          } else {
            loc = evaluateCitizen(registry, id, totalMinutes).carLocation;
          }
        }

        locations?.set(id, loc);
        if (loc !== 'work-park' && loc !== 'leisure-park') continue;
        const stall = loc === 'work-park' ? profile.workPark : profile.leisurePark;
        if (stall.id < 0 || usedStalls.has(stall.id)) continue;
        const ddx = stall.x - observerX;
        const ddz = stall.z - observerZ;
        if (ddx * ddx + ddz * ddz > r2) continue;

        usedStalls.add(stall.id);
        out.push({
          citizenId: id,
          stallId: stall.id,
          x: stall.x,
          z: stall.z,
          yaw: stall.yaw,
          paint: profile.paint,
        });
      }
    }
  }
}

export function resolveStrollProgressStep(current: number, dt: number, totalLength: number, walkSpeed: number): number {
  const step = (walkSpeed * dt * STROLL_ACTIVE_SPAN) / Math.max(12, totalLength);
  const next = current + step;
  return next >= 1 ? next - Math.floor(next) : next;
}

export function headingToPoint(ax: number, az: number, bx: number, bz: number, fallback: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  return M.hypot(dx, dz) > 0.05 ? M.atan2(dx, dz) : fallback;
}

export interface TransitionAgent {
  readonly id: number;
  readonly profile: CitizenProfile;
  phase: CitizenPhaseKind;
  tripKind: CitizenTripKind;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  inVehicle: boolean;
  indoor: boolean;
  routeId: number | null;
  routeS: number;
  routeDirection: 1 | -1;
  transitionProgress: number;
  doorOpened: boolean;
  workDoorCloseTimer: number;
  walking: boolean;
  activityLabel: string;
}

export function completeManeuverPhase(
  agent: TransitionAgent,
  registry: CitizenRegistry,
  walkSpeed: number,
  activeVehicleIds: Set<number>,
  labelOf: (phase: CitizenPhaseKind) => string,
): void {
  if (agent.phase === 'pulling-in' || agent.phase === 'parking-at-work' || agent.phase === 'parking-at-leisure') {
    const nextPhase: CitizenPhaseKind =
      agent.phase === 'pulling-in' ? 'walking-home'
        : agent.phase === 'parking-at-work' ? 'walking-to-work'
          : 'walking-to-leisure';
    const exitSpot = agent.phase === 'pulling-in'
      ? drivewayDoorSidePoint(agent.profile.homeDrive, agent.profile.homeDoorX, agent.profile.homeDoorZ)
      : curbSidewalkPoint(agent.phase === 'parking-at-work' ? agent.profile.workPark : agent.profile.leisurePark);
    agent.phase = nextPhase;
    agent.inVehicle = false;
    agent.indoor = false;
    agent.x = exitSpot.x;
    agent.z = exitSpot.z;
    agent.speed = walkSpeed;
    agent.transitionProgress = 0;
    agent.doorOpened = false;
    agent.walking = true;
    agent.activityLabel = labelOf(nextPhase);
    activeVehicleIds.delete(agent.id);
    return;
  }
  if (agent.phase === 'leaving-work-parking' || agent.phase === 'leaving-leisure-parking') {
    const isWork = agent.phase === 'leaving-work-parking';
    const routeId = isWork ? agent.profile.homeRouteId ?? agent.profile.commuteRouteId
      : agent.profile.leisureReturnId ?? agent.profile.weekendRouteId;
    const route = routeId !== null ? registry.routes[routeId] : undefined;
    agent.phase = isWork ? 'driving-home' : 'driving-from-leisure';
    agent.routeId = routeId;
    agent.routeDirection = -1;
    agent.routeS = route ? projectRouteProgress(route, route.totalMetres, -1, agent.x, agent.z, 0) : 0;
    agent.inVehicle = true;
    agent.indoor = false;
    agent.activityLabel = labelOf(agent.phase);
    return;
  }
  const isLeisure = agent.tripKind === 'leisure' && agent.profile.weekendRouteId !== null;
  const routeId = isLeisure ? agent.profile.weekendRouteId : agent.profile.commuteRouteId;
  const route = routeId !== null ? registry.routes[routeId] : undefined;
  agent.phase = isLeisure ? 'driving-leisure' : 'driving-to-work';
  agent.routeId = routeId;
  agent.routeDirection = 1;
  agent.routeS = route ? projectRouteProgress(route, 0, 1, agent.x, agent.z, 0) : 0;
  agent.inVehicle = true;
  agent.indoor = false;
  agent.activityLabel = labelOf(agent.phase);
}

export const crossesHomeWalls = (phase: CitizenPhaseKind): boolean => phase === 'walking-to-car' || phase === 'walking-home';

export function arrivalOf(phase: CitizenPhaseKind): CitizenPhaseKind | null {
  if (phase === 'walking-to-lunch') return 'at-lunch';
  if (phase === 'walking-to-leisure') return 'at-leisure';
  if (phase === 'walking-home') return 'at-home';
  return phase === 'walking-to-work' || phase === 'walking-from-lunch' ? 'at-work' : null;
}

export function completeWalkPhase(
  agent: TransitionAgent,
  activeVehicleIds: Set<number>,
  labelOf: (phase: CitizenPhaseKind) => string,
): 'none' | 'open-work-door' | 'close-door' {
  if (agent.phase === 'walking-to-car') {
    agent.phase = 'backing-out';
    agent.inVehicle = true;
    agent.walking = false;
    agent.transitionProgress = 0;
    agent.x = agent.profile.homeDrive.x;
    agent.z = agent.profile.homeDrive.z;
    agent.yaw = agent.profile.homeDrive.yaw;
    agent.activityLabel = labelOf('backing-out');
    activeVehicleIds.add(agent.id);
    return 'none';
  }
  if (agent.phase === 'walking-from-work' || agent.phase === 'walking-from-leisure') {
    const isWork = agent.phase === 'walking-from-work';
    const stall = isWork ? agent.profile.workPark : agent.profile.leisurePark;
    agent.phase = isWork ? 'leaving-work-parking' : 'leaving-leisure-parking';
    agent.inVehicle = true;
    agent.walking = false;
    agent.transitionProgress = 0;
    agent.x = stall.x;
    agent.z = stall.z;
    agent.yaw = stall.yaw;
    agent.activityLabel = labelOf(agent.phase);
    activeVehicleIds.add(agent.id);
    return 'none';
  }
  if (agent.phase === 'walking-to-work' || agent.phase === 'walking-from-lunch') {
    const arriving = agent.phase === 'walking-to-work';
    agent.phase = 'at-work';
    agent.inVehicle = false;
    agent.indoor = true;
    agent.walking = false;
    agent.speed = 0;
    agent.x = agent.profile.workInsideX;
    agent.z = agent.profile.workInsideZ;
    agent.yaw = agent.profile.workYaw;
    agent.activityLabel = labelOf('at-work');
    if (arriving) agent.workDoorCloseTimer = 2.0;
    return arriving ? 'open-work-door' : 'close-door';
  }
  if (agent.phase === 'walking-to-leisure') {
    agent.phase = 'at-leisure';
    agent.inVehicle = false;
    agent.indoor = false;
    agent.transitionProgress = 0;
    agent.walking = true;
    agent.activityLabel = labelOf('at-leisure');
    return 'none';
  }
  if (agent.phase === 'walking-to-lunch') {
    agent.phase = 'at-lunch';
    agent.inVehicle = false;
    agent.indoor = false;
    agent.walking = false;
    agent.speed = 0;
    agent.activityLabel = labelOf('at-lunch');
    return 'none';
  }
  agent.phase = 'at-home';
  agent.inVehicle = false;
  agent.indoor = true;
  agent.walking = false;
  agent.speed = 0;
  agent.x = agent.profile.homeInsideX;
  agent.z = agent.profile.homeInsideZ;
  agent.yaw = agent.profile.homeDrive.yaw;
  agent.activityLabel = labelOf('at-home');
  return 'close-door';
}
