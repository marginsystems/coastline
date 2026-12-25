import { M } from '../dmath.ts';
import { clamp } from '../math.ts';
import { advanceCitizenMood, isBaselineMemory, type CitizenMemory } from './citizen-mood.ts';
import { walkerStart } from './citizen-panic.ts';
import { isParkingManeuverPhase, isWalkingTransitionPhase } from './citizen-steps.ts';
import { evaluateCitizen, queryNearbyCitizenCandidates, sampleRoutePose, type CitizenPhaseKind, type CitizenProfile, type ObserverPoint } from './citizens.ts';
import { buildVehicleSpatialGrid, CITIZEN_TRAFFIC, type VehicleSpatialGrid } from './citizen-traffic.ts';
import { CITIZEN_SIM, syncAgentMoodFields, type CitizenObstacle, type CitizenSim, type MaterializedCitizen } from './citizen-state.ts';
import type { World } from './world.ts';

export function minObserverDistance(x: number, z: number, observers: readonly ObserverPoint[]): number {
  let best = Number.POSITIVE_INFINITY;
  for (const obs of observers) {
    const d = M.hypot(x - obs.x, z - obs.z);
    if (d < best) best = d;
  }
  return best;
}

export function isDrivingPhase(phase: CitizenPhaseKind): boolean {
  return (
    phase === 'driving-to-work' ||
    phase === 'driving-home' ||
    phase === 'driving-leisure' ||
    phase === 'driving-from-leisure'
  );
}

function priorityOfPhase(phase: CitizenPhaseKind): number {
  if (isParkingManeuverPhase(phase) || isWalkingTransitionPhase(phase)) return 3;
  if (isDrivingPhase(phase)) return 2;
  if (phase === 'at-leisure' || phase === 'at-lunch') return 1;
  return 0;
}

function vehicleWithin(vehicleGrid: VehicleSpatialGrid, x: number, z: number, metres: number): boolean {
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
        if (ddx * ddx + ddz * ddz < metres * metres) return true;
      }
    }
  }
  return false;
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
  return !vehicleWithin(vehicleGrid, x, z, CITIZEN_SIM.minVehicleSpawnGap);
}

interface Departure {
  readonly phase: CitizenPhaseKind;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}

function departureOf(sim: CitizenSim, profile: CitizenProfile, memory: CitizenMemory | undefined, totalMinutes: number): Departure | null {
  const since = totalMinutes - sim.promotedMinutes;
  if (since < 0 || since > CITIZEN_SIM.departureWindowMinutes) return null;
  const { carLocation } = evaluateCitizen(sim.registry, profile.id, sim.promotedMinutes, memory);
  if (carLocation === 'home') return { phase: 'backing-out', x: profile.homeDrive.x, z: profile.homeDrive.z, yaw: profile.homeDrive.yaw };
  if (carLocation !== 'work-park' && carLocation !== 'leisure-park') return null;
  const { x, z, yaw } = carLocation === 'work-park' ? profile.workPark : profile.leisurePark;
  return { phase: carLocation === 'work-park' ? 'leaving-work-parking' : 'leaving-leisure-parking', x, z, yaw };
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

export function promoteNearby(
  sim: CitizenSim,
  world: World,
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
    readonly departure: Departure | null;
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
    const departure = state.inVehicle ? departureOf(sim, profile, currentMem, totalMinutes) : null;
    const { x, z } = departure ?? state;
    const dist = minObserverDistance(x, z, observers);
    const maxDist = state.indoor ? CITIZEN_SIM.indoorSpawnRadius : CITIZEN_SIM.spawnRadius;
    if (dist > maxDist) continue;
    scored.push({ id, priority: priorityOfPhase(state.phase), dist, state, departure, memory: currentMem });
  }

  scored.sort((a, b) => (b.priority !== a.priority ? b.priority - a.priority : a.dist - b.dist));

  const spawnGrid = buildVehicleSpatialGrid(sim.active) as Map<number, MaterializedCitizen[]>;
  const clockJumped = Math.abs(totalMinutes - sim.promotedMinutes) > CITIZEN_SIM.departureWindowMinutes;
  const isFree = (x: number, z: number): boolean => hasSpawnClearance(x, z, observers, obstacles, spawnGrid)
    && (clockJumped || [observers, sim.promotedObservers].some((seen) => minObserverDistance(x, z, seen) >= CITIZEN_SIM.sightMetres));

  for (const item of scored) {
    const isVeh = item.state.inVehicle;
    const profile = sim.registry.citizens[item.id];
    if (!profile) continue;

    let spawnX = item.state.x;
    let spawnZ = item.state.z;
    let spawnYaw = item.state.yaw;
    let spawnS = item.state.routeS;

    const departure = item.departure && !vehicleWithin(spawnGrid, item.departure.x, item.departure.z, CITIZEN_SIM.departureGapMetres) ? item.departure : null;
    const phase = departure?.phase ?? item.state.phase;
    const speed = departure ? 0 : item.state.speed;
    if (departure) {
      ({ x: spawnX, z: spawnZ, yaw: spawnYaw } = departure);
    } else if (isVeh) {
      if (!isFree(spawnX, spawnZ)) {
        const route = item.state.routeId !== null ? sim.registry.routes[item.state.routeId] : undefined;
        let resolved = false;
        if (route && isDrivingPhase(item.state.phase)) {
          for (const back of [16, 32, 48, 64]) {
            const shiftedS = clamp(item.state.routeS - back * item.state.routeDirection, 0, route.totalMetres);
            const pose = sampleRoutePose(route, shiftedS, item.state.routeDirection);
            if (isFree(pose.x, pose.z)) {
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
    } else if (!item.state.indoor) {
      const start = walkerStart(world, profile, item.state);
      if (!start) continue;
      ({ x: spawnX, z: spawnZ } = start);
    }

    const agent: MaterializedCitizen = {
      id: item.id, profile, phase, tripKind: item.state.tripKind,
      x: spawnX, z: spawnZ, yaw: spawnYaw,
      vx: M.sin(spawnYaw) * speed, vz: M.cos(spawnYaw) * speed,
      speed, yawRate: 0, steer: 0, longAccel: 0, latAccel: 0, shoveTimer: 0,
      inVehicle: isVeh, indoor: item.state.indoor, braking: false, wrecked: false,
      integrity: CITIZEN_SIM.vehicleMaxHp, routeId: item.state.routeId, routeS: spawnS,
      routeDirection: item.state.routeDirection, transitionProgress: departure ? 0 : item.state.progress,
      doorOpened: false, workDoorCloseTimer: 0, blockedSeconds: 0, bypassOffset: 0, wreckAgeSeconds: 0, hornCooldown: 0, unobservedSeconds: 0,
      walking: !isVeh && !item.state.indoor && speed > 0.1, stride: 0,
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
