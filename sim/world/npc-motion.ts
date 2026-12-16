import { clamp, damp, lerp, smoothstep, wrapAngle } from '../math.ts';

export const NPC_MOTION = {
  lookAhead: 1.15,
  waypointReach: 0.55,
  minWaypointReach: 0.12,
  reachSpacingShare: 0.45,
  stopArrive: 0.12,
  slowRadius: 1.65,
  maxTurnRate: 2.35,
  elderMaxTurnRate: 1.75,
  jogMaxTurnRate: 3.1,
  turnGain: 3.4,
  turnSmoothing: 8.5,
  minTurnSpeedShare: 0.28,
  pivotCutoffRad: 1.68,
  accel: 2.3,
  decel: 3.5,
  pivotStepPerRad: 0.31,
  pivotPaceFloor: 0.28,
  pivotTurnThreshold: 0.16,
  walkSpeedFloor: 0.08,
  filletMaxShare: 0.36,
  filletSteps: 4,
  uTurnSteps: 6,
  defaultTurnSeconds: 1.35,
  maxHeadLead: 0.44,
  headLeadGain: 0.22,
  maxTorsoLead: 0.15,
  torsoLeadGain: 0.075,
  maxBankRoll: 0.055,
  bankGain: 0.018,
} as const;

export interface RoutePoint {
  readonly x: number;
  readonly z: number;
  readonly y?: number;
  readonly pause?: number;
  readonly needsWalk?: boolean;
  readonly keep?: boolean;
}

export interface NaturalSteerBody {
  x: number;
  z: number;
  yaw: number;
  speed: number;
  turnRate: number;
  stride: number;
  walking: boolean;
  waiting: boolean;
}

export interface NaturalSteerOptions {
  readonly targetX: number;
  readonly targetZ: number;
  readonly cruiseSpeed: number;
  readonly stopping: boolean;
  readonly maxTurnRate?: number;
  readonly allowPivotOnly?: boolean;
  readonly reach?: number;
}

export interface TurnPoseSample {
  readonly yaw: number;
  readonly turnRate: number;
  readonly pivotStride: number;
  readonly pivoting: boolean;
}

export function smootherstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(edge1 - edge0, 1e-6), 0, 1);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

export function smootherstepSlope(edge0: number, edge1: number, x: number): number {
  const span = Math.max(edge1 - edge0, 1e-6);
  const t = clamp((x - edge0) / span, 0, 1);
  return (30 * t * t * (1 - t) * (1 - t)) / span;
}

export function smoothTurnPose(fromYaw: number, deltaYaw: number, elapsed: number, duration: number): TurnPoseSample {
  const span = Math.max(duration, 0.2);
  const s = smootherstep(0, span, elapsed);
  const rate = deltaYaw * smootherstepSlope(0, span, elapsed);
  const pivoting = Math.abs(rate) > NPC_MOTION.pivotTurnThreshold;
  return {
    yaw: wrapAngle(fromYaw + deltaYaw * s),
    turnRate: rate,
    pivotStride: Math.abs(deltaYaw * s) * NPC_MOTION.pivotStepPerRad,
    pivoting,
  };
}

