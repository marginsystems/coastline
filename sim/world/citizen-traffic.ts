import { M } from '../dmath.ts';
import { clamp } from '../math.ts';
import { signalAt, type Crossing } from './town.ts';

export const CITIZEN_TRAFFIC = {
  vehicleHalfWidth: 1.05,
  sameLaneSideLimit: 2.15,
  oncomingSideLimit: 1.75,
  oncomingDotThreshold: -0.55,
  crossingLateralLimit: 6.0,
  crossingMinAhead: 5.0,
  crossingMaxAhead: 14.0,
  wreckBypassAfterSeconds: 2.5,
  deadlockYieldAfterSeconds: 5.0,
  stalledBypassAfterSeconds: 8.0,
  bypassShiftMetres: 2.85,
  bypassRampRate: 3.6,
  wreckRoadClearSeconds: 20,
  wreckSightMetres: 255,
  maxStandingWrecks: 18,
  gridCellMetres: 24,
} as const;

export type VehicleSpatialGrid = ReadonlyMap<number, readonly TrafficAgentView[]>;

function trafficCellKey(cx: number, cz: number): number {
  return ((cx + 2048) << 12) | ((cz + 2048) & 0xfff);
}

export function buildVehicleSpatialGrid(active: ReadonlyMap<number, TrafficAgentView>): Map<number, TrafficAgentView[]> {
  const grid = new Map<number, TrafficAgentView[]>();
  for (const agent of active.values()) {
    if (!agent.inVehicle) continue;
    const cx = Math.floor(agent.x / CITIZEN_TRAFFIC.gridCellMetres);
    const cz = Math.floor(agent.z / CITIZEN_TRAFFIC.gridCellMetres);
    const key = trafficCellKey(cx, cz);
    let bucket = grid.get(key);
    if (!bucket) {
      bucket = [];
      grid.set(key, bucket);
    }
    bucket.push(agent);
  }
  return grid;
}

export type TrafficObstacle = import('./road-users.ts').RoadUser;

export interface TrafficAgentView {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly speed: number;
  readonly inVehicle: boolean;
  readonly wrecked: boolean;
  readonly blockedSeconds: number;
}

export interface StandingWreck {
  readonly id: number;
  readonly metres: number;
}

export function wrecksToClear(wrecks: readonly StandingWreck[], standing: number): number[] {
  const farthest = [...wrecks].sort((a, b) => b.metres - a.metres || a.id - b.id);
  return farthest.flatMap(({ id, metres }, i) =>
    metres > CITIZEN_TRAFFIC.wreckSightMetres || i < standing - CITIZEN_TRAFFIC.maxStandingWrecks ? [id] : []);
}

export interface TrafficBlockResult {
  readonly blocked: boolean;
  readonly byPlayerOrDynamic: boolean;
  readonly speedLimit: number;
  readonly wantBypass: number;
}

