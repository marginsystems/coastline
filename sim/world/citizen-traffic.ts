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
  bypassShiftMetres: 2.0,
  bypassRampRate: 2.8,
  wreckRoadClearSeconds: 20,
} as const;

export interface TrafficObstacle {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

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

  for (const other of active.values()) {
    if (other.id === agent.id || !other.inVehicle) continue;
    const dx = other.x - agent.x;
    const dz = other.z - agent.z;
    const ahead = dx * fx + dz * fz;
    if (ahead < 1.0 || ahead > followGap + 12) continue;
    const signedSide = dx * rx + dz * rz;
    const side = Math.abs(signedSide);
    const aligned = fx * M.sin(other.yaw) + fz * M.cos(other.yaw);
    if (aligned < CITIZEN_TRAFFIC.oncomingDotThreshold) {
      if (side >= CITIZEN_TRAFFIC.oncomingSideLimit) continue;
    } else if (side >= CITIZEN_TRAFFIC.sameLaneSideLimit) {
      continue;
    }

    const otherStopped = other.wrecked || other.speed < 0.35;
    if (!byPlayerOrDynamic && other.wrecked && agent.blockedSeconds >= CITIZEN_TRAFFIC.wreckBypassAfterSeconds) {
      wantBypass = signedSide >= 0 ? -CITIZEN_TRAFFIC.bypassShiftMetres : CITIZEN_TRAFFIC.bypassShiftMetres;
      speedLimit = Math.min(speedLimit, desiredSpeed * 0.62);
      continue;
    }
    if (
      !byPlayerOrDynamic &&
      otherStopped &&
      aligned < 0.55 &&
      agent.blockedSeconds >= CITIZEN_TRAFFIC.deadlockYieldAfterSeconds &&
      agent.id < other.id
    ) {
      speedLimit = Math.min(speedLimit, desiredSpeed * 0.58);
      continue;
    }
    if (!byPlayerOrDynamic && otherStopped && agent.blockedSeconds >= CITIZEN_TRAFFIC.stalledBypassAfterSeconds) {
      wantBypass = signedSide >= 0 ? -CITIZEN_TRAFFIC.bypassShiftMetres : CITIZEN_TRAFFIC.bypassShiftMetres;
      speedLimit = Math.min(speedLimit, desiredSpeed * 0.55);
      continue;
    }

    const gap = Math.max(0, ahead - 5.2);
    const brakeV = gap <= 0.15 ? 0 : Math.sqrt(2 * stopDecel * gap);
    const pace = aligned > 0.45 && other.speed > 0.4
      ? Math.min(desiredSpeed, Math.max(0, other.speed + (gap - Math.max(2, followGap - 4)) * 0.65))
      : brakeV;
    if (pace < speedLimit) speedLimit = pace;
    if (gap < 2.6 && pace < desiredSpeed * 0.45) blocked = true;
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
