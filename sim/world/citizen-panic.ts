import { alongRoute, aheadOnRoute, routeLength, walkRoute } from './citizen-route.ts';
import { M } from '../dmath.ts';
import { clamp, lerp, wrapAngle } from '../math.ts';
import {
  createCitizenMemory,
  moodBehaviorOf,
  recordCitizenInterruption,
  type CitizenMemory,
} from './citizen-mood.ts';
import { CITIZEN_SPACE, isSpotTaken, NOBODY, stepAside, STRAIGHT, type Crowd } from './citizen-space.ts';
import { crossesHomeWalls, headingToPoint, isWalkingTransitionPhase, walkEndpointsFor } from './citizen-steps.ts';
import { phaseActivityLabel } from './citizen-sync.ts';
import { CITIZEN_TURN, faceMovement, keepsWalking, steerToward, trailingSpeed, turnState } from './citizen-turn.ts';
import { CITIZENS, type VirtualCitizenState } from './citizens.ts';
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
  clearingPushes: 12,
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
  steerToward(agent, M.atan2(agent.panicDirX, agent.panicDirZ), CITIZEN_TURN.panicRate, dt);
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

function wallPush(world: World, agent: { readonly x: number; readonly z: number }, x: number, z: number): Push | null {
  const body = solidPush(world, x, z, CITIZEN_PANIC.blockRadius);
  if (!body?.pinched) return body?.push ?? null;
  const embedded = pushOutOfBlocks(world, agent.x, agent.z, 0, 0, CITIZEN_PANIC.blockHeight) !== null;
  if (embedded) return null;
  const slim = solidPush(world, x, z, CITIZEN_PANIC.pinchedRadius);
  return slim?.pinched ? { x: agent.x - x, z: agent.z - z, nx: 0, nz: 0, depth: 0 } : slim?.push ?? null;
}

export function standClear(world: World, x: number, z: number): { readonly x: number; readonly z: number } {
  let spotX = x, spotZ = z;
  for (let i = 0; i < CITIZEN_PANIC.clearingPushes; i++) {
    const push = pushOutOfBlocks(world, spotX, spotZ, CITIZEN_PANIC.blockRadius, 0, CITIZEN_PANIC.blockHeight);
    if (!push) return { x: spotX, z: spotZ };
    spotX += push.x + push.nx * 0.02;
    spotZ += push.z + push.nz * 0.02;
  }
  return pushOutOfBlocks(world, spotX, spotZ, 0, 0, CITIZEN_PANIC.blockHeight) ? { x, z } : { x: spotX, z: spotZ };
}

export function walkerStart(world: World, profile: MaterializedCitizen['profile'], state: VirtualCitizenState): { readonly x: number; readonly z: number } | null {
  if (crossesHomeWalls(state.phase)) return state;
  if (!isWalkingTransitionPhase(state.phase)) return standClear(world, state.x, state.z);
  const { startX, startZ, endX, endZ } = walkEndpointsFor(profile, state.phase);
  const route = walkRoute(world, startX, startZ, endX, endZ);
  if (!route) return null;
  const { x, z } = alongRoute(route, state.progress);
  return standClear(world, x, z);
}