export function evaluateTrafficAhead(
  agent: TrafficAgentView,
  desiredSpeed: number,
  followGap: number,
  vehicleBrake: number,
  obstacles: readonly TrafficObstacle[],
  active: ReadonlyMap<number, TrafficAgentView>,
  grid?: VehicleSpatialGrid,
): TrafficBlockResult {
  const fx = M.sin(agent.yaw);
  const fz = M.cos(agent.yaw);
  const rx = -fz;
  const rz = fx;
  const stopDecel = vehicleBrake * 0.65;
  let speedLimit = desiredSpeed;
  let blocked = false;
  let byPlayerOrDynamic = false;
  let wantBypass = 0;

  for (const ob of obstacles) {
    const dx = ob.x - agent.x;
    const dz = ob.z - agent.z;
    const ahead = dx * fx + dz * fz;
    if (ahead < 1.0 || ahead > followGap + ob.radius + 7) continue;
    const side = Math.abs(dx * rx + dz * rz);
    if (side >= CITIZEN_TRAFFIC.vehicleHalfWidth + ob.radius) continue;
    const gap = Math.max(0, ahead - ob.radius - 3.6);
    const stopV = gap <= 0.15 ? 0 : Math.sqrt(2 * stopDecel * gap);
    if (stopV < speedLimit) speedLimit = stopV;
    if (ahead <= followGap + ob.radius + 3.5) {
      blocked = true;
      byPlayerOrDynamic = true;
    }
  }

  const inspectVehicle = (other: TrafficAgentView): void => {
    if (other.id === agent.id || !other.inVehicle) return;
    const dx = other.x - agent.x;
    const dz = other.z - agent.z;
    const ahead = dx * fx + dz * fz;
    if (ahead < 1.0 || ahead > followGap + 12) return;
    const signedSide = dx * rx + dz * rz;
    const side = Math.abs(signedSide);
    const aligned = fx * M.sin(other.yaw) + fz * M.cos(other.yaw);
    if (aligned < CITIZEN_TRAFFIC.oncomingDotThreshold) {
      if (side >= CITIZEN_TRAFFIC.oncomingSideLimit) return;
    } else if (side >= CITIZEN_TRAFFIC.sameLaneSideLimit) {
      return;
    }

    const otherStopped = other.wrecked || other.speed < 0.35;
    if (!byPlayerOrDynamic && other.wrecked && agent.blockedSeconds >= CITIZEN_TRAFFIC.wreckBypassAfterSeconds) {
      wantBypass = signedSide >= 0 ? -CITIZEN_TRAFFIC.bypassShiftMetres : CITIZEN_TRAFFIC.bypassShiftMetres;
      speedLimit = Math.min(speedLimit, desiredSpeed * 0.62);
      return;
    }
    if (
      !byPlayerOrDynamic &&
      otherStopped &&
      aligned < 0.55 &&
      agent.blockedSeconds >= CITIZEN_TRAFFIC.deadlockYieldAfterSeconds &&
      agent.id < other.id
    ) {
      speedLimit = Math.min(speedLimit, desiredSpeed * 0.58);
      return;
    }
    if (!byPlayerOrDynamic && otherStopped && agent.blockedSeconds >= CITIZEN_TRAFFIC.stalledBypassAfterSeconds) {
      wantBypass = signedSide >= 0 ? -CITIZEN_TRAFFIC.bypassShiftMetres : CITIZEN_TRAFFIC.bypassShiftMetres;
      speedLimit = Math.min(speedLimit, desiredSpeed * 0.55);
      return;
    }

    const gap = Math.max(0, ahead - 5.2);
    const brakeV = gap <= 0.15 ? 0 : Math.sqrt(2 * stopDecel * gap);
    const pace = aligned > 0.45 && other.speed > 0.4
      ? Math.min(desiredSpeed, Math.max(0, other.speed + (gap - Math.max(2, followGap - 4)) * 0.65))
      : brakeV;
    if (pace < speedLimit) speedLimit = pace;
    if (gap < 2.6 && pace < desiredSpeed * 0.45) blocked = true;
  };

  if (grid) {
    const cx = Math.floor(agent.x / CITIZEN_TRAFFIC.gridCellMetres);
    const cz = Math.floor(agent.z / CITIZEN_TRAFFIC.gridCellMetres);
    const span = Math.max(1, Math.ceil((followGap + 12) / CITIZEN_TRAFFIC.gridCellMetres));
    for (let dx = -span; dx <= span; dx++) {
      for (let dz = -span; dz <= span; dz++) {
        const bucket = grid.get(trafficCellKey(cx + dx, cz + dz));
        if (!bucket) continue;
        for (const other of bucket) inspectVehicle(other);
      }
    }
  } else {
    for (const other of active.values()) inspectVehicle(other);
  }

  return { blocked, byPlayerOrDynamic, speedLimit, wantBypass };
}

export function isSignalRedAhead(
  agent: Pick<TrafficAgentView, 'x' | 'z' | 'yaw'>,
  crossings: readonly Crossing[],
  elapsedSeconds: number,
): boolean {
  const fx = M.sin(agent.yaw);
  const fz = M.cos(agent.yaw);
  const rx = -fz;
  const rz = fx;
  const maxDistSq = CITIZEN_TRAFFIC.crossingMaxAhead * CITIZEN_TRAFFIC.crossingMaxAhead + CITIZEN_TRAFFIC.crossingLateralLimit * CITIZEN_TRAFFIC.crossingLateralLimit;
  for (const crossing of crossings) {
    const dx = crossing.x - agent.x;
    const dz = crossing.z - agent.z;
    if (dx * dx + dz * dz > maxDistSq) continue;
    const ahead = dx * fx + dz * fz;
    if (ahead < CITIZEN_TRAFFIC.crossingMinAhead || ahead > CITIZEN_TRAFFIC.crossingMaxAhead) continue;
    const side = Math.abs(dx * rx + dz * rz);
    if (side > CITIZEN_TRAFFIC.crossingLateralLimit) continue;
    const sig = signalAt(elapsedSeconds, crossing.offset);
    if (sig.phase !== 'green') return true;
  }
  return false;
}

export function stepBypassOffset(current: number, target: number, dt: number): number {
  const delta = target - current;
  const step = CITIZEN_TRAFFIC.bypassRampRate * dt;
  if (Math.abs(delta) <= step) return target;
  return clamp(current + Math.sign(delta) * step, -CITIZEN_TRAFFIC.bypassShiftMetres, CITIZEN_TRAFFIC.bypassShiftMetres);
}
