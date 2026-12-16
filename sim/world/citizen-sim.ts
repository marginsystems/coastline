import { M } from '../dmath.ts';
import { clamp, dampAngle, lerp } from '../math.ts';
import {
  advanceCitizenMood, createBaselineMood, createCitizenMemory, isBaselineMemory, moodBehaviorOf,
  recordCitizenInterruption, type CitizenMemory, type CitizenMoodTag,
} from './citizen-mood.ts';
import { resolveClearPoint } from './citizen-schedule.ts';
import {
  buildCitizenWorld, CITIZENS, evaluateCitizen, isHomeLotCarParked, queryNearbyCitizenCandidates,
  sampleRoutePose, type CitizenPhaseKind, type CitizenProfile, type CitizenRegistry, type ObserverPoint,
} from './citizens.ts';
import {
  CITIZEN_SYNC, decodeCitizenSnapshot, encodeCitizenTuple, phaseActivityLabel,
  type DecodedCitizenSnap, type EncodedCitizenTuple,
} from './citizen-sync.ts';
export { decodeCitizenSnapshot, type DecodedCitizenSnap, type EncodedCitizenTuple };
import { openDoorDirectional, setDoorOpen } from './doors.ts';
import { signalAt, townCrossings, type Crossing } from './town.ts';
import { WORLD_CLOCK } from './world-clock.ts';
import type { World } from './world.ts';

export const CITIZEN_SIM = {
  spawnRadius: 235,
  despawnRadius: 295,
  despawnGraceSeconds: 14,
  indoorSpawnRadius: 52,
  indoorDespawnRadius: 68,
  promoteIntervalSeconds: 0.25,
  maxActiveVehicles: 28,
  maxActiveWalkers: 26,
  minSpawnClearance: 14,
  vehicleAccel: 4.2,
  vehicleBrake: 8.5,
  signalStopMetres: 14,
  doorOpenMetres: 2.3,
  doorCloseMetres: 3.4,
  vehicleMaxHp: 140,
  hornCooldownBase: 3.2,
  hornCooldownAggressive: 1.5,
  blockedSpeedRatio: 0.25,
  wreckRepairMinutes: 1440,
} as const;

