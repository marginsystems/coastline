import { M } from '../dmath.ts';
import { clamp } from '../math.ts';
import {
  advanceCitizenMood, createBaselineMood, createCitizenMemory, isBaselineMemory, moodBehaviorOf,
  recordCitizenInterruption, type CitizenMemory, type CitizenMoodTag,
} from './citizen-mood.ts';
import { refreshParking, stationaryUsers } from './traffic-occupancy.ts';
import { citizenUsers, indexTraffic, TRAFFIC_PLAN, type RoadUser } from './road-users.ts';
import { sampleStrollLoop } from './citizen-parking.ts';
import {
  completeManeuverPhase,
  completeWalkPhase,
  isParkingManeuverPhase,
  isWalkingTransitionPhase,
  resolveStrollProgressStep,
  walkEndpointsFor,
} from './citizen-steps.ts';
import {
  buildCitizenWorld, CITIZENS, evaluateCitizen, isHomeLotCarParked, queryNearbyCitizenCandidates,
  sampleRoutePose, type CitizenPhaseKind, type CitizenProfile, type CitizenRegistry, type CitizenTripKind, type ObserverPoint,
} from './citizens.ts';
import {
  CITIZEN_SYNC, decodeCitizenSnapshot, encodeCitizenTuple, phaseActivityLabel,
  type DecodedCitizenSnap, type EncodedCitizenTuple,
} from './citizen-sync.ts';
export { decodeCitizenSnapshot, type DecodedCitizenSnap, type EncodedCitizenTuple };
import { openDoorDirectional, setDoorOpen } from './doors.ts';
import { townCrossings, type Crossing } from './town.ts';
import {
  applyCitizenImpulseToBody, computeRouteCornerSpeed, resolveCitizenToCitizenContacts,
  stepAckermannBody, stepCitizenVehicleDrive, stepWreckedCitizenVehicle,
} from './citizen-drive.ts';
import { computeParkingManeuverCommand } from './citizen-maneuver.ts';
import {
  buildPedestrianSpatialGrid,
  CITIZEN_OBS_SIZE,
  observeCitizenVehicle,
  type PedestrianSpatialGrid,
} from './citizen-sensors.ts';
import { evaluateCitizenDriverPolicy } from './citizen-driver-policy.ts';
import {
  buildVehicleSpatialGrid, CITIZEN_TRAFFIC, evaluateTrafficAhead,
  stepBypassOffset, type VehicleSpatialGrid,
} from './citizen-traffic.ts';
import { buildVehicleBoxesFromAgents, type WalkerVehicleObstacle } from './citizen-walk-nav.ts';
import { WORLD_CLOCK } from './world-clock.ts';
import type { World } from './world.ts';
import { clearCitizenPanic, panicCitizensNear, stepLeisureStroll, stepPanickingCitizen, stepWalkTowardEndpoint } from './citizen-panic.ts';
export { panicCitizensNear };

const obsFeaturesScratch = new Float32Array(CITIZEN_OBS_SIZE);

