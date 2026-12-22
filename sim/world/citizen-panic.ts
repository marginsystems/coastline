import { M } from '../dmath.ts';
import { clamp, dampAngle, lerp } from '../math.ts';
import {
  createCitizenMemory,
  moodBehaviorOf,
  recordCitizenInterruption,
  type CitizenMemory,
} from './citizen-mood.ts';
import { headingToPoint } from './citizen-steps.ts';
import { phaseActivityLabel } from './citizen-sync.ts';
import { CITIZENS } from './citizens.ts';
import type { CitizenSim, MaterializedCitizen } from './citizen-state.ts';
import {
  resolveWalkerVehicleAvoidance,
  type WalkerCircleObstacle,
  type WalkerVehicleObstacle,
} from './citizen-walk-nav.ts';
import { pushOutOfBlocks, shoreAt, type Push, type World } from './world.ts';

export const CITIZEN_PANIC = {
  radius: 28,
  durationSeconds: 7.5,
  fleeSpeedScale: 2.45,
  spreadRadians: 0.72,
  shoreBufferMetres: 4,
  blockRadius: 0.5,
  pinchedRadius: 0.1,
  blockHeight: 1.8,
  resumeSnapEpsilon: 0.5,
  stressHit: 24,
  aggressionHit: 12,
  delayMinutes: 4,
  activityLabel: 'Fleeing gunfire',
} as const;

export function panicAngleOffset(seed: number): number {
  const unit = (Math.imul(seed ^ 0x9e3779b9, 2654435761) >>> 0) / 4294967295;
  return (unit * 2 - 1) * CITIZEN_PANIC.spreadRadians;
}

export function computeFleeDirection(
  x: number,
  z: number,
  threatX: number,
  threatZ: number,
  seed: number,
): { readonly dx: number; readonly dz: number } {
  const ox = x - threatX;
  const oz = z - threatZ;
  const base = ox * ox + oz * oz > 0.0025
    ? M.atan2(ox, oz)
    : ((Math.imul(seed + 17, 2654435761) >>> 0) / 4294967295) * Math.PI * 2;
  const angle = base + panicAngleOffset(seed);
  return { dx: M.sin(angle), dz: M.cos(angle) };
}

function bumpPanicMemory(sim: CitizenSim, agent: MaterializedCitizen, totalMinutes: number): void {
  let mem: CitizenMemory | undefined = sim.memories.get(agent.id);
  if (!mem) {
    mem = createCitizenMemory(totalMinutes);
    sim.memories.set(agent.id, mem);
  }
  recordCitizenInterruption(
    mem,
    CITIZEN_PANIC.delayMinutes,
    CITIZEN_PANIC.stressHit,
    CITIZEN_PANIC.aggressionHit,
    totalMinutes,
    false,
  );
  const behavior = moodBehaviorOf(mem);
  agent.energy = mem.energy;
  agent.stress = mem.stress;
  agent.aggression = mem.aggression;
  agent.moodTag = behavior.moodTag;
  agent.delayMinutes = mem.delayMinutes;
}

export function panicCitizensNear(
  sim: CitizenSim,
  threatX: number,
  threatZ: number,
  radius: number = CITIZEN_PANIC.radius,
  totalMinutes: number = sim.lastTotalMinutes,
): number {
  const r2 = radius * radius;
  let panicked = 0;
  for (const agent of sim.active.values()) {
    if (agent.inVehicle || agent.indoor || agent.wrecked || agent.phase === 'sleeping') continue;
    const dx = agent.x - threatX;
    const dz = agent.z - threatZ;
    if (dx * dx + dz * dz > r2) continue;
    const wasPanicking = agent.panicSeconds > 0;
    const dir = computeFleeDirection(agent.x, agent.z, threatX, threatZ, agent.profile.seed);
    agent.panicSeconds = CITIZEN_PANIC.durationSeconds;
    agent.panicDirX = dir.dx;
    agent.panicDirZ = dir.dz;
    agent.panicDisplaced = true;
    agent.activityLabel = CITIZEN_PANIC.activityLabel;
    if (!wasPanicking) bumpPanicMemory(sim, agent, totalMinutes);
    panicked++;
  }
  return panicked;
}

export function clearCitizenPanic(agent: MaterializedCitizen): void {
  agent.panicSeconds = 0;
  agent.panicDirX = 0;
  agent.panicDirZ = 0;
  agent.panicDisplaced = false;
}

