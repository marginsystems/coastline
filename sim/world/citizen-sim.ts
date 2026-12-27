import { stepIndoorLife } from './indoor-life.ts';
import { stepConversation } from './citizen-interaction.ts';
import { DIRECT, directBlocked, directDrive } from './direct-driver.ts';
import { DIRECT_WEIGHTS } from './direct-weights.ts';
import { trafficPolicy } from './traffic-network.ts';
import { localMotion, type CitizenMotion } from './citizen-motion.ts';
import { crowdOf, type Crowd } from './citizen-space.ts';
import { junctionStops } from './traffic-junction.ts';
import { motionBlocked, yieldToParking } from './traffic-clearance.ts';
import { M } from '../dmath.ts';
import { advanceCitizenMood, createBaselineMood, isBaselineMemory, moodBehaviorOf, recordCitizenInterruption } from './citizen-mood.ts';
import { refreshParking, splitTraffic, stationaryUsers } from './traffic-occupancy.ts';
import { citizenUsers, indexTraffic, TRAFFIC_PLAN, type RoadUser } from './road-users.ts';
import { sampleStrollLoop } from './citizen-parking.ts';
import {
  carLocationForPhase,
  completeManeuverPhase,
  completeWalkPhase,
  isParkingManeuverPhase,
  isWalkingTransitionPhase,
  resolveStrollProgressStep,
  arrivalOf,
  walkEndpointsFor,
} from './citizen-steps.ts';
import { CITIZENS, evaluateCitizen, isHomeLotCarParked, type CitizenPhaseKind, type ObserverPoint } from './citizens.ts';
import { CITIZEN_SYNC, encodeCitizenTuple, phaseActivityLabel, type EncodedCitizenTuple } from './citizen-sync.ts';
import { openDoorDirectional, setDoorOpen } from './doors.ts';
import {
  computeRouteDriveCommand, dampDamagedCar, applyCitizenImpulseToBody, computeRouteCornerSpeed, resolveCitizenToCitizenContacts,
  stepWreckedCitizenVehicle,
} from './citizen-drive.ts';
import { computeParkingManeuverCommand, waitsToLeave, waysOut } from './citizen-maneuver.ts';
import {
  buildPedestrianSpatialGrid,
  CITIZEN_OBS_SIZE,
  observeCitizenVehicle,
  type PedestrianSpatialGrid,
} from './citizen-sensors.ts';
import { evaluateCitizenDriverPolicy } from './citizen-driver-policy.ts';
import {
  buildVehicleSpatialGrid, CITIZEN_TRAFFIC, wrecksToClear,
  type StandingWreck, type VehicleSpatialGrid,
} from './citizen-traffic.ts';
import { buildVehicleBoxesFromAgents, type WalkerVehicleObstacle } from './citizen-walk-nav.ts';
import { WORLD_CLOCK } from './world-clock.ts';
import type { World } from './world.ts';
import { planRoutes } from './citizen-route.ts';
import { clearCitizenPanic, standClear, walkerStart } from './citizen-panic.ts';
import { minObserverDistance, isDrivingPhase, promoteNearby } from './citizen-spawn.ts';
import {
  CITIZEN_SIM, getOrCreateMemory, syncAgentMoodFields, type CitizenObstacle, type CitizenSim, type CitizenSimEvent, type MaterializedCitizen,
} from './citizen-state.ts';
export {
  CITIZEN_SIM, createCitizenSim, createCitizenSimFromRegistry,
  type CitizenObstacle, type CitizenSim, type CitizenSimEvent, type MaterializedCitizen,
} from './citizen-state.ts';
export { decodeCitizenSnapshot, type DecodedCitizenSnap, type EncodedCitizenTuple } from './citizen-sync.ts';
export { panicCitizensNear } from './citizen-panic.ts';

const obsFeaturesScratch = new Float32Array(CITIZEN_OBS_SIZE);