export const CITIZEN_SIM = {
  spawnRadius: 205,
  despawnRadius: 255,
  despawnGraceSeconds: 14,
  indoorSpawnRadius: 48,
  indoorDespawnRadius: 64,
  promoteIntervalSeconds: 0.25,
  minSpawnClearance: 14,
  minVehicleSpawnGap: 18,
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

export type CitizenObstacle = RoadUser;

export interface MaterializedCitizen {
  readonly id: number;
  readonly profile: CitizenProfile;
  phase: CitizenPhaseKind;
  tripKind: CitizenTripKind;
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  speed: number;
  yawRate: number;
  steer: number;
  longAccel: number;
  latAccel: number;
  shoveTimer: number;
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
  bypassOffset: number;
  wreckAgeSeconds: number;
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
  panicSeconds: number;
  panicDirX: number;
  panicDirZ: number;
  panicDisplaced: boolean;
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
  readonly parked: RoadUser[];
  readonly activeVehicleIds: Set<number>;
  readonly hijackedIds: Set<number>;
  readonly reservedIds: Set<number>;
  promoteAccumulator: number;
  lastTotalMinutes: number;
}

export function createCitizenSimFromRegistry(
  registry: CitizenRegistry,
  crossings: readonly Crossing[],
): CitizenSim {
  return {
    registry, crossings, parked: [], memories: new Map(), active: new Map(), activeVehicleIds: new Set(),
    hijackedIds: new Set(), reservedIds: new Set(),
    promoteAccumulator: CITIZEN_SIM.promoteIntervalSeconds, lastTotalMinutes: WORLD_CLOCK.defaultStartMinutes,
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
  if (isParkingManeuverPhase(phase) || isWalkingTransitionPhase(phase)) return 3;
  if (isDrivingPhase(phase)) return 2;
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
  vehicleGrid: VehicleSpatialGrid,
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
  const vehGapSq = CITIZEN_SIM.minVehicleSpawnGap * CITIZEN_SIM.minVehicleSpawnGap;
  const cx = Math.floor(x / CITIZEN_TRAFFIC.gridCellMetres);
  const cz = Math.floor(z / CITIZEN_TRAFFIC.gridCellMetres);
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const key = (((cx + dx) + 2048) << 12) | (((cz + dz) + 2048) & 0xfff);
      const bucket = vehicleGrid.get(key);
      if (!bucket) continue;
      for (const other of bucket) {
        const ddx = x - other.x;
        const ddz = z - other.z;
        if (ddx * ddx + ddz * ddz < vehGapSq) return false;
      }
    }
  }
  return true;
}

function insertIntoGrid(grid: Map<number, MaterializedCitizen[]>, agent: MaterializedCitizen): void {
  const cx = Math.floor(agent.x / CITIZEN_TRAFFIC.gridCellMetres);
  const cz = Math.floor(agent.z / CITIZEN_TRAFFIC.gridCellMetres);
  const key = ((cx + 2048) << 12) | ((cz + 2048) & 0xfff);
  let bucket = grid.get(key);
  if (!bucket) {
    bucket = [];
    grid.set(key, bucket);
  }
  bucket.push(agent);
}