export function stepPanickingCitizen(
  world: World,
  agent: MaterializedCitizen,
  dt: number,
  vehicleBoxes: readonly WalkerVehicleObstacle[] = [],
  obstacles: readonly WalkerCircleObstacle[] = [],
): boolean {
  if (agent.inVehicle || agent.indoor) {
    if (agent.panicSeconds > 0 || agent.panicDisplaced) clearCitizenPanic(agent);
    return false;
  }
  if (agent.panicSeconds <= 0) return false;
  agent.panicSeconds = Math.max(0, agent.panicSeconds - dt);
  const fleeSpeed = CITIZENS.walkSpeedMs * CITIZEN_PANIC.fleeSpeedScale;
  let nx = agent.x + agent.panicDirX * fleeSpeed * dt;
  let nz = agent.z + agent.panicDirZ * fleeSpeed * dt;
  const shoreLimit = shoreAt(world.map, nx) - CITIZEN_PANIC.shoreBufferMetres;
  if (nz > shoreLimit && nz > agent.z) {
    nz = Math.max(agent.z, shoreLimit);
    if (agent.panicDirZ > 0) agent.panicDirZ = -Math.abs(agent.panicDirZ);
  }
  const push = pushOutOfBlocks(world, nx, nz, CITIZEN_PANIC.blockRadius, 0, CITIZEN_PANIC.blockHeight);
  if (push) {
    nx += push.x + push.nx * 0.02;
    nz += push.z + push.nz * 0.02;
    const dot = agent.panicDirX * push.nx + agent.panicDirZ * push.nz;
    if (dot < 0) {
      agent.panicDirX -= 2 * dot * push.nx;
      agent.panicDirZ -= 2 * dot * push.nz;
      const len = M.hypot(agent.panicDirX, agent.panicDirZ) || 1;
      agent.panicDirX /= len;
      agent.panicDirZ /= len;
    }
  }
  if (vehicleBoxes.length > 0 || obstacles.length > 0) {
    const avoided = resolveWalkerVehicleAvoidance(agent.x, agent.z, nx, nz, fleeSpeed, dt, vehicleBoxes, obstacles);
    nx = avoided.x;
    nz = avoided.z;
  }
  const actualDx = nx - agent.x;
  const actualDz = nz - agent.z;
  const moved = M.hypot(actualDx, actualDz);
  agent.x = nx;
  agent.z = nz;
  agent.speed = dt > 0 ? moved / dt : 0;
  agent.vx = dt > 0 ? actualDx / dt : 0;
  agent.vz = dt > 0 ? actualDz / dt : 0;
  agent.walking = moved > 1e-3;
  agent.stride += moved;
  agent.yaw = dampAngle(agent.yaw, M.atan2(agent.panicDirX, agent.panicDirZ), 12, dt);
  if (agent.panicSeconds <= 0) {
    agent.activityLabel = phaseActivityLabel(agent.phase);
  }
  return true;
}

function solidPush(world: World, x: number, z: number, radius: number): { readonly push: Push; readonly pinched: boolean } | null {
  const push = pushOutOfBlocks(world, x, z, radius, 0, CITIZEN_PANIC.blockHeight);
  if (!push) return null;
  const opposite = pushOutOfBlocks(world, x + push.x + push.nx * 0.02, z + push.z + push.nz * 0.02, radius, 0, CITIZEN_PANIC.blockHeight);
  return { push, pinched: opposite !== null && opposite.nx * push.nx + opposite.nz * push.nz < 0 };
}

function wallPush(world: World, agent: MaterializedCitizen, x: number, z: number): Push | null {
  const body = solidPush(world, x, z, CITIZEN_PANIC.blockRadius);
  if (!body?.pinched) return body?.push ?? null;
  const embedded = pushOutOfBlocks(world, agent.x, agent.z, 0, 0, CITIZEN_PANIC.blockHeight) !== null;
  if (embedded) return null;
  const slim = solidPush(world, x, z, CITIZEN_PANIC.pinchedRadius);
  return slim?.pinched ? { x: agent.x - x, z: agent.z - z, nx: 0, nz: 0, depth: 0 } : slim?.push ?? null;
}

