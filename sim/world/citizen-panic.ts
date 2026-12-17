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
import type { CitizenSim, MaterializedCitizen } from './citizen-sim.ts';
import { pushOutOfBlocks, shoreAt, type World } from './world.ts';

export const CITIZEN_PANIC = {
  radius: 28,
  durationSeconds: 7.5,
  fleeSpeedScale: 2.45,
  spreadRadians: 0.72,
  shoreBufferMetres: 4,
  blockRadius: 0.5,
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

export function stepPanickingCitizen(world: World, agent: MaterializedCitizen, dt: number): boolean {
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
  agent.x = nx;
  agent.z = nz;
  agent.speed = fleeSpeed;
  agent.vx = agent.panicDirX * fleeSpeed;
  agent.vz = agent.panicDirZ * fleeSpeed;
  agent.walking = true;
  agent.stride += fleeSpeed * dt;
  agent.yaw = dampAngle(agent.yaw, M.atan2(agent.panicDirX, agent.panicDirZ), 12, dt);
  if (agent.panicSeconds <= 0) {
    agent.activityLabel = phaseActivityLabel(agent.phase);
  }
  return true;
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
): void {
  const span = Math.max(2.2, M.hypot(endX - startX, endZ - startZ));
  let posX: number;
  let posZ: number;
  let targetYaw: number;
  if (agent.panicDisplaced) {
    const toEndX = endX - agent.x;
    const toEndZ = endZ - agent.z;
    const rem = M.hypot(toEndX, toEndZ);
    const step = walkSpeed * dt;
    if (rem <= step) {
      posX = endX;
      posZ = endZ;
      agent.transitionProgress = 1;
      agent.panicDisplaced = false;
    } else {
      posX = agent.x + (toEndX / rem) * step;
      posZ = agent.z + (toEndZ / rem) * step;
      agent.transitionProgress = clamp(1 - (rem - step) / span, 0, 0.99);
    }
    targetYaw = headingToPoint(agent.x, agent.z, endX, endZ, agent.yaw);
  } else {
    agent.transitionProgress = clamp(agent.transitionProgress + (walkSpeed * dt) / span, 0, 1);
    posX = lerp(startX, endX, agent.transitionProgress);
    posZ = lerp(startZ, endZ, agent.transitionProgress);
    targetYaw = headingToPoint(startX, startZ, endX, endZ, agent.yaw);
  }
  if (avoidBlocks) {
    const push = pushOutOfBlocks(world, posX, posZ, CITIZEN_PANIC.blockRadius, 0, CITIZEN_PANIC.blockHeight);
    if (push) {
      posX += push.x + push.nx * 0.02;
      posZ += push.z + push.nz * 0.02;
    }
  }
  agent.x = posX;
  agent.z = posZ;
  agent.yaw = dampAngle(agent.yaw, targetYaw, 10, dt);
}

export function stepLeisureStroll(
  world: World,
  agent: MaterializedCitizen,
  sample: { readonly x: number; readonly z: number; readonly yaw: number; readonly walking: boolean },
  walkSpeed: number,
  dt: number,
): void {
  if (agent.panicDisplaced) {
    const toX = sample.x - agent.x;
    const toZ = sample.z - agent.z;
    const rem = M.hypot(toX, toZ);
    const step = walkSpeed * dt;
    if (rem <= step) {
      agent.x = sample.x;
      agent.z = sample.z;
      agent.panicDisplaced = false;
    } else {
      let nx = agent.x + (toX / rem) * step;
      let nz = agent.z + (toZ / rem) * step;
      const push = pushOutOfBlocks(world, nx, nz, CITIZEN_PANIC.blockRadius, 0, CITIZEN_PANIC.blockHeight);
      if (push) {
        nx += push.x + push.nx * 0.02;
        nz += push.z + push.nz * 0.02;
      }
      agent.x = nx;
      agent.z = nz;
      agent.yaw = dampAngle(agent.yaw, headingToPoint(agent.x, agent.z, sample.x, sample.z, agent.yaw), 9, dt);
      agent.walking = true;
      agent.speed = walkSpeed;
      agent.stride += step;
      return;
    }
  }
  agent.x = sample.x;
  agent.z = sample.z;
  agent.yaw = dampAngle(agent.yaw, sample.yaw, 9, dt);
  agent.walking = sample.walking;
  agent.speed = sample.walking ? walkSpeed : 0;
  if (sample.walking) agent.stride += walkSpeed * dt;
}