function isEveningCommutePhase(phase: CitizenPhaseKind): boolean {
  return phase === 'driving-home' || phase === 'pulling-in' || phase === 'walking-home';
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
  junctionStop: boolean,
  vehicleGrid: VehicleSpatialGrid,
  pedGrid: PedestrianSpatialGrid,
  vehicleBoxes: readonly WalkerVehicleObstacle[],
  crowd: Crowd,
  events: CitizenSimEvent[],
  motion: CitizenMotion,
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

  if (stepConversation(agent, dt) || (agent.defending && agent.phase === 'at-home')) return;
  const isReserved = sim.reservedIds.has(agent.id);

  if (isDrivingPhase(agent.phase) && agent.inVehicle) {
    const route = agent.routeId !== null ? sim.registry.routes[agent.routeId] : undefined;
    if (!route) return;
    const desiredSpeed = isReserved ? 0 : CITIZENS.cruiseSpeedMs * behavior.driveSpeedScale;
    const direct = sim.lab?.direct;
    const obs = observeCitizenVehicle(agent, route, obstacles, sim.active, vehicleGrid, pedGrid, sim.crossings, elapsedSeconds, obsFeaturesScratch);
    const decision = direct ? {
      cmd: isReserved ? { steer: 0, throttle: 0, brake: 1, gear: 1 as const }
        : directDrive(DIRECT_WEIGHTS, agent, route, users, obs.redLightStop),
      emergencyStop: isReserved, blocked: directBlocked(agent, users), byPlayerOrDynamic: obs.byPlayerOrDynamic,
      paceLimit: desiredSpeed, wantBypass: 0,
    } : evaluateCitizenDriverPolicy(agent, route, obs, desiredSpeed, computeRouteCornerSpeed(route, agent.routeS, agent.routeDirection, desiredSpeed), behavior.followGapMetres, CITIZEN_SIM.vehicleBrake, undefined, { users, world, lab: sim.lab, driver: agent });

    if (direct && !isReserved) sim.lab?.commands.set(agent.id, decision.cmd);
    const yielding = !direct && (junctionStop || yieldToParking(agent, users, sim.active));
    let planned = yielding ? { ...decision, cmd: { ...decision.cmd, throttle: 0, brake: 1 }, emergencyStop: true } : decision;
    if (!sim.lab && !yielding && !isReserved && !agent.pass && !obs.redLightStop &&
      obs.pedHazardGap > CITIZEN_SIM.creepPedGap && decision.cmd.throttle === 0 &&
      trafficPolicy.restart(agent.blockedSeconds, agent.speed, obs.leadSignedSide, obs.byPlayerOrDynamic)) {
      const max = CITIZENS.cruiseSpeedMs * 1.4;
      const creep = computeRouteDriveCommand(agent, route, CITIZEN_SIM.creepSpeed, max);
      if (!motionBlocked(agent, creep, users, max)) {
        planned = { ...decision, cmd: creep, emergencyStop: false };
      }
    }

    motion.drive({ agent, world, dt, route, observation: obs, lab: direct || yielding ? undefined : sim.lab,
      plan: { kind: 'route', desiredSpeed, reserved: isReserved, decision: planned } });

    if (!isReserved && !yielding && decision.blocked && agent.speed < (direct ? DIRECT.slow : desiredSpeed * CITIZEN_SIM.blockedSpeedRatio)) {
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
        agent.hornCooldown = agent.blockedSeconds > CITIZEN_SIM.longWaitSeconds ? CITIZEN_SIM.repeatHornInterval
          : aggressive ? CITIZEN_SIM.hornCooldownAggressive : CITIZEN_SIM.hornCooldownBase;
        events.push({ kind: 'honk', citizenId: agent.id, x: agent.x, z: agent.z, aggressive });
      }
    } else {
      agent.blockedSeconds = Math.max(0, agent.blockedSeconds - dt * (direct ? DIRECT.recovery : 1.5));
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
    const waiting = waitsToLeave(agent, sim.active.values());
    const free = isReserved || waiting ? undefined : waysOut(basePlan, agent).find(({ cmd }) => !motionBlocked(agent, cmd, users));
    const blocked = !free;
    const plan = free ?? computeParkingManeuverCommand(agent.profile, agent.phase, agent, 0, dt);

    if (!isReserved && !waiting && blocked) {
      agent.blockedSeconds += dt;
      if (agent.blockedSeconds >= behavior.hornPatienceSeconds && agent.hornCooldown <= 0) {
        const aggressive = behavior.moodTag === 'aggressive' || behavior.hornTendency > 0.65;
        agent.hornCooldown = agent.blockedSeconds > CITIZEN_SIM.longWaitSeconds ? CITIZEN_SIM.repeatHornInterval
          : aggressive ? CITIZEN_SIM.hornCooldownAggressive : CITIZEN_SIM.hornCooldownBase;
        events.push({ kind: 'honk', citizenId: agent.id, x: agent.x, z: agent.z, aggressive });
      }
    } else {
      agent.blockedSeconds = Math.max(0, agent.blockedSeconds - dt * 1.5);
    }

    motion.drive({ agent, world, dt, plan: { kind: 'parking', command: plan.cmd, emergencyStop: blocked } });
    if (!blocked) {
      agent.transitionProgress = plan.progress;
    }

    if (!blocked && plan.done) {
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

  const foot = { agent, world, dt, vehicles: vehicleBoxes, obstacles, crowd };
  if (motion.panic(foot)) return;

  if (isWalkingTransitionPhase(agent.phase)) {
    const ep = walkEndpointsFor(agent.profile, agent.phase, agent.setOff);
    const walkSpeed = CITIZENS.walkSpeedMs * behavior.walkSpeedScale;
    motion.walk({ ...foot, plan: { kind: 'walk', endpoint: ep, speed: walkSpeed } });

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
  if (agent.phase === 'at-home' || agent.phase === 'at-work') {
    stepIndoorLife(world, sim.active, agent, dt);
  } else if (agent.phase === 'at-leisure' && !carStranded) {
    const walkSpeed = CITIZENS.walkSpeedMs * behavior.walkSpeedScale;
    if (!agent.panicDisplaced) {
      agent.transitionProgress = resolveStrollProgressStep(agent.transitionProgress, dt, agent.profile.leisureLoop.totalLength, walkSpeed);
    }
    const sample = sampleStrollLoop(agent.profile.leisureLoop, agent.transitionProgress);
    motion.walk({ ...foot, plan: { kind: 'stroll', target: sample, speed: walkSpeed } });
  } else {
    agent.speed = 0;
    agent.walking = false;
  }

  if (agent.profile.outing) return;
  const fresh = evaluateCitizen(sim.registry, agent.id, totalMinutes, memory);
  if (fresh.phase !== agent.phase && arrivalOf(fresh.phase) !== agent.phase) {
    const prevPhase = agent.phase;
    agent.routine = undefined;
    agent.action = undefined;
    agent.phase = fresh.phase;
    agent.tripKind = fresh.tripKind;
    agent.inVehicle = fresh.inVehicle;
    if (agent.inVehicle) sim.activeVehicleIds.add(agent.id);
    else sim.activeVehicleIds.delete(agent.id);
    agent.indoor = fresh.indoor;
    agent.routeId = fresh.routeId;
    agent.routeS = fresh.routeS;
    agent.routeDirection = fresh.routeDirection;
    agent.transitionProgress = fresh.progress;
    agent.activityLabel = fresh.activityLabel;
    agent.doorOpened = false;
    clearCitizenPanic(agent);
    if (isWalkingTransitionPhase(fresh.phase) || fresh.inVehicle) {
      const setsOff = !fresh.inVehicle && (prevPhase === 'at-lunch' || prevPhase === 'at-leisure');
      agent.setOff = setsOff && prevPhase === 'at-leisure' ? { x: Math.round(agent.x), z: Math.round(agent.z) } : undefined;
      const spot = setsOff ? agent : fresh.inVehicle ? fresh : walkerStart(world, agent.profile, fresh) ?? standClear(world, fresh.x, fresh.z);
      agent.x = spot.x;
      agent.z = spot.z;
      if (!setsOff) agent.yaw = fresh.yaw;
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
  motion: CitizenMotion = localMotion,
  contacts: typeof resolveCitizenToCitizenContacts = resolveCitizenToCitizenContacts,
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

  planRoutes(world);
  sim.promoteAccumulator += dt;
  if (sim.promoteAccumulator >= CITIZEN_SIM.promoteIntervalSeconds) {
    sim.promoteAccumulator = 0;
    promoteNearby(sim, world, totalMinutes, observers, obstacles);
    sim.promotedMinutes = totalMinutes;
    sim.promotedObservers = observers.map(({ x, z }) => ({ x, z }));
    refreshParking(sim, observers, CITIZEN_SIM.despawnRadius);
  }

  const { moving, waiting } = splitTraffic(sim.active);
  const vehicleGrid = buildVehicleSpatialGrid(moving);
  const pedGrid = buildPedestrianSpatialGrid(sim.active);
  const lookup = indexTraffic([...obstacles, ...citizenUsers(moving.values()), ...stationaryUsers(sim.parked, sim.activeVehicleIds), ...waiting]);
  const vehicleBoxes: WalkerVehicleObstacle[] = [];
  buildVehicleBoxesFromAgents(moving, vehicleBoxes);
  const crowd = crowdOf(sim.active.values());
  sim.lab?.commands.clear();
  const stops = sim.lab?.direct ? new Set<number>() : junctionStops(world, sim.active.values());
  const toDemote: number[] = [];
  const oldWrecks: StandingWreck[] = [];
  let standing = 0;
  const starts = new Map<number, { x: number; z: number }>();
  for (const agent of sim.active.values()) {
    if (agent.inVehicle) starts.set(agent.id, { x: agent.x, z: agent.z });
    motion.beginAgent?.(agent.id);
    const users = agent.inVehicle ? lookup(agent.x, agent.z, TRAFFIC_PLAN.range) : obstacles;
    const hazards = agent.inVehicle ? users.filter(b => b.id === undefined || (b.parked && b.id !== agent.id)) : obstacles;
    stepActiveAgent(sim, world, agent, totalMinutes, elapsedSeconds, dt, timeScale, hazards, users, stops.has(agent.id), vehicleGrid, pedGrid, vehicleBoxes, crowd, events, motion);
    motion.endAgent?.(agent.id);
    const dist = minObserverDistance(agent.x, agent.z, observers);
    if (agent.wrecked) {
      standing++;
      if (agent.wreckAgeSeconds >= CITIZEN_TRAFFIC.wreckRoadClearSeconds) {
        oldWrecks.push({ id: agent.id, metres: dist });
        continue;
      }
    }
    const limit = agent.indoor ? CITIZEN_SIM.indoorDespawnRadius : CITIZEN_SIM.despawnRadius;
    if (dist > limit) {
      agent.unobservedSeconds += dt;
      if (agent.unobservedSeconds >= CITIZEN_SIM.despawnGraceSeconds) toDemote.push(agent.id);
    } else {
      agent.unobservedSeconds = 0;
    }
  }
  toDemote.push(...wrecksToClear(oldWrecks, standing));
  contacts(sim.active, starts, dt);
  if (!sim.lab?.direct) sim.lab?.observe(sim, obstacles.find(user => user.labPlayer), dt);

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
  dampDamagedCar(agent);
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
  const ownerId = sim.registry.homePrimaryByLot.get(homeLotIndex), owner = ownerId === undefined ? undefined : sim.active.get(ownerId);
  if (ownerId !== undefined && sim.deceased.has(ownerId)) return sim.deceased.get(ownerId) === 'home';
  if (owner && (sim.memories.get(owner.id)?.carWreckedUntilMinute ?? 0) <= totalMinutes) {
    return carLocationForPhase(owner.phase, owner.inVehicle, owner.wrecked) === 'home';
  }
  return isHomeLotCarParked(sim.registry, homeLotIndex, totalMinutes, sim.activeVehicleIds, sim.memories);
}

export function encodeCitizenSnapshots(
  sim: CitizenSim,
  observerX: number,
  observerZ: number,
  radius: number = CITIZEN_SIM.despawnRadius,
): EncodedCitizenTuple[] {
  const r2 = radius * radius;
  const near: { readonly agent: MaterializedCitizen; readonly rank: number }[] = [];
  for (const agent of sim.active.values()) {
    const dx = agent.x - observerX;
    const dz = agent.z - observerZ;
    const distSq = dx * dx + dz * dz;
    if (distSq > r2) continue;
    near.push({ agent, rank: agent.inVehicle ? distSq : distSq * CITIZEN_SYNC.footWeight });
  }
  near.sort((a, b) => a.rank - b.rank);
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