export function stepWalkTowardEndpoint(
  world: World,
  agent: MaterializedCitizen,
  startX: number,
  startZ: number,
  endX: number,
  endZ: number,
  walkSpeed: number,
  dt: number,
  avoidBlocks: boolean,
  vehicleBoxes: readonly WalkerVehicleObstacle[] = [],
  obstacles: readonly WalkerCircleObstacle[] = [],
): void {
  const span = Math.max(2.2, M.hypot(endX - startX, endZ - startZ));
  const stepDist = walkSpeed * dt;
  const toEndX = endX - agent.x;
  const toEndZ = endZ - agent.z;
  const rem = M.hypot(toEndX, toEndZ);

  let candX: number;
  let candZ: number;
  let targetYaw: number;
  let reached = false;

  if (rem <= stepDist + 0.05) {
    candX = endX;
    candZ = endZ;
    targetYaw = headingToPoint(agent.x, agent.z, endX, endZ, agent.yaw);
    reached = true;
  } else if (agent.panicDisplaced || vehicleBoxes.length > 0 || obstacles.length > 0) {
    candX = agent.x + (toEndX / rem) * stepDist;
    candZ = agent.z + (toEndZ / rem) * stepDist;
    targetYaw = headingToPoint(agent.x, agent.z, endX, endZ, agent.yaw);
  } else {
    const nextProg = clamp(agent.transitionProgress + stepDist / span, 0, 1);
    candX = lerp(startX, endX, nextProg);
    candZ = lerp(startZ, endZ, nextProg);
    targetYaw = headingToPoint(startX, startZ, endX, endZ, agent.yaw);
    reached = nextProg >= 1;
  }

  let yielded = false;
  if (vehicleBoxes.length > 0 || obstacles.length > 0) {
    const avoided = resolveWalkerVehicleAvoidance(agent.x, agent.z, candX, candZ, walkSpeed, dt, vehicleBoxes, obstacles);
    candX = avoided.x;
    candZ = avoided.z;
    yielded = avoided.yielded;
  }

  let hitWall = false;
  if (avoidBlocks) {
    const push = wallPush(world, agent, candX, candZ);
    if (push) {
      hitWall = true;
      candX += push.x + push.nx * 0.02;
      candZ += push.z + push.nz * 0.02;
      const into = (candX - agent.x) * push.nx + (candZ - agent.z) * push.nz;
      if (into < 0) {
        const t1x = -push.nz;
        const t1z = push.nx;
        const tDot = toEndX * t1x + toEndZ * t1z;
        const slideDir = tDot >= 0 ? 1 : -1;
        candX = agent.x + t1x * slideDir * stepDist * 0.75 + push.x * 0.5;
        candZ = agent.z + t1z * slideDir * stepDist * 0.75 + push.z * 0.5;
        const rePush = wallPush(world, agent, candX, candZ);
        if (rePush) {
          candX += rePush.x + rePush.nx * 0.02;
          candZ += rePush.z + rePush.nz * 0.02;
        }
      }
    }
  }

  const movedDx = candX - agent.x;
  const movedDz = candZ - agent.z;
  const moved = M.hypot(movedDx, movedDz);
  agent.x = candX;
  agent.z = candZ;
  agent.vx = dt > 0 ? movedDx / dt : 0;
  agent.vz = dt > 0 ? movedDz / dt : 0;
  agent.speed = yielded ? 0 : dt > 0 ? moved / dt : 0;
  agent.walking = !yielded && moved > 1e-3;
  agent.stride += moved;

  const newRem = M.hypot(endX - candX, endZ - candZ);
  if ((reached && newRem <= 0.45) || (hitWall && newRem <= 2.4 && moved < stepDist * 0.25)) {
    agent.transitionProgress = 1;
    agent.panicDisplaced = false;
  } else if (!yielded) {
    const distProg = clamp(1 - newRem / span, 0, 0.99);
    const timeProg = clamp(agent.transitionProgress + (stepDist / span) * (moved > stepDist * 0.2 ? 0.5 : 0.35), 0, 1);
    agent.transitionProgress = Math.max(agent.transitionProgress, distProg, hitWall ? timeProg : 0);
    if (newRem <= 0.35 || agent.transitionProgress >= 1) {
      agent.transitionProgress = 1;
      agent.panicDisplaced = false;
    }
  }
  if (moved > 1e-3) {
    targetYaw = M.atan2(movedDx, movedDz);
  }
  agent.yaw = dampAngle(agent.yaw, targetYaw, 10, dt);
}

export function stepLeisureStroll(
  world: World,
  agent: MaterializedCitizen,
  sample: { readonly x: number; readonly z: number; readonly yaw: number; readonly walking: boolean },
  walkSpeed: number,
  dt: number,
  vehicleBoxes: readonly WalkerVehicleObstacle[] = [],
  obstacles: readonly WalkerCircleObstacle[] = [],
): void {
  const toX = sample.x - agent.x;
  const toZ = sample.z - agent.z;
  const rem = M.hypot(toX, toZ);
  const step = walkSpeed * dt;
  let nx = sample.x;
  let nz = sample.z;
  let desiredWalk = sample.walking;
  let targetYaw = sample.yaw;

  if (agent.panicDisplaced || rem > step * 2.5) {
    if (rem <= step) {
      agent.panicDisplaced = false;
    } else {
      nx = agent.x + (toX / rem) * step;
      nz = agent.z + (toZ / rem) * step;
      desiredWalk = true;
      targetYaw = headingToPoint(agent.x, agent.z, sample.x, sample.z, agent.yaw);
    }
  }

  let yielded = false;
  if (vehicleBoxes.length > 0 || obstacles.length > 0) {
    const avoided = resolveWalkerVehicleAvoidance(agent.x, agent.z, nx, nz, walkSpeed, dt, vehicleBoxes, obstacles);
    nx = avoided.x;
    nz = avoided.z;
    yielded = avoided.yielded;
  }

  const push = wallPush(world, agent, nx, nz);
  if (push) {
    nx += push.x + push.nx * 0.02;
    nz += push.z + push.nz * 0.02;
  }

  const dx = nx - agent.x;
  const dz = nz - agent.z;
  const moved = M.hypot(dx, dz);
  agent.x = nx;
  agent.z = nz;
  agent.vx = dt > 0 ? dx / dt : 0;
  agent.vz = dt > 0 ? dz / dt : 0;
  agent.walking = !yielded && desiredWalk && moved > 1e-3;
  agent.speed = agent.walking && dt > 0 ? moved / dt : 0;
  if (moved > 1e-3) {
    agent.stride += moved;
    if (agent.panicDisplaced || rem > step * 2.5) targetYaw = M.atan2(dx, dz);
  }
  agent.yaw = dampAngle(agent.yaw, targetYaw, 9, dt);
}