export function filletRoute(points: readonly RoutePoint[], radius: number, closed: boolean): RoutePoint[] {
  const count = points.length;
  if (count < 3 || radius <= 0.05) return [...points];
  const out: RoutePoint[] = [];
  for (let i = 0; i < count; i++) {
    const curr = points[i];
    if (!curr) continue;
    const hasPrev = closed || i > 0;
    const hasNext = closed || i < count - 1;
    if (!hasPrev || !hasNext || curr.pause || curr.needsWalk || curr.keep) {
      out.push(curr);
      continue;
    }
    const prev = points[(i - 1 + count) % count];
    const next = points[(i + 1) % count];
    if (!prev || !next) {
      out.push(curr);
      continue;
    }
    const ax = prev.x - curr.x, az = prev.z - curr.z;
    const bx = next.x - curr.x, bz = next.z - curr.z;
    const lenA = Math.hypot(ax, az), lenB = Math.hypot(bx, bz);
    if (lenA < 0.2 || lenB < 0.2) {
      out.push(curr);
      continue;
    }
    const dot = (ax * bx + az * bz) / (lenA * lenB);
    if (dot < -0.985) {
      out.push(curr);
      continue;
    }
    const trim = Math.min(radius, lenA * NPC_MOTION.filletMaxShare, lenB * NPC_MOTION.filletMaxShare);
    const sx = curr.x + (ax / lenA) * trim, sz = curr.z + (az / lenA) * trim;
    const ex = curr.x + (bx / lenB) * trim, ez = curr.z + (bz / lenB) * trim;
    const steps = NPC_MOTION.filletSteps;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const omt = 1 - t;
      out.push({
        x: omt * omt * sx + 2 * omt * t * curr.x + t * t * ex,
        z: omt * omt * sz + 2 * omt * t * curr.z + t * t * ez,
        y: curr.y,
      });
    }
  }
  return out;
}

export function routeReach(route: readonly RoutePoint[], index: number): number {
  const goal = route[index];
  if (!goal) return NPC_MOTION.waypointReach;
  const count = route.length;
  let spacing = Infinity;
  for (const other of [route[(index - 1 + count) % count], route[(index + 1) % count]]) {
    if (!other) continue;
    const gap = Math.hypot(other.x - goal.x, other.z - goal.z);
    if (gap > 1e-3) spacing = Math.min(spacing, gap);
  }
  return clamp(spacing * NPC_MOTION.reachSpacingShare, NPC_MOTION.minWaypointReach, NPC_MOTION.waypointReach);
}

export function buildStrollLoop(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  laneHalfWidth: number,
  y = 0,
): RoutePoint[] {
  const dx = bx - ax, dz = bz - az;
  const span = Math.hypot(dx, dz);
  if (span < 0.5) return [{ x: ax, z: az, y }];
  const tx = dx / span, tz = dz / span;
  const nx = -tz, nz = tx;
  const r = Math.min(Math.max(laneHalfWidth, 0.42), span * 0.24);
  const startX = ax + tx * r, startZ = az + tz * r;
  const endX = bx - tx * r, endZ = bz - tz * r;
  const points: RoutePoint[] = [];
  const steps = NPC_MOTION.uTurnSteps;
  points.push({ x: startX + nx * r, z: startZ + nz * r, y });
  points.push({ x: endX + nx * r, z: endZ + nz * r, y });
  for (let i = 1; i < steps; i++) {
    const theta = (i / steps) * Math.PI;
    const ahead = Math.sin(theta) * r;
    const across = Math.cos(theta) * r;
    points.push({ x: endX + tx * ahead + nx * across, z: endZ + tz * ahead + nz * across, y });
  }
  points.push({ x: endX - nx * r, z: endZ - nz * r, y });
  points.push({ x: startX - nx * r, z: startZ - nz * r, y });
  for (let i = 1; i < steps; i++) {
    const theta = (i / steps) * Math.PI;
    const ahead = -Math.sin(theta) * r;
    const across = -Math.cos(theta) * r;
    points.push({ x: startX + tx * ahead + nx * across, z: startZ + tz * ahead + nz * across, y });
  }
  return points;
}

export function steerTowardsYaw(
  currentYaw: number,
  currentTurnRate: number,
  desiredYaw: number,
  maxTurnRate: number,
  dt: number,
): { readonly yaw: number; readonly turnRate: number; readonly error: number } {
  const err = wrapAngle(desiredYaw - currentYaw);
  const wantedRate = clamp(err * NPC_MOTION.turnGain, -maxTurnRate, maxTurnRate);
  const turnRate = damp(currentTurnRate, wantedRate, NPC_MOTION.turnSmoothing, dt);
  const stepYaw = turnRate * dt;
  const nextYaw = Math.abs(stepYaw) > Math.abs(err) && Math.sign(stepYaw) === Math.sign(err)
    ? desiredYaw
    : wrapAngle(currentYaw + stepYaw);
  return { yaw: nextYaw, turnRate, error: err };
}