function avoidCars(
  world: World, agent: MaterializedCitizen, x: number, z: number, walkSpeed: number, dt: number,
  vehicleBoxes: readonly WalkerVehicleObstacle[], obstacles: readonly WalkerCircleObstacle[], walls: boolean,
): { readonly x: number; readonly z: number; readonly yielded: boolean } {
  const avoided = resolveWalkerVehicleAvoidance(agent.x, agent.z, x, z, walkSpeed, dt, vehicleBoxes, obstacles);
  if (!walls || (avoided.x === x && avoided.z === z)) return avoided;
  const push = wallPush(world, agent, avoided.x, avoided.z);
  if (!push) return avoided;
  const spotX = avoided.x + push.x, spotZ = avoided.z + push.z;
  return pushOutOfBlocks(world, spotX, spotZ, 0, 0, CITIZEN_PANIC.blockHeight)
    ? { x: agent.x, z: agent.z, yielded: avoided.yielded } : { x: spotX, z: spotZ, yielded: avoided.yielded };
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
  crowd: Crowd = NOBODY,
): void {
  const stepDist = walkSpeed * dt;
  const near = avoidBlocks && M.hypot(endX - agent.x, endZ - agent.z) < CITIZEN_TURN.nearMetres;
  const nudge = near ? wallPush(world, { x: endX, z: endZ }, endX, endZ) : null;
  const goalX = endX + (nudge ? nudge.x + nudge.nx * 0.02 : 0), goalZ = endZ + (nudge ? nudge.z + nudge.nz * 0.02 : 0);
  const rem = M.hypot(goalX - agent.x, goalZ - agent.z);
  const route = avoidBlocks && !near ? walkRoute(world, startX, startZ, endX, endZ) : null;
  const span = Math.max(2.2, route ? routeLength(route) : M.hypot(endX - startX, endZ - startZ));
  const bearing = route ? aheadOnRoute(route, agent.x, agent.z) : { x: goalX, z: goalZ };
  const targetYaw = headingToPoint(agent.x, agent.z, bearing.x, bearing.z, agent.yaw);
  const reached = rem <= stepDist + 0.05;
  if (agent.phase === 'walking-to-lunch' && isSpotTaken(agent, crowd, goalX, goalZ)) {
    agent.transitionProgress = 1;
    agent.panicDisplaced = false;
    return;
  }
  const ahead = rem > 1e-6 ? Math.min(rem, stepDist) / rem : 0;
  const straight = M.atan2(bearing.x - agent.x, bearing.z - agent.z), drifted = agent.turn?.aside ?? 0;
  const course = drifted === 0 ? straight : M.atan2(bearing.x + M.cos(straight) * drifted - agent.x, bearing.z - M.sin(straight) * drifted - agent.z);
  const aside = stepAside(world, agent, crowd, course, walkSpeed, dt), room = clamp((rem - CITIZEN_SPACE.fadeFrom) / CITIZEN_SPACE.fadeOver, 0, 1);
  const past = M.atan2(bearing.x + aside.x * room - agent.x, bearing.z + aside.z * room - agent.z) + aside.lean * room;
  let { x: candX, z: candZ } = avoidBlocks && rem > 1e-3
    ? stepAroundWalls(world, agent, past, Math.min(rem, stepDist))
    : { x: lerp(agent.x, goalX, ahead), z: lerp(agent.z, goalZ, ahead) };
  const hitWall = avoidBlocks && Boolean(agent.turn?.detour?.side || agent.turn?.detour?.wait);

  let yielded = false;
  if (vehicleBoxes.length > 0 || obstacles.length > 0) {
    const avoided = avoidCars(world, agent, candX, candZ, walkSpeed, dt, vehicleBoxes, obstacles, avoidBlocks);
    candX = avoided.x;
    candZ = avoided.z;
    yielded = avoided.yielded;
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

  const newRem = M.hypot(goalX - candX, goalZ - candZ);
  if ((reached && newRem <= 0.45) || (hitWall && newRem <= 2.4 && moved < stepDist * 0.25)) {
    agent.transitionProgress = 1;
    agent.panicDisplaced = false;
  } else if (!yielded) {
    const distProg = clamp(1 - newRem / span, 0, 0.99);
    const timeProg = clamp(agent.transitionProgress + (stepDist / span) * (moved > stepDist * 0.2 ? 0.5 : 0.35), 0, 1);
    agent.transitionProgress = Math.max(agent.transitionProgress, distProg, hitWall && (near || route) ? timeProg : 0);
    if (newRem <= 0.35 || agent.transitionProgress >= 1) {
      agent.transitionProgress = 1;
      agent.panicDisplaced = false;
    }
  }
  if (moved > 1e-3) faceMovement(agent, movedDx, movedDz, dt);
  else steerToward(agent, targetYaw, CITIZEN_TURN.walkRate, dt);
}

function stepAroundWalls(world: World, agent: MaterializedCitizen, goal: number, stride: number): { readonly x: number; readonly z: number } {
  const turn = turnState(agent), detour = turn.detour ??= { side: 0, bend: 0, goal, look: 0, wait: 0 };
  const at = (bend: number, side: number): { readonly x: number; readonly z: number } => ({
    x: agent.x + M.sin(goal + side * bend) * stride, z: agent.z + M.cos(goal + side * bend) * stride,
  });
  const depthAt = (x: number, z: number): number => pushOutOfBlocks(world, x, z, CITIZEN_PANIC.blockRadius, 0, CITIZEN_PANIC.blockHeight)?.depth ?? 0;
  let pressed = -1;
  const free = (bend: number, side: number): boolean => {
    const p = at(bend, side);
    if (!wallPush(world, agent, p.x, p.z)) return true;
    if (pressed < 0) pressed = depthAt(agent.x, agent.z);
    return pressed > 0 && depthAt(p.x, p.z) <= pressed;
  };
  detour.bend = Math.max(0, detour.bend - detour.side * wrapAngle(goal - detour.goal));
  detour.goal = goal;
  if (detour.wait > 0) {
    detour.wait--;
    return { x: agent.x, z: agent.z };
  }
  let bend = detour.bend, open = free(bend, detour.side);
  if (open) {
    detour.look = (detour.look + 1) % CITIZEN_TURN.lookTicks;
    while (bend > 0 && detour.look === 0) {
      const back = Math.max(0, bend - CITIZEN_TURN.lookStep);
      if (!free(back, detour.side)) break;
      bend = back;
    }
  } else {
    for (let i = 0; i < CITIZEN_TURN.looks && !open; i++) {
      bend += CITIZEN_TURN.lookStep;
      if (!detour.side && free(bend, -1)) detour.side = -1;
      open = free(bend, detour.side || 1);
    }
    detour.side ||= 1;
  }
  if (open && bend > CITIZEN_TURN.mostBend) {
    Object.assign(detour, { side: -detour.side, bend: 0, wait: CITIZEN_TURN.restTicks });
    return { x: agent.x, z: agent.z };
  }
  if (open) {
    if (bend === 0) detour.side = 0;
    detour.bend = bend;
    return at(bend, detour.side);
  }
  detour.bend = 0;
  const push = wallPush(world, agent, agent.x, agent.z);
  if (!push || M.hypot(push.x, push.z) < 1e-4) detour.wait = CITIZEN_TURN.boxedTicks;
  const out = push ? Math.min(1, stride * CITIZEN_TURN.shoulder / Math.max(1e-6, M.hypot(push.x, push.z) + 0.02)) : 0;
  return push ? { x: agent.x + (push.x + push.nx * 0.02) * out, z: agent.z + (push.z + push.nz * 0.02) * out } : { x: agent.x, z: agent.z };
}

export function stepLeisureStroll(
  world: World,
  agent: MaterializedCitizen,
  sample: { readonly x: number; readonly z: number; readonly yaw: number; readonly walking: boolean },
  walkSpeed: number,
  dt: number,
  vehicleBoxes: readonly WalkerVehicleObstacle[] = [],
  obstacles: readonly WalkerCircleObstacle[] = [],
  crowd: Crowd = NOBODY,
): void {
  const near = M.hypot(sample.x - agent.x, sample.z - agent.z) < CITIZEN_TURN.nearMetres;
  const nudge = near ? wallPush(world, sample, sample.x, sample.z) : null;
  const goalX = sample.x + (nudge ? nudge.x + nudge.nx * 0.02 : 0), goalZ = sample.z + (nudge ? nudge.z + nudge.nz * 0.02 : 0);
  const aside = sample.walking ? stepAside(world, agent, crowd, sample.yaw, walkSpeed, dt) : STRAIGHT;
  const toX = goalX + aside.x - agent.x, toZ = goalZ + aside.z - agent.z;
  const far = M.hypot(toX, toZ), rem = !sample.walking && isSpotTaken(agent, crowd, goalX, goalZ) ? 0 : far;
  if (agent.panicDisplaced && far <= CITIZEN_TURN.trailMetres) agent.panicDisplaced = false;
  const goal = rem > 1e-3 ? M.atan2(toX, toZ) : agent.yaw;
  const bent = agent.turn?.detour?.side ? walkSpeed : trailingSpeed(rem, walkSpeed, wrapAngle(goal - agent.yaw));
  let { x: nx, z: nz } = stepAroundWalls(world, agent, goal, Math.min(rem, bent * dt));

  let yielded = false;
  if (vehicleBoxes.length > 0 || obstacles.length > 0) {
    const avoided = avoidCars(world, agent, nx, nz, walkSpeed, dt, vehicleBoxes, obstacles, true);
    nx = avoided.x;
    nz = avoided.z;
    yielded = avoided.yielded;
  }

  const dx = nx - agent.x, dz = nz - agent.z;
  const moved = M.hypot(dx, dz);
  const stirring = !yielded && moved > walkSpeed * CITIZEN_TURN.walkingShare * dt;
  const travelled = stirring ? moved : 0;
  if (stirring) faceMovement(agent, dx, dz, dt);
  else steerToward(agent, agent.yaw, CITIZEN_TURN.walkRate, dt);
  agent.x = nx;
  agent.z = nz;
  agent.vx = dt > 0 ? dx / dt : 0;
  agent.vz = dt > 0 ? dz / dt : 0;
  agent.walking = keepsWalking(agent, dt > 0 ? travelled / dt : 0, walkSpeed, dt);
  agent.speed = agent.walking && dt > 0 ? travelled / dt : 0;
  agent.stride += travelled;
}