export interface CitizenObstacle {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

export interface MaterializedCitizen {
  readonly id: number;
  readonly profile: CitizenProfile;
  phase: CitizenPhaseKind;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  inVehicle: boolean;
  indoor: boolean;
  braking: boolean;
  wrecked: boolean;
  integrity: number;
  routeId: number | null;
  routeS: number;
  routeDirection: 1 | -1;
  transitionProgress: number;
  doorOpened: boolean;
  workDoorCloseTimer: number;
  blockedSeconds: number;
  hornCooldown: number;
  unobservedSeconds: number;
  walking: boolean;
  stride: number;
  energy: number;
  stress: number;
  aggression: number;
  moodTag: CitizenMoodTag;
  delayMinutes: number;
  activityLabel: string;
}

export type CitizenSimEvent =
  | { readonly kind: 'honk'; readonly citizenId: number; readonly x: number; readonly z: number; readonly aggressive: boolean }
  | { readonly kind: 'door'; readonly citizenId: number; readonly doorId: number; readonly open: boolean }
  | { readonly kind: 'wreck'; readonly citizenId: number; readonly x: number; readonly z: number };

export interface CitizenSim {
  readonly registry: CitizenRegistry;
  readonly crossings: readonly Crossing[];
  readonly memories: Map<number, CitizenMemory>;
  readonly active: Map<number, MaterializedCitizen>;
  readonly activeVehicleIds: Set<number>;
  promoteAccumulator: number;
  lastTotalMinutes: number;
}

export function createCitizenSimFromRegistry(
  registry: CitizenRegistry,
  crossings: readonly Crossing[],
): CitizenSim {
  return {
    registry,
    crossings,
    memories: new Map(),
    active: new Map(),
    activeVehicleIds: new Set(),
    promoteAccumulator: CITIZEN_SIM.promoteIntervalSeconds,
    lastTotalMinutes: WORLD_CLOCK.defaultStartMinutes,
  };
}

export function createCitizenSim(world: World, seed: number = CITIZENS.seed): CitizenSim {
  return createCitizenSimFromRegistry(buildCitizenWorld(world, seed), townCrossings(world));
}

function getOrCreateMemory(sim: CitizenSim, citizenId: number, totalMinutes: number): CitizenMemory {
  let mem = sim.memories.get(citizenId);
  if (!mem) {
    mem = createCitizenMemory(totalMinutes);
    sim.memories.set(citizenId, mem);
  }
  return mem;
}

function minObserverDistance(x: number, z: number, observers: readonly ObserverPoint[]): number {
  let best = Number.POSITIVE_INFINITY;
  for (const obs of observers) {
    const d = M.hypot(x - obs.x, z - obs.z);
    if (d < best) best = d;
  }
  return best;
}

function isDrivingPhase(phase: CitizenPhaseKind): boolean {
  return (
    phase === 'driving-to-work' ||
    phase === 'driving-home' ||
    phase === 'driving-leisure' ||
    phase === 'driving-from-leisure'
  );
}

function isEveningCommutePhase(phase: CitizenPhaseKind): boolean {
  return phase === 'driving-home' || phase === 'pulling-in' || phase === 'walking-home';
}

function priorityOfPhase(phase: CitizenPhaseKind): number {
  if (phase === 'backing-out' || phase === 'pulling-in' || phase === 'walking-to-car' || phase === 'walking-home') return 3;
  if (isDrivingPhase(phase) || phase === 'walking-to-lunch' || phase === 'walking-from-lunch') return 2;
  if (phase === 'at-leisure' || phase === 'at-lunch') return 1;
  return 0;
}

function syncAgentMoodFields(agent: MaterializedCitizen, memory: Readonly<CitizenMemory> | undefined): void {
  const mood = memory ?? createBaselineMood();
  const behavior = moodBehaviorOf(mood);
  agent.energy = mood.energy;
  agent.stress = mood.stress;
  agent.aggression = mood.aggression;
  agent.moodTag = behavior.moodTag;
  agent.delayMinutes = memory ? memory.delayMinutes : 0;
}

function hasSpawnClearance(
  x: number,
  z: number,
  observers: readonly ObserverPoint[],
  obstacles: readonly CitizenObstacle[],
  active: ReadonlyMap<number, MaterializedCitizen>,
): boolean {
  const minSq = CITIZEN_SIM.minSpawnClearance * CITIZEN_SIM.minSpawnClearance;
  for (const obs of observers) {
    const dx = x - obs.x;
    const dz = z - obs.z;
    if (dx * dx + dz * dz < minSq) return false;
  }
  for (const ob of obstacles) {
    const dx = x - ob.x;
    const dz = z - ob.z;
    if (dx * dx + dz * dz < (CITIZEN_SIM.minSpawnClearance * 0.7 + ob.radius) ** 2) return false;
  }
  for (const other of active.values()) {
    if (!other.inVehicle) continue;
    const dx = x - other.x;
    const dz = z - other.z;
    if (dx * dx + dz * dz < 11 * 11) return false;
  }
  return true;
}

function promoteNearby(
  sim: CitizenSim,
  totalMinutes: number,
  observers: readonly ObserverPoint[],
  obstacles: readonly CitizenObstacle[],
): void {
  if (observers.length === 0) return;
  let vehicleCount = 0;
  let walkerCount = 0;
  for (const agent of sim.active.values()) {
    if (agent.inVehicle) vehicleCount++;
    else walkerCount++;
  }
  if (vehicleCount >= CITIZEN_SIM.maxActiveVehicles && walkerCount >= CITIZEN_SIM.maxActiveWalkers) return;

  const candidates = queryNearbyCitizenCandidates(
    sim.registry,
    observers,
    totalMinutes,
    CITIZEN_SIM.spawnRadius,
    sim.memories,
  );

  interface ScoredCandidate {
    readonly id: number;
    readonly priority: number;
    readonly dist: number;
    readonly state: ReturnType<typeof evaluateCitizen>;
    readonly memory: CitizenMemory | undefined;
  }
  const scored: ScoredCandidate[] = [];

  for (const id of candidates) {
    if (sim.active.has(id)) continue;
    const profile = sim.registry.citizens[id];
    if (!profile) continue;
    const memory = sim.memories.get(id);
    if (memory) {
      advanceCitizenMood(memory, profile.schedule, totalMinutes);
      if (isBaselineMemory(memory, totalMinutes)) sim.memories.delete(id);
    }
    const currentMem = sim.memories.get(id);
    const state = evaluateCitizen(sim.registry, id, totalMinutes, currentMem);
    if (state.phase === 'sleeping') continue;
    const dist = minObserverDistance(state.x, state.z, observers);
    const maxDist = state.indoor ? CITIZEN_SIM.indoorSpawnRadius : CITIZEN_SIM.spawnRadius;
    if (dist > maxDist) continue;
    scored.push({ id, priority: priorityOfPhase(state.phase), dist, state, memory: currentMem });
  }

  scored.sort((a, b) => (b.priority !== a.priority ? b.priority - a.priority : a.dist - b.dist));

  for (const item of scored) {
    const isVeh = item.state.inVehicle;
    if (isVeh && vehicleCount >= CITIZEN_SIM.maxActiveVehicles) continue;
    if (!isVeh && walkerCount >= CITIZEN_SIM.maxActiveWalkers) continue;
    const profile = sim.registry.citizens[item.id];
    if (!profile) continue;

    let spawnX = item.state.x;
    let spawnZ = item.state.z;
    let spawnYaw = item.state.yaw;
    let spawnS = item.state.routeS;

    if (isVeh) {
      if (!hasSpawnClearance(spawnX, spawnZ, observers, obstacles, sim.active)) {
        const route = item.state.routeId !== null ? sim.registry.routes[item.state.routeId] : undefined;
        let resolved = false;
        if (route && isDrivingPhase(item.state.phase)) {
          for (const back of [16, 32, 48]) {
            const shiftedS = clamp(item.state.routeS - back * item.state.routeDirection, 0, route.totalMetres);
            const pose = sampleRoutePose(route, shiftedS, item.state.routeDirection);
            if (hasSpawnClearance(pose.x, pose.z, observers, obstacles, sim.active)) {
              spawnX = pose.x;
              spawnZ = pose.z;
              spawnYaw = pose.yaw;
              spawnS = shiftedS;
              resolved = true;
              break;
            }
          }
        }
        if (!resolved) continue;
      }
    }

    const agent: MaterializedCitizen = {
      id: item.id, profile, phase: item.state.phase,
      x: spawnX, z: spawnZ, yaw: spawnYaw, speed: item.state.speed,
      inVehicle: isVeh, indoor: item.state.indoor, braking: false, wrecked: false,
      integrity: CITIZEN_SIM.vehicleMaxHp, routeId: item.state.routeId, routeS: spawnS,
      routeDirection: item.state.routeDirection, transitionProgress: item.state.progress,
      doorOpened: false, workDoorCloseTimer: 0, blockedSeconds: 0, hornCooldown: 0, unobservedSeconds: 0,
      walking: !isVeh && !item.state.indoor && item.state.speed > 0.1, stride: 0,
      energy: 95, stress: 8, aggression: 10, moodTag: 'calm', delayMinutes: 0,
      activityLabel: item.state.activityLabel,
    };
    syncAgentMoodFields(agent, item.memory);
    sim.active.set(item.id, agent);
    if (isVeh) {
      sim.activeVehicleIds.add(item.id);
      vehicleCount++;
    } else {
      walkerCount++;
    }
  }
}

function isBlockedAhead(
  agent: MaterializedCitizen,
  desiredSpeed: number,
  followGap: number,
  obstacles: readonly CitizenObstacle[],
  active: ReadonlyMap<number, MaterializedCitizen>,
): { readonly blocked: boolean; readonly byPlayerOrDynamic: boolean; readonly speedLimit: number } {
  const fx = M.sin(agent.yaw);
  const fz = M.cos(agent.yaw);
  const rx = -fz;
  const rz = fx;
  const stopDecel = CITIZEN_SIM.vehicleBrake * 0.65;
  let speedLimit = desiredSpeed;
  let blocked = false;
  let byPlayerOrDynamic = false;

  for (const ob of obstacles) {
    const dx = ob.x - agent.x;
    const dz = ob.z - agent.z;
    const ahead = dx * fx + dz * fz;
    if (ahead < 1.0 || ahead > followGap + ob.radius + 8) continue;
    const side = Math.abs(dx * rx + dz * rz);
    if (side >= 2.2 + ob.radius) continue;
    const gap = Math.max(0, ahead - ob.radius - 4.2);
    const stopV = gap <= 0.15 ? 0 : Math.sqrt(2 * stopDecel * gap);
    if (stopV < speedLimit) speedLimit = stopV;
    if (ahead <= followGap + ob.radius + 4) {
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
    const side = Math.abs(dx * rx + dz * rz);
    if (side >= 2.3) continue;
    const aligned = fx * M.sin(other.yaw) + fz * M.cos(other.yaw);
    const gap = Math.max(0, ahead - 5.6);
    const brakeV = gap <= 0.15 ? 0 : Math.sqrt(2 * stopDecel * gap);
    const pace = aligned > 0.45 && other.speed > 0.4
      ? Math.min(desiredSpeed, Math.max(0, other.speed + (gap - Math.max(2, followGap - 4)) * 0.65))
      : brakeV;
    if (pace < speedLimit) speedLimit = pace;
    if (gap < 2.6 && pace < desiredSpeed * 0.45) blocked = true;
  }

  return { blocked, byPlayerOrDynamic, speedLimit };
}

function isSignalRedAhead(agent: MaterializedCitizen, crossings: readonly Crossing[], elapsedSeconds: number): boolean {
  const fx = M.sin(agent.yaw);
  const fz = M.cos(agent.yaw);
  for (const crossing of crossings) {
    const dx = crossing.x - agent.x;
    const dz = crossing.z - agent.z;
    const distSq = dx * dx + dz * dz;
    if (distSq > CITIZEN_SIM.signalStopMetres * CITIZEN_SIM.signalStopMetres) continue;
    const ahead = dx * fx + dz * fz;
    if (ahead < 3.5 || ahead > CITIZEN_SIM.signalStopMetres) continue;
    const sig = signalAt(elapsedSeconds, crossing.offset);
    if (sig.phase !== 'green') return true;
  }
  return false;
}

function triggerDoor(
  world: World,
  citizenId: number,
  doorId: number | null,
  fromX: number,
  fromZ: number,
  open: boolean,
  events: CitizenSimEvent[],
): void {
  if (doorId === null) return;
  const changed = open
    ? openDoorDirectional(world.doors, doorId, fromX, fromZ)
    : setDoorOpen(world.doors, doorId, false, false);
  if (changed) events.push({ kind: 'door', citizenId, doorId, open });
}

function stepActiveAgent(
  sim: CitizenSim,
  world: World,
  agent: MaterializedCitizen,
  totalMinutes: number,
  elapsedSeconds: number,
  dt: number,
  timeScale: number,
  obstacles: readonly CitizenObstacle[],
  events: CitizenSimEvent[],
): void {
  const memory = sim.memories.get(agent.id);
  if (memory && totalMinutes - memory.lastUpdatedMinute >= 1) {
    advanceCitizenMood(memory, agent.profile.schedule, totalMinutes);
  }
  const mood = memory ?? createBaselineMood();
  const behavior = moodBehaviorOf(mood);
  syncAgentMoodFields(agent, memory);

  if (agent.hornCooldown > 0) agent.hornCooldown = Math.max(0, agent.hornCooldown - dt);

  if (agent.wrecked) {
    agent.speed = 0;
    agent.braking = true;
    agent.walking = false;
    return;
  }

  if (isDrivingPhase(agent.phase)) {
    const route = agent.routeId !== null ? sim.registry.routes[agent.routeId] : undefined;
    if (!route) return;
    const desiredSpeed = CITIZENS.cruiseSpeedMs * behavior.driveSpeedScale;
    const block = isBlockedAhead(agent, desiredSpeed, behavior.followGapMetres, obstacles, sim.active);
    const redLight = !block.blocked && isSignalRedAhead(agent, sim.crossings, elapsedSeconds);
    const targetSpeed = redLight ? 0 : Math.min(desiredSpeed, block.speedLimit);

    if (targetSpeed < agent.speed) {
      agent.speed = Math.max(targetSpeed, agent.speed - CITIZEN_SIM.vehicleBrake * dt);
      agent.braking = agent.speed - targetSpeed > 0.6 || targetSpeed < 0.4;
    } else {
      agent.speed = Math.min(targetSpeed, agent.speed + CITIZEN_SIM.vehicleAccel * dt);
      agent.braking = false;
    }

    if (block.blocked && agent.speed < desiredSpeed * CITIZEN_SIM.blockedSpeedRatio) {
      agent.blockedSeconds += dt;
      if (block.byPlayerOrDynamic || agent.blockedSeconds > 4) {
        const deltaGameMin = (dt * Math.max(1, timeScale)) / WORLD_CLOCK.minutesPerHour;
        const mem = getOrCreateMemory(sim, agent.id, totalMinutes);
        recordCitizenInterruption(
          mem,
          deltaGameMin,
          block.byPlayerOrDynamic ? dt * 1.4 : dt * 0.4,
          block.byPlayerOrDynamic ? dt * 1.2 : dt * 0.35,
          totalMinutes,
          isEveningCommutePhase(agent.phase),
        );
        syncAgentMoodFields(agent, mem);
      }
      if (agent.blockedSeconds >= behavior.hornPatienceSeconds && agent.hornCooldown <= 0) {
        const aggressive = behavior.moodTag === 'aggressive' || behavior.hornTendency > 0.65;
        agent.hornCooldown = aggressive ? CITIZEN_SIM.hornCooldownAggressive : CITIZEN_SIM.hornCooldownBase;
        events.push({ kind: 'honk', citizenId: agent.id, x: agent.x, z: agent.z, aggressive });
      }
    } else {
      agent.blockedSeconds = Math.max(0, agent.blockedSeconds - dt * 1.5);
    }

    agent.routeS = clamp(agent.routeS + agent.speed * dt * agent.routeDirection, 0, route.totalMetres);
    const pose = sampleRoutePose(route, agent.routeS, agent.routeDirection);
    agent.x = pose.x;
    agent.z = pose.z;
    agent.yaw = dampAngle(agent.yaw, pose.yaw, 9, dt);

    const reachedEnd = agent.routeDirection === 1 ? agent.routeS >= route.totalMetres - 2.5 : agent.routeS <= 2.5;
    if (reachedEnd) {
      if (agent.phase === 'driving-home' || agent.phase === 'driving-from-leisure') {
        agent.phase = 'pulling-in';
        agent.transitionProgress = 0;
        agent.activityLabel = phaseActivityLabel('pulling-in');
      } else if (agent.phase === 'driving-to-work') {
        agent.phase = 'at-work';
        agent.inVehicle = false;
        agent.indoor = true;
        agent.speed = 0;
        agent.x = agent.profile.workX;
        agent.z = agent.profile.workZ;
        agent.activityLabel = phaseActivityLabel('at-work');
        sim.activeVehicleIds.delete(agent.id);
        agent.workDoorCloseTimer = 2.4;
        triggerDoor(world, agent.id, agent.profile.workDoorId, agent.x, agent.z, true, events);
      } else {
        agent.phase = 'at-leisure';
        agent.inVehicle = false;
        agent.indoor = false;
        agent.speed = 0;
        agent.x = agent.profile.weekendX;
        agent.z = agent.profile.weekendZ;
        agent.activityLabel = phaseActivityLabel('at-leisure');
        sim.activeVehicleIds.delete(agent.id);
      }
    }
    return;
  }

  if (agent.phase === 'pulling-in' || agent.phase === 'backing-out') {
    const startX = agent.phase === 'pulling-in' ? agent.profile.homeRoadX : agent.profile.homeDrive.x;
    const startZ = agent.phase === 'pulling-in' ? agent.profile.homeRoadZ : agent.profile.homeDrive.z;
    const endX = agent.phase === 'pulling-in' ? agent.profile.homeDrive.x : agent.profile.homeRoadX;
    const endZ = agent.phase === 'pulling-in' ? agent.profile.homeDrive.z : agent.profile.homeRoadZ;
    const span = Math.max(4, M.hypot(endX - startX, endZ - startZ));
    const block = isBlockedAhead(agent, CITIZENS.drivewaySpeedMs, 6, obstacles, sim.active);
    const targetSpeed = block.blocked ? 0 : Math.min(CITIZENS.drivewaySpeedMs, block.speedLimit);
    if (targetSpeed < agent.speed) {
      agent.speed = Math.max(targetSpeed, agent.speed - CITIZEN_SIM.vehicleBrake * dt);
      agent.braking = agent.speed - targetSpeed > 0.3 || targetSpeed < 0.3;
    } else {
      agent.speed = Math.min(targetSpeed, agent.speed + CITIZEN_SIM.vehicleAccel * dt);
      agent.braking = false;
    }
    if (block.blocked || targetSpeed < CITIZENS.drivewaySpeedMs * 0.25) {
      agent.blockedSeconds += dt;
      if (agent.blockedSeconds >= behavior.hornPatienceSeconds && agent.hornCooldown <= 0) {
        const aggressive = behavior.moodTag === 'aggressive' || behavior.hornTendency > 0.65;
        agent.hornCooldown = aggressive ? CITIZEN_SIM.hornCooldownAggressive : CITIZEN_SIM.hornCooldownBase;
        events.push({ kind: 'honk', citizenId: agent.id, x: agent.x, z: agent.z, aggressive });
      }
      if (agent.speed <= 0.05) return;
    } else agent.blockedSeconds = Math.max(0, agent.blockedSeconds - dt * 1.5);
    agent.transitionProgress = clamp(agent.transitionProgress + (agent.speed * dt) / span, 0, 1);
    agent.x = lerp(startX, endX, agent.transitionProgress);
    agent.z = lerp(startZ, endZ, agent.transitionProgress);
    const targetYaw = agent.phase === 'pulling-in'
      ? (agent.transitionProgress > 0.7 ? agent.profile.homeDrive.yaw : M.atan2(endX - startX, endZ - startZ))
      : agent.profile.homeRoadYaw;
    agent.yaw = dampAngle(agent.yaw, targetYaw, 6, dt);

    if (agent.transitionProgress >= 1) {
      if (agent.phase === 'pulling-in') {
        agent.phase = 'walking-home';
        agent.inVehicle = false;
        agent.indoor = false;
        agent.speed = CITIZENS.walkSpeedMs * behavior.walkSpeedScale;
        agent.transitionProgress = 0;
        agent.doorOpened = false;
        agent.walking = true;
        agent.activityLabel = phaseActivityLabel('walking-home');
        sim.activeVehicleIds.delete(agent.id);
      } else {
        const isLeisure = agent.routeId === agent.profile.weekendRouteId && agent.routeId !== null;
        agent.phase = isLeisure ? 'driving-leisure' : 'driving-to-work';
        agent.routeDirection = 1;
        agent.routeS = 0;
        agent.inVehicle = true;
        agent.indoor = false;
        agent.activityLabel = phaseActivityLabel(agent.phase);
      }
    }
    return;
  }

  if (
    agent.phase === 'walking-to-car' ||
    agent.phase === 'walking-home' ||
    agent.phase === 'walking-to-lunch' ||
    agent.phase === 'walking-from-lunch'
  ) {
    const isLunch = agent.phase === 'walking-to-lunch' || agent.phase === 'walking-from-lunch';
    const outbound = agent.phase === 'walking-to-car' || agent.phase === 'walking-to-lunch';
    const doorX = isLunch ? agent.profile.workExitX : agent.profile.homeDoorX;
    const doorZ = isLunch ? agent.profile.workExitZ : agent.profile.homeDoorZ;
    const farX = isLunch ? agent.profile.lunchX : agent.profile.homeDrive.x;
    const farZ = isLunch ? agent.profile.lunchZ : agent.profile.homeDrive.z;
    const doorId = isLunch ? agent.profile.workDoorId : agent.profile.homeDoorId;
    const startX = outbound ? doorX : farX;
    const startZ = outbound ? doorZ : farZ;
    const endX = outbound ? farX : doorX;
    const endZ = outbound ? farZ : doorZ;
    const span = Math.max(2.5, M.hypot(endX - startX, endZ - startZ));
    const walkSpeed = CITIZENS.walkSpeedMs * behavior.walkSpeedScale;
    agent.speed = walkSpeed;
    agent.walking = true;
    agent.transitionProgress = clamp(agent.transitionProgress + (walkSpeed * dt) / span, 0, 1);
    const rawX = lerp(startX, endX, agent.transitionProgress);
    const rawZ = lerp(startZ, endZ, agent.transitionProgress);
    const pos = isLunch ? resolveClearPoint(world, rawX, rawZ, 0.55) : { x: rawX, z: rawZ };
    agent.x = pos.x;
    agent.z = pos.z;
    agent.yaw = dampAngle(agent.yaw, M.atan2(endX - startX, endZ - startZ), 10, dt);
    agent.stride += walkSpeed * dt;

    const doorDist = M.hypot(agent.x - doorX, agent.z - doorZ);
    if (!agent.doorOpened && doorDist <= CITIZEN_SIM.doorOpenMetres) {
      agent.doorOpened = true;
      triggerDoor(world, agent.id, doorId, agent.x, agent.z, true, events);
    } else if (agent.doorOpened && outbound && doorDist >= CITIZEN_SIM.doorCloseMetres) {
      agent.doorOpened = false;
      triggerDoor(world, agent.id, doorId, agent.x, agent.z, false, events);
    }

    if (agent.transitionProgress >= 1) {
      if (agent.phase === 'walking-to-car') {
        agent.phase = 'backing-out';
        agent.inVehicle = true;
        agent.walking = false;
        agent.transitionProgress = 0;
        agent.activityLabel = phaseActivityLabel('backing-out');
        sim.activeVehicleIds.add(agent.id);
      } else if (agent.phase === 'walking-to-lunch') {
        agent.phase = 'at-lunch';
        agent.inVehicle = false;
        agent.indoor = false;
        agent.walking = false;
        agent.speed = 0;
        agent.activityLabel = phaseActivityLabel('at-lunch');
      } else if (agent.phase === 'walking-from-lunch') {
        agent.phase = 'at-work';
        agent.inVehicle = false;
        agent.indoor = true;
        agent.walking = false;
        agent.speed = 0;
        agent.x = agent.profile.workX;
        agent.z = agent.profile.workZ;
        agent.activityLabel = phaseActivityLabel('at-work');
        triggerDoor(world, agent.id, doorId, agent.x, agent.z, false, events);
      } else {
        agent.phase = 'at-home';
        agent.inVehicle = false;
        agent.indoor = true;
        agent.walking = false;
        agent.speed = 0;
        agent.x = agent.profile.homeInsideX;
        agent.z = agent.profile.homeInsideZ;
        agent.activityLabel = phaseActivityLabel('at-home');
        triggerDoor(world, agent.id, doorId, agent.x, agent.z, false, events);
      }
    }
    return;
  }

  agent.speed = 0;
  agent.walking = false;
  agent.braking = false;
  if (agent.workDoorCloseTimer > 0) {
    agent.workDoorCloseTimer = Math.max(0, agent.workDoorCloseTimer - dt);
    if (agent.workDoorCloseTimer === 0) {
      triggerDoor(world, agent.id, agent.profile.workDoorId, agent.x, agent.z, false, events);
    }
  }
  const fresh = evaluateCitizen(sim.registry, agent.id, totalMinutes, memory);
  if (fresh.phase !== agent.phase) {
    const prevPhase = agent.phase;
    agent.phase = fresh.phase;
    agent.inVehicle = fresh.inVehicle;
    agent.indoor = fresh.indoor;
    agent.routeId = fresh.routeId;
    agent.routeS = fresh.routeS;
    agent.routeDirection = fresh.routeDirection;
    agent.transitionProgress = fresh.progress;
    agent.activityLabel = fresh.activityLabel;
    agent.doorOpened = false;
    if (fresh.phase === 'walking-to-lunch' || fresh.phase === 'walking-from-lunch' || fresh.inVehicle) {
      agent.x = fresh.x;
      agent.z = fresh.z;
      agent.yaw = fresh.yaw;
      agent.speed = fresh.speed;
      agent.walking = !fresh.inVehicle && !fresh.indoor;
    }
    if (prevPhase === 'at-work' && fresh.phase === 'walking-to-lunch') {
      agent.doorOpened = true;
      triggerDoor(world, agent.id, agent.profile.workDoorId, agent.x, agent.z, true, events);
    }
    if (fresh.inVehicle) sim.activeVehicleIds.add(agent.id);
    else sim.activeVehicleIds.delete(agent.id);
  }
}

export function stepCitizens(
  sim: CitizenSim,
  world: World,
  totalMinutes: number,
  elapsedSeconds: number,
  dt: number,
  observers: readonly ObserverPoint[],
  obstacles: readonly CitizenObstacle[] = [],
  timeScale: number = WORLD_CLOCK.defaultScale,
): CitizenSimEvent[] {
  const events: CitizenSimEvent[] = [];
  sim.lastTotalMinutes = totalMinutes;

  if (observers.length === 0) {
    for (const [id, agent] of sim.active) {
      if (agent.workDoorCloseTimer > 0) {
        agent.workDoorCloseTimer = 0;
        triggerDoor(world, agent.id, agent.profile.workDoorId, agent.x, agent.z, false, events);
      }
      const mem = sim.memories.get(id);
      if (mem) {
        advanceCitizenMood(mem, agent.profile.schedule, totalMinutes);
        if (isBaselineMemory(mem, totalMinutes)) sim.memories.delete(id);
      }
      if (agent.inVehicle) sim.activeVehicleIds.delete(id);
    }
    sim.active.clear();
    sim.activeVehicleIds.clear();
    return events;
  }

  sim.promoteAccumulator += dt;
  if (sim.promoteAccumulator >= CITIZEN_SIM.promoteIntervalSeconds) {
    sim.promoteAccumulator = 0;
    promoteNearby(sim, totalMinutes, observers, obstacles);
  }

  const toDemote: number[] = [];
  for (const agent of sim.active.values()) {
    stepActiveAgent(sim, world, agent, totalMinutes, elapsedSeconds, dt, timeScale, obstacles, events);
    const dist = minObserverDistance(agent.x, agent.z, observers);
    const limit = agent.indoor ? CITIZEN_SIM.indoorDespawnRadius : CITIZEN_SIM.despawnRadius;
    if (dist > limit) {
      agent.unobservedSeconds += dt;
      if (agent.unobservedSeconds >= CITIZEN_SIM.despawnGraceSeconds) toDemote.push(agent.id);
    } else {
      agent.unobservedSeconds = 0;
    }
  }

  for (const id of toDemote) {
    const agent = sim.active.get(id);
    if (!agent) continue;
    if (agent.workDoorCloseTimer > 0) {
      agent.workDoorCloseTimer = 0;
      triggerDoor(world, agent.id, agent.profile.workDoorId, agent.x, agent.z, false, events);
    }
    const mem = sim.memories.get(id);
    if (mem) {
      advanceCitizenMood(mem, agent.profile.schedule, totalMinutes);
      if (isBaselineMemory(mem, totalMinutes)) sim.memories.delete(id);
    }
    sim.active.delete(id);
    sim.activeVehicleIds.delete(id);
  }

  return events;
}

export function interruptCitizen(
  sim: CitizenSim,
  citizenId: number,
  deltaDelayMinutes: number,
  stressHit: number,
  aggressionHit: number,
  totalMinutes: number = sim.lastTotalMinutes,
  affectsBedtime = true,
): void {
  const mem = getOrCreateMemory(sim, citizenId, totalMinutes);
  recordCitizenInterruption(mem, deltaDelayMinutes, stressHit, aggressionHit, totalMinutes, affectsBedtime);
  const agent = sim.active.get(citizenId);
  if (agent) syncAgentMoodFields(agent, mem);
}

export function damageCitizenVehicle(
  sim: CitizenSim,
  citizenId: number,
  damage: number,
  totalMinutes: number = sim.lastTotalMinutes,
): { readonly destroyed: boolean; readonly x: number; readonly z: number } | null {
  const agent = sim.active.get(citizenId);
  if (!agent || !agent.inVehicle) return null;
  const prev = agent.integrity;
  agent.integrity = Math.max(0, prev - Math.max(0, damage));
  agent.speed *= 0.6;
  agent.braking = true;
  const destroyed = prev > 0 && agent.integrity <= 0;
  const mem = getOrCreateMemory(sim, citizenId, totalMinutes);
  recordCitizenInterruption(mem, destroyed ? 95 : 12, destroyed ? 40 : 18, destroyed ? 45 : 20, totalMinutes, true);
  if (destroyed) {
    agent.wrecked = true;
    mem.carWreckedUntilMinute = totalMinutes + CITIZEN_SIM.wreckRepairMinutes;
    mem.wreckX = agent.x;
    mem.wreckZ = agent.z;
    mem.wreckYaw = agent.yaw;
  }
  syncAgentMoodFields(agent, mem);
  return { destroyed, x: agent.x, z: agent.z };
}

export function isDrivewayCarVisible(sim: CitizenSim, homeLotIndex: number, totalMinutes: number = sim.lastTotalMinutes): boolean {
  return isHomeLotCarParked(sim.registry, homeLotIndex, totalMinutes, sim.activeVehicleIds, sim.memories);
}

export function encodeCitizenSnapshots(
  sim: CitizenSim,
  observerX: number,
  observerZ: number,
  radius: number = CITIZEN_SIM.despawnRadius,
): EncodedCitizenTuple[] {
  const r2 = radius * radius;
  const out: EncodedCitizenTuple[] = [];
  for (const agent of sim.active.values()) {
    const dx = agent.x - observerX;
    const dz = agent.z - observerZ;
    if (dx * dx + dz * dz > r2) continue;
    out.push(encodeCitizenTuple({
      id: agent.id, phase: agent.phase, x: agent.x, z: agent.z, yaw: agent.yaw, speed: agent.speed,
      paint: agent.profile.paint, moodTag: agent.moodTag, energy: agent.energy, stress: agent.stress,
      aggression: agent.aggression, inVehicle: agent.inVehicle, braking: agent.braking, wrecked: agent.wrecked,
      walking: agent.walking, delayMinutes: agent.delayMinutes,
    }));
    if (out.length >= CITIZEN_SYNC.maxSnapCount) break;
  }
  return out;
}