export function stepNaturalSteer(body: NaturalSteerBody, options: NaturalSteerOptions, dt: number): { readonly distance: number; readonly arrived: boolean } {
  const dx = options.targetX - body.x;
  const dz = options.targetZ - body.z;
  const distance = Math.hypot(dx, dz);
  const maxTurn = options.maxTurnRate ?? NPC_MOTION.maxTurnRate;
  if (distance < NPC_MOTION.stopArrive && options.stopping) {
    body.speed = Math.max(0, body.speed - NPC_MOTION.decel * dt);
    body.turnRate = damp(body.turnRate, 0, NPC_MOTION.turnSmoothing, dt);
    body.walking = false;
    body.waiting = true;
    return { distance, arrived: true };
  }
  const desiredYaw = distance > 1e-4 ? Math.atan2(dx, dz) : body.yaw;
  const turned = steerTowardsYaw(body.yaw, body.turnRate, desiredYaw, maxTurn, dt);
  body.yaw = turned.yaw;
  body.turnRate = turned.turnRate;
  const absErr = Math.abs(turned.error);
  const align = Math.cos(clamp(absErr, 0, Math.PI));
  const turnShare = absErr > NPC_MOTION.pivotCutoffRad
    ? 0
    : lerp(NPC_MOTION.minTurnSpeedShare, 1, smoothstep(-0.15, 0.92, align));
  const approachShare = options.stopping
    ? smoothstep(NPC_MOTION.stopArrive * 0.5, NPC_MOTION.slowRadius, distance)
    : 1;
  const desiredSpeed = options.allowPivotOnly ? 0 : options.cruiseSpeed * turnShare * approachShare;
  const rate = desiredSpeed >= body.speed ? NPC_MOTION.accel : NPC_MOTION.decel;
  body.speed += clamp(desiredSpeed - body.speed, -rate * dt, rate * dt);
  const move = Math.min(distance, body.speed * dt);
  if (move > 0) {
    const dirX = Math.sin(body.yaw), dirZ = Math.cos(body.yaw);
    const blendToGoal = distance < 0.85 ? clamp(1 - distance / 0.85, 0, 0.55) : 0;
    const gx = dx / Math.max(distance, 1e-6), gz = dz / Math.max(distance, 1e-6);
    const mx = lerp(dirX, gx, blendToGoal), mz = lerp(dirZ, gz, blendToGoal);
    const mLen = Math.hypot(mx, mz) || 1;
    body.x += (mx / mLen) * move;
    body.z += (mz / mLen) * move;
    body.stride += move;
  }
  const pivoting = body.speed < NPC_MOTION.walkSpeedFloor && Math.abs(body.turnRate) > NPC_MOTION.pivotTurnThreshold;
  if (pivoting) body.stride += Math.abs(body.turnRate) * NPC_MOTION.pivotStepPerRad * dt;
  body.walking = body.speed >= NPC_MOTION.walkSpeedFloor || pivoting;
  body.waiting = !body.walking;
  const remaining = Math.hypot(options.targetX - body.x, options.targetZ - body.z);
  const arrived = options.stopping ? remaining <= NPC_MOTION.stopArrive : remaining <= (options.reach ?? NPC_MOTION.waypointReach);
  return { distance: remaining, arrived };
}

export function turnSecondaryMotion(turnRate: number, speed: number): {
  readonly headYaw: number;
  readonly torsoYaw: number;
  readonly bankRoll: number;
} {
  return {
    headYaw: clamp(turnRate * NPC_MOTION.headLeadGain, -NPC_MOTION.maxHeadLead, NPC_MOTION.maxHeadLead),
    torsoYaw: clamp(turnRate * NPC_MOTION.torsoLeadGain, -NPC_MOTION.maxTorsoLead, NPC_MOTION.maxTorsoLead),
    bankRoll: clamp(-turnRate * speed * NPC_MOTION.bankGain, -NPC_MOTION.maxBankRoll, NPC_MOTION.maxBankRoll),
  };
}
