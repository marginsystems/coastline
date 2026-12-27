import type { IndoorRoutine } from './indoor-life.ts';
import type { CitizenInteraction } from './citizen-interaction.ts';
import type { Pass } from './traffic-maneuver.ts';
import { createBaselineMood, createCitizenMemory, moodBehaviorOf, type CitizenMemory, type CitizenMoodTag } from './citizen-mood.ts';
import type { RoadUser } from './road-users.ts';
import {
  buildCitizenWorld, CITIZENS, type CitizenCarLocation, type CitizenPhaseKind, type CitizenProfile, type CitizenRegistry, type ObserverPoint, type CitizenTripKind,
} from './citizens.ts';
import { townCrossings, type Crossing } from './town.ts';
import { WORLD_CLOCK } from './world-clock.ts';
import type { StrollWaypoint } from './citizen-parking.ts';
import type { TurnState } from './citizen-turn.ts';
import type { World } from './world.ts';

export const CITIZEN_SIM = {
  spawnRadius: 205,
  despawnRadius: 255,
  despawnGraceSeconds: 14,
  indoorSpawnRadius: 48,
  indoorDespawnRadius: 64,
  promoteIntervalSeconds: 0.25,
  minSpawnClearance: 14,
  minVehicleSpawnGap: 18,
  departureWindowMinutes: 2,
  sightMetres: 160,
  vehicleAccel: 4.2,
  vehicleBrake: 8.5,
  signalStopMetres: 14,
  doorOpenMetres: 2.3,
  doorCloseMetres: 3.4,
  vehicleMaxHp: 140,
  hornCooldownBase: 6,
  longWaitSeconds: 12,
  repeatHornInterval: 18,
  creepSpeed: 1.4,
  creepPedGap: 6,
  hornCooldownAggressive: 3.5,
  blockedSpeedRatio: 0.25,
  wreckRepairMinutes: 1440,
} as const;

export type CitizenObstacle = RoadUser;

export interface MaterializedCitizen extends CitizenInteraction {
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
  setOff?: StrollWaypoint;
  doorOpened: boolean;
  workDoorCloseTimer: number;
  blockedSeconds: number;
  pass?: Pass;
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
  turn?: TurnState;
  routine?: IndoorRoutine;
}

export type CitizenSimEvent =
  | { readonly kind: 'honk'; readonly citizenId: number; readonly x: number; readonly z: number; readonly aggressive: boolean }
  | { readonly kind: 'door'; readonly citizenId: number; readonly doorId: number; readonly open: boolean }
  | { readonly kind: 'wreck'; readonly citizenId: number; readonly x: number; readonly z: number };

export interface CitizenSim {
  lab?: import('./driving-lab.ts').DrivingLab;
  readonly registry: CitizenRegistry;
  readonly crossings: readonly Crossing[];
  readonly memories: Map<number, CitizenMemory>;
  readonly active: Map<number, MaterializedCitizen>;
  readonly parked: RoadUser[];
  readonly activeVehicleIds: Set<number>;
  readonly deceased: Map<number, CitizenCarLocation>;
  readonly hijackedIds: Set<number>;
  readonly reservedIds: Set<number>;
  promoteAccumulator: number;
  lastTotalMinutes: number;
  promotedMinutes: number;
  promotedObservers: readonly ObserverPoint[] | null;
}

export function createCitizenSimFromRegistry(
  registry: CitizenRegistry,
  crossings: readonly Crossing[],
): CitizenSim {
  return {
    registry, crossings, parked: [], memories: new Map(), active: new Map(), activeVehicleIds: new Set(),
    deceased: new Map(), hijackedIds: new Set(), reservedIds: new Set(),
    promoteAccumulator: CITIZEN_SIM.promoteIntervalSeconds, lastTotalMinutes: WORLD_CLOCK.defaultStartMinutes,
    promotedMinutes: WORLD_CLOCK.defaultStartMinutes,
    promotedObservers: null,
  };
}

export function createCitizenSim(world: World, seed: number = CITIZENS.seed): CitizenSim {
  return createCitizenSimFromRegistry(buildCitizenWorld(world, seed), townCrossings(world));
}

export function getOrCreateMemory(sim: CitizenSim, citizenId: number, totalMinutes: number): CitizenMemory {
  let mem = sim.memories.get(citizenId);
  if (!mem) {
    mem = createCitizenMemory(totalMinutes);
    sim.memories.set(citizenId, mem);
  }
  return mem;
}

export function syncAgentMoodFields(agent: MaterializedCitizen, memory: Readonly<CitizenMemory> | undefined): void {
  const mood = memory ?? createBaselineMood();
  const behavior = moodBehaviorOf(mood);
  agent.energy = mood.energy;
  agent.stress = mood.stress;
  agent.aggression = mood.aggression;
  agent.moodTag = behavior.moodTag;
  agent.delayMinutes = memory ? memory.delayMinutes : 0;
}