function promoteNearby(
  sim: CitizenSim,
  totalMinutes: number,
  observers: readonly ObserverPoint[],
  obstacles: readonly CitizenObstacle[],
): void {
  if (observers.length === 0) return;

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
    if (sim.active.has(id) || sim.hijackedIds.has(id)) continue;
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
    if (
      state.phase === 'at-home' &&
      currentMem &&
      currentMem.carWreckedUntilMinute > totalMinutes &&
      totalMinutes - currentMem.lastUpdatedMinute < 2
    ) continue;
    const dist = minObserverDistance(state.x, state.z, observers);
    const maxDist = state.indoor ? CITIZEN_SIM.indoorSpawnRadius : CITIZEN_SIM.spawnRadius;
    if (dist > maxDist) continue;
    scored.push({ id, priority: priorityOfPhase(state.phase), dist, state, memory: currentMem });
  }

  scored.sort((a, b) => (b.priority !== a.priority ? b.priority - a.priority : a.dist - b.dist));

  const spawnGrid = buildVehicleSpatialGrid(sim.active) as Map<number, MaterializedCitizen[]>;

  for (const item of scored) {
    const isVeh = item.state.inVehicle;
    const profile = sim.registry.citizens[item.id];
    if (!profile) continue;

    let spawnX = item.state.x;
    let spawnZ = item.state.z;
    let spawnYaw = item.state.yaw;
    let spawnS = item.state.routeS;

    if (isVeh) {
      if (!hasSpawnClearance(spawnX, spawnZ, observers, obstacles, spawnGrid)) {
        const route = item.state.routeId !== null ? sim.registry.routes[item.state.routeId] : undefined;
        let resolved = false;
        if (route && isDrivingPhase(item.state.phase)) {
          for (const back of [16, 32, 48, 64]) {
            const shiftedS = clamp(item.state.routeS - back * item.state.routeDirection, 0, route.totalMetres);
            const pose = sampleRoutePose(route, shiftedS, item.state.routeDirection);
            if (hasSpawnClearance(pose.x, pose.z, observers, obstacles, spawnGrid)) {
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
      id: item.id, profile, phase: item.state.phase, tripKind: item.state.tripKind,
      x: spawnX, z: spawnZ, yaw: spawnYaw,
      vx: M.sin(spawnYaw) * item.state.speed, vz: M.cos(spawnYaw) * item.state.speed,
      speed: item.state.speed, yawRate: 0, steer: 0, longAccel: 0, latAccel: 0, shoveTimer: 0,
      inVehicle: isVeh, indoor: item.state.indoor, braking: false, wrecked: false,
      integrity: CITIZEN_SIM.vehicleMaxHp, routeId: item.state.routeId, routeS: spawnS,
      routeDirection: item.state.routeDirection, transitionProgress: item.state.progress,
      doorOpened: false, workDoorCloseTimer: 0, blockedSeconds: 0, bypassOffset: 0, wreckAgeSeconds: 0, hornCooldown: 0, unobservedSeconds: 0,
      walking: !isVeh && !item.state.indoor && item.state.speed > 0.1, stride: 0,
      energy: 95, stress: 8, aggression: 10, moodTag: 'calm', delayMinutes: 0,
      activityLabel: item.state.activityLabel, panicSeconds: 0, panicDirX: 0, panicDirZ: 0, panicDisplaced: false,
    };
    syncAgentMoodFields(agent, item.memory);
    sim.active.set(item.id, agent);
    if (isVeh) {
      sim.activeVehicleIds.add(item.id);
      insertIntoGrid(spawnGrid, agent);
    }
  }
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
  users: readonly RoadUser[],
  vehicleGrid: VehicleSpatialGrid,
  pedGrid: PedestrianSpatialGrid,
  vehicleBoxes: readonly WalkerVehicleObstacle[],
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
    if (agent.inVehicle) stepWreckedCitizenVehicle(agent, dt, world);
    else {
      agent.speed = 0;
      agent.vx = 0;
      agent.vz = 0;
      agent.yawRate = 0;
      agent.braking = true;
    }
    agent.walking = false;
    agent.wreckAgeSeconds += dt;
    return;
  }

  const isReserved = sim.reservedIds.has(agent.id);

  if (isDrivingPhase(agent.phase) && agent.inVehicle) {
    const route = agent.routeId !== null ? sim.registry.routes[agent.routeId] : undefined;
    if (!route) return;
    const desiredSpeed = isReserved ? 0 : CITIZENS.cruiseSpeedMs * behavior.driveSpeedScale;
    const cornerLimit = computeRouteCornerSpeed(route, agent.routeS, agent.routeDirection, desiredSpeed);
    const obs = observeCitizenVehicle(agent, route, obstacles, sim.active, vehicleGrid, pedGrid, sim.crossings, elapsedSeconds, obsFeaturesScratch);
    const decision = evaluateCitizenDriverPolicy(agent, route, obs, desiredSpeed, cornerLimit, behavior.followGapMetres, CITIZEN_SIM.vehicleBrake, undefined, { users, world });

    agent.bypassOffset = stepBypassOffset(agent.bypassOffset, isReserved ? 0 : decision.wantBypass, dt);
    stepCitizenVehicleDrive(agent, route, desiredSpeed, CITIZEN_SIM.vehicleAccel, CITIZEN_SIM.vehicleBrake, dt, world, decision.emergencyStop, decision.cmd);

    if (!isReserved && decision.blocked && agent.speed < desiredSpeed * CITIZEN_SIM.blockedSpeedRatio) {
      agent.blockedSeconds += dt;
      if (decision.byPlayerOrDynamic || agent.blockedSeconds > 4) {
        const deltaGameMin = (dt * Math.max(1, timeScale)) / WORLD_CLOCK.minutesPerHour;
        const mem = getOrCreateMemory(sim, agent.id, totalMinutes);
        recordCitizenInterruption(
          mem,
          deltaGameMin,
          decision.byPlayerOrDynamic ? dt * 1.4 : dt * 0.4,
          decision.byPlayerOrDynamic ? dt * 1.2 : dt * 0.35,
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

    const reachedEnd = agent.routeDirection === 1 ? agent.routeS >= route.totalMetres - 2.5 : agent.routeS <= 2.5;
    if (reachedEnd && !isReserved) {
      if (agent.phase === 'driving-home' || agent.phase === 'driving-from-leisure') {
        agent.phase = 'pulling-in';
      } else if (agent.phase === 'driving-to-work') {
        agent.phase = 'parking-at-work';
      } else {
        agent.phase = 'parking-at-leisure';
      }
      agent.transitionProgress = 0;
      agent.activityLabel = phaseActivityLabel(agent.phase);
    }
    return;
  }

  if (isParkingManeuverPhase(agent.phase) && agent.inVehicle) {
    const basePlan = computeParkingManeuverCommand(agent.profile, agent.phase, agent, isReserved ? 0 : CITIZENS.drivewaySpeedMs, dt);
    const probeAgent = { ...agent, yaw: basePlan.checkYaw };
    const block = evaluateTrafficAhead(probeAgent, CITIZENS.drivewaySpeedMs, 5.5, CITIZEN_SIM.vehicleBrake, obstacles, sim.active, vehicleGrid);
    const targetSpeed = isReserved || block.blocked ? 0 : Math.min(CITIZENS.drivewaySpeedMs, block.speedLimit);
    const plan = computeParkingManeuverCommand(agent.profile, agent.phase, agent, targetSpeed, dt);

    if (!isReserved && (block.blocked || targetSpeed < CITIZENS.drivewaySpeedMs * 0.25)) {
      agent.blockedSeconds += dt;
      if (agent.blockedSeconds >= behavior.hornPatienceSeconds && agent.hornCooldown <= 0) {
        const aggressive = behavior.moodTag === 'aggressive' || behavior.hornTendency > 0.65;
        agent.hornCooldown = aggressive ? CITIZEN_SIM.hornCooldownAggressive : CITIZEN_SIM.hornCooldownBase;
        events.push({ kind: 'honk', citizenId: agent.id, x: agent.x, z: agent.z, aggressive });
      }
    } else {
      agent.blockedSeconds = Math.max(0, agent.blockedSeconds - dt * 1.5);
    }

    stepAckermannBody(agent, plan.cmd, CITIZEN_SIM.vehicleAccel, CITIZEN_SIM.vehicleBrake, CITIZENS.drivewaySpeedMs, dt, world, block.blocked && targetSpeed <= 0.05);
    if (!isReserved && !block.blocked) {
      agent.transitionProgress = plan.progress;
    }

    if (!isReserved && !block.blocked && plan.done) {
      completeManeuverPhase(
        agent,
        sim.registry,
        CITIZENS.walkSpeedMs * behavior.walkSpeedScale,
        sim.activeVehicleIds,
        phaseActivityLabel,
      );
      if (!agent.inVehicle) {
        agent.vx = 0;
        agent.vz = 0;
        agent.yawRate = 0;
        agent.steer = 0;
      }
    }
    return;
  }

  if (stepPanickingCitizen(world, agent, dt, vehicleBoxes, obstacles)) return;

  if (isWalkingTransitionPhase(agent.phase)) {
    const ep = walkEndpointsFor(agent.profile, agent.phase);
    const walkSpeed = CITIZENS.walkSpeedMs * behavior.walkSpeedScale;
    stepWalkTowardEndpoint(world, agent, ep.startX, ep.startZ, ep.endX, ep.endZ, walkSpeed, dt, ep.avoidBlocks, vehicleBoxes, obstacles);

    if (ep.doorId !== null) {
      const doorDist = M.hypot(agent.x - ep.doorX, agent.z - ep.doorZ);
      if (!agent.doorOpened && doorDist <= CITIZEN_SIM.doorOpenMetres) {
        agent.doorOpened = true;
        triggerDoor(world, agent.id, ep.doorId, agent.x, agent.z, true, events);
      } else if (agent.doorOpened && ep.outboundFromDoor && doorDist >= CITIZEN_SIM.doorCloseMetres) {
        agent.doorOpened = false;
        triggerDoor(world, agent.id, ep.doorId, agent.x, agent.z, false, events);
      }
    }

    if (agent.transitionProgress >= 1) {
      const doorAction = completeWalkPhase(agent, sim.activeVehicleIds, phaseActivityLabel);
      if (doorAction === 'open-work-door') {
        triggerDoor(world, agent.id, ep.doorId, agent.x, agent.z, true, events);
      } else if (doorAction === 'close-door') {
        triggerDoor(world, agent.id, ep.doorId, agent.x, agent.z, false, events);
      }
    }
    return;
  }

  agent.braking = false;
  if (agent.workDoorCloseTimer > 0) {
    agent.workDoorCloseTimer = Math.max(0, agent.workDoorCloseTimer - dt);
    if (agent.workDoorCloseTimer === 0) {
      triggerDoor(world, agent.id, agent.profile.workDoorId, agent.x, agent.z, false, events);
    }
  }

  const carStranded = memory && memory.carWreckedUntilMinute > totalMinutes;
  if (agent.phase === 'at-leisure' && !carStranded) {
    const walkSpeed = CITIZENS.walkSpeedMs * behavior.walkSpeedScale;
    if (!agent.panicDisplaced) {
      agent.transitionProgress = resolveStrollProgressStep(agent.transitionProgress, dt, agent.profile.leisureLoop.totalLength, walkSpeed);
    }
    const sample = sampleStrollLoop(agent.profile.leisureLoop, agent.transitionProgress);
    stepLeisureStroll(world, agent, sample, walkSpeed, dt, vehicleBoxes, obstacles);
  } else {
    agent.speed = 0;
    agent.walking = false;
  }

  const fresh = evaluateCitizen(sim.registry, agent.id, totalMinutes, memory);
  if (fresh.phase !== agent.phase) {
    const prevPhase = agent.phase;
    agent.phase = fresh.phase;
    agent.tripKind = fresh.tripKind;
    agent.inVehicle = fresh.inVehicle;
    agent.indoor = fresh.indoor;
    agent.routeId = fresh.routeId;
    agent.routeS = fresh.routeS;
    agent.routeDirection = fresh.routeDirection;
    agent.transitionProgress = fresh.progress;
    agent.activityLabel = fresh.activityLabel;
    agent.doorOpened = false;
    clearCitizenPanic(agent);
    if (isWalkingTransitionPhase(fresh.phase) || fresh.inVehicle) {
      agent.x = fresh.x;
      agent.z = fresh.z;
      agent.yaw = fresh.yaw;
      agent.speed = fresh.speed;
      agent.vx = M.sin(fresh.yaw) * fresh.speed;
      agent.vz = M.cos(fresh.yaw) * fresh.speed;
      agent.yawRate = 0;
      agent.steer = 0;
      agent.shoveTimer = 0;
      agent.walking = !fresh.inVehicle && !fresh.indoor;
    }
    if (prevPhase === 'at-work' && (fresh.phase === 'walking-to-lunch' || fresh.phase === 'walking-from-work')) {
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
    refreshParking(sim, observers, CITIZEN_SIM.despawnRadius);
  }

  const vehicleGrid = buildVehicleSpatialGrid(sim.active);
  const pedGrid = buildPedestrianSpatialGrid(sim.active);
  const lookup = indexTraffic([...obstacles, ...citizenUsers(sim.active.values()), ...stationaryUsers(sim.parked, sim.activeVehicleIds)]);
  const vehicleBoxes: WalkerVehicleObstacle[] = [];
  buildVehicleBoxesFromAgents(sim.active, vehicleBoxes);
  const toDemote: number[] = [];
  for (const agent of sim.active.values()) {
    const users = agent.inVehicle ? lookup(agent.x, agent.z, TRAFFIC_PLAN.range) : obstacles;
    const hazards = agent.inVehicle ? users.filter(b => b.id === undefined || (b.parked && b.id !== agent.id)) : obstacles;
    stepActiveAgent(sim, world, agent, totalMinutes, elapsedSeconds, dt, timeScale, hazards, users, vehicleGrid, pedGrid, vehicleBoxes, events);
    if (agent.wrecked && agent.wreckAgeSeconds >= CITIZEN_TRAFFIC.wreckRoadClearSeconds) {
      toDemote.push(agent.id);
      continue;
    }
    const dist = minObserverDistance(agent.x, agent.z, observers);
    const limit = agent.indoor ? CITIZEN_SIM.indoorDespawnRadius : CITIZEN_SIM.despawnRadius;
    if (dist > limit) {
      agent.unobservedSeconds += dt;
      if (agent.unobservedSeconds >= CITIZEN_SIM.despawnGraceSeconds) toDemote.push(agent.id);
    } else {
      agent.unobservedSeconds = 0;
    }
  }
  resolveCitizenToCitizenContacts(sim.active, buildVehicleSpatialGrid(sim.active));

  for (const id of toDemote) {
    const agent = sim.active.get(id);
    if (!agent) continue;
    if (agent.workDoorCloseTimer > 0) {
      agent.workDoorCloseTimer = 0;
      triggerDoor(world, agent.id, agent.profile.workDoorId, agent.x, agent.z, false, events);
    }
    const mem = sim.memories.get(id);
    if (mem) {
      if (agent.wrecked && agent.wreckAgeSeconds >= CITIZEN_TRAFFIC.wreckRoadClearSeconds) {
        mem.wreckX = null;
        mem.wreckZ = null;
      }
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

export function setCitizenReserved(sim: CitizenSim, citizenId: number, reserved: boolean): void {
  if (reserved) sim.reservedIds.add(citizenId);
  else sim.reservedIds.delete(citizenId);
}

export function markCitizenHijacked(sim: CitizenSim, citizenId: number, totalMinutes: number = sim.lastTotalMinutes, recordInterruption = true): void {
  if (recordInterruption) interruptCitizen(sim, citizenId, 45, 35, 40, totalMinutes, true);
  sim.hijackedIds.add(citizenId); sim.reservedIds.delete(citizenId);
  sim.active.delete(citizenId); sim.activeVehicleIds.delete(citizenId);
}
export function releaseHijackedCitizen(sim: CitizenSim, citizenId: number): void {
  sim.hijackedIds.delete(citizenId); sim.reservedIds.delete(citizenId);
}
export function clearHijackedCitizens(sim: CitizenSim): void {
  sim.hijackedIds.clear(); sim.reservedIds.clear();
}

export function applyCitizenVehicleImpulse(
  sim: CitizenSim,
  citizenId: number,
  dvx: number,
  dvz: number,
  dyawRate: number,
  pushX = 0,
  pushZ = 0,
): boolean {
  const agent = sim.active.get(citizenId);
  if (!agent || !agent.inVehicle) return false;
  applyCitizenImpulseToBody(agent, dvx, dvz, dyawRate, pushX, pushZ);
  return true;
}

export function damageCitizenVehicle(
  sim: CitizenSim,
  citizenId: number,
  damage: number,
  totalMinutes: number = sim.lastTotalMinutes,
  impact?: { readonly delayMinutes: number; readonly stressHit: number; readonly aggressionHit: number },
): { readonly destroyed: boolean; readonly x: number; readonly z: number } | null {
  const agent = sim.active.get(citizenId);
  if (!agent || !agent.inVehicle) return null;
  const prev = agent.integrity;
  agent.integrity = Math.max(0, prev - Math.max(0, damage));
  agent.vx *= 0.6;
  agent.vz *= 0.6;
  agent.speed *= 0.6;
  agent.braking = true;
  const destroyed = prev > 0 && agent.integrity <= 0;
  const mem = getOrCreateMemory(sim, citizenId, totalMinutes);
  recordCitizenInterruption(
    mem,
    destroyed ? 95 : (impact?.delayMinutes ?? 12),
    destroyed ? 40 : (impact?.stressHit ?? 18),
    destroyed ? 45 : (impact?.aggressionHit ?? 20),
    totalMinutes,
    true,
  );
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
  const near: { readonly agent: MaterializedCitizen; readonly distSq: number }[] = [];
  for (const agent of sim.active.values()) {
    const dx = agent.x - observerX;
    const dz = agent.z - observerZ;
    const distSq = dx * dx + dz * dz;
    if (distSq > r2) continue;
    near.push({ agent, distSq });
  }
  near.sort((a, b) => a.distSq - b.distSq);
  const limit = Math.min(near.length, CITIZEN_SYNC.maxSnapCount);
  const out: EncodedCitizenTuple[] = [];
  for (let i = 0; i < limit; i++) {
    const entry = near[i];
    if (!entry) continue;
    const agent = entry.agent;
    out.push(encodeCitizenTuple({
      id: agent.id, phase: agent.phase, x: agent.x, z: agent.z, yaw: agent.yaw, speed: agent.speed,
      paint: agent.profile.paint, moodTag: agent.moodTag, energy: agent.energy, stress: agent.stress,
      aggression: agent.aggression, inVehicle: agent.inVehicle, braking: agent.braking, wrecked: agent.wrecked,
      walking: agent.walking, delayMinutes: agent.delayMinutes,
      vx: agent.vx, vz: agent.vz, steer: agent.steer, yawRate: agent.yawRate,
    }));
  }
  return out;
}
