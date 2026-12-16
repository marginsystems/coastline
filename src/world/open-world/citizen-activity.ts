import * as THREE from 'three';
import {
  computeCitizenCrashDamage,
  type CitizenVehicleCollider,
} from '../../../sim/citizen-contacts.ts';
import { rayHitsVehicleOBB } from '../../../sim/combat.ts';
import { IMPACT_RULES } from '../../../sim/vehicle-impacts.ts';
import { overlapsVehicleHeight } from '../../../sim/vehicle-surfaces.ts';
import type { Vec3 } from '../../../sim/vec.ts';
import {
  CITIZEN_SIM,
  createCitizenSim,
  damageCitizenVehicle,
  interruptCitizen,
  isDrivewayCarVisible,
  stepCitizens,
  type CitizenObstacle,
  type CitizenSim,
  type CitizenSimEvent,
} from '../../../sim/world/citizen-sim.ts';
import { isIndoorPhase } from '../../../sim/world/citizen-schedule.ts';
import {
  collectParkedDestinationCars,
  type ParkedDestinationCar,
  type PhaseCarHint,
} from '../../../sim/world/citizen-steps.ts';
import type { CitizenPhaseKind } from '../../../sim/world/citizens.ts';
import {
  decodeCitizenSnapshot,
} from '../../../sim/world/citizen-sync.ts';
import type { CitizenMoodTag } from '../../../sim/world/citizen-mood.ts';
import { VEHICLES } from '../../../sim/world/vehicle-contact.ts';
import { WORLD_CLOCK } from '../../../sim/world/world-clock.ts';
import { beachHeightAt, surfaceAt, type World } from '../../../sim/world/world.ts';
import { whenBootSettled } from '../../boot-gate.ts';
import type { OfferExhaust } from '../../fx/near-exhaust.ts';
import { CLOCK_HUD, type NearbyCitizenHudInfo } from '../../hud/clock-hud.ts';
import {
  spawnEvictedCitizenDriver,
  stepEvictedCitizenDrivers,
  stepRemoteCitizenRenders,
  upsertRemoteCitizenRender,
  type EvictedCitizenDriver,
  type EvictedDriverConfig,
  type RemoteCitizenRender,
} from './citizen-remote-views.ts';
import type { CoastalPose, CoastalVisitor } from './coastal-people.ts';
import { loadFleetView, type FleetCar, type FleetView } from './fleet-view.ts';
import type { FootHitCandidate, TrafficFootHit } from './town-activity.ts';

export const CITIZEN_VIEW = {
  bodyModel: 'models/traffic/sedan.glb',
  capacity: 260,
  driverReach: 135,
  walkerReach: 165,
  indoorRenderReach: 52,
  parkedCarReach: 195,
  parkedColliderReach: 75,
  remoteBlendRate: 11,
  remoteSnapDistSq: 400,
  remoteStaleSeconds: 3.5,
  drivewayRefreshSeconds: 1.5,
  bumpDistanceMetres: 4.2,
  bumpCooldownSeconds: 1.0,
  evictedKerbSide: -1.65,
  evictedStepBack: -0.35,
  evictedPauseSeconds: 0.7,
  evictedWalkSpeed: 1.38,
  evictedWalkSeconds: 14,
  evictedLifetimeSeconds: 24,
} as const;

export interface CitizenTrafficCar {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly speed: number;
  readonly wrecked: boolean;
}

export interface CitizenInterruptReport {
  readonly citizenId: number;
  readonly delayMinutes: number;
  readonly stressHit: number;
  readonly aggressionHit: number;
  readonly damage: number;
}

export interface CitizenActivity {
  readonly group: THREE.Group;
  readonly sim: CitizenSim;
  readonly activeCount: number;
  setOnline(online: boolean): void;
  setDaylight(day: number): void;
  applyServerSnapshot(minute: number, tuples: readonly (readonly number[])[], elapsed: number): void;
  isLotCarParked(lotIndex: number): boolean;
  step(
    totalMinutes: number,
    elapsed: number,
    dt: number,
    observerX: number,
    observerZ: number,
    obstacles: readonly CitizenObstacle[],
    timeScale?: number,
  ): readonly CitizenSimEvent[];
  draw(x: number, z: number, seconds: number, camera: THREE.Camera, exhaust?: OfferExhaust): void;
  offerWalkers(offer: CoastalVisitor, keyOffset: number, focusX?: number, focusZ?: number): void;
  collectTraffic(out: CitizenTrafficCar[]): void;
  collectColliders(out: CitizenVehicleCollider[]): void;
  checkFootHits(actors: readonly FootHitCandidate[]): TrafficFootHit[];
  nearestHudInfo(x: number, z: number): NearbyCitizenHudInfo | null;
  handleVehicleImpact(citizenId: number, closingSpeed: number, totalMinutes: number): CitizenInterruptReport | null;
  checkPlayerBump(carX: number, carZ: number, carSpeed: number, totalMinutes: number): CitizenInterruptReport | null;
  shootCitizenVehicle(origin: Vec3, dir: Vec3, maxDist: number, damage: number, totalMinutes: number): {
    readonly citizenId: number;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly destroyed: boolean;
  } | null;
  shouldRefreshDriveways(dt: number): boolean;
  dispose(): void;
}

export function selectNearestCitizenHud(
  candidates: readonly {
    readonly name: string;
    readonly activity: string;
    readonly moodTag: CitizenMoodTag;
    readonly energy: number;
    readonly stress: number;
    readonly aggression: number;
    readonly delayMinutes: number;
    readonly x: number;
    readonly z: number;
  }[],
  x: number,
  z: number,
  maxDistance: number = CLOCK_HUD.inspectDistanceMetres,
): NearbyCitizenHudInfo | null {
  let bestDistSq = maxDistance * maxDistance;
  let best: NearbyCitizenHudInfo | null = null;
  for (const item of candidates) {
    const dx = item.x - x;
    const dz = item.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 >= bestDistSq) continue;
    bestDistSq = d2;
    best = {
      name: item.name,
      activity: item.activity,
      moodTag: item.moodTag,
      energy: item.energy,
      stress: item.stress,
      aggression: item.aggression,
      delayMinutes: item.delayMinutes,
    };
  }
  return best;
}

export function buildCitizenActivity(
  world: World,
  prepare: (object: THREE.Object3D) => Promise<void>,
): CitizenActivity {
  const group = new THREE.Group();
  group.name = 'Living city commuter fleet';
  const sim = createCitizenSim(world);
  const remotes = new Map<number, RemoteCitizenRender>();
  const remoteVehicleIds = new Set<number>();
  const presentIds = new Set<number>();
  const vehicleViews: FleetCar[] = [];
  const parkedCars: ParkedDestinationCar[] = [];
  const liveHints = new Map<number, PhaseCarHint>();
  const bumpCooldowns = new Map<number, number>();
  const evictedDrivers = new Map<number, EvictedCitizenDriver>();
  const knownWrecked = new Set<number>();
  const poseScratch: CoastalPose = { x: 0, y: 0, z: 0, yaw: 0, stride: 0, walking: false, waiting: false };
  let fleet: FleetView | null = null;
  let disposed = false;
  let online = false;
  let remoteMinute = WORLD_CLOCK.defaultStartMinutes;
  let hasRemoteMinute = false;
  let drivewayTimer = 0;
  let lastObserverX = 0;
  let lastObserverZ = 0;
  let hasObserver = false;

  const refreshParkedDestinationCars = (obsX: number, obsZ: number, minutes: number): void => {
    liveHints.clear();
    if (online) {
      for (const r of remotes.values()) {
        liveHints.set(r.id, r);
      }
      collectParkedDestinationCars(
        sim.registry,
        obsX,
        obsZ,
        CITIZEN_VIEW.parkedCarReach,
        minutes,
        remoteVehicleIds,
        liveHints,
        undefined,
        parkedCars,
      );
      return;
    }
    for (const a of sim.active.values()) {
      liveHints.set(a.id, a);
    }
    collectParkedDestinationCars(
      sim.registry,
      obsX,
      obsZ,
      CITIZEN_VIEW.parkedCarReach,
      minutes,
      sim.activeVehicleIds,
      liveHints,
      sim.memories,
      parkedCars,
    );
  };

  const walkerGroundY = (px: number, pz: number): number => {
    const surf = surfaceAt(world, px, pz);
    if (surf === 'sand') return beachHeightAt(world, px, pz);
    if (surf === 'road') return 0.02;
    return 0.16;
  };

  if (typeof document !== 'undefined') {
    void whenBootSettled()
      .then(() => (disposed ? null : loadFleetView(CITIZEN_VIEW.bodyModel, CITIZEN_VIEW.capacity, { lightbar: false, prepare })))
      .then((view) => {
        if (!view) return;
        if (disposed) {
          view.dispose();
          return;
        }
        fleet = view;
        group.add(view.group);
      })
      .catch((error: unknown) => console.warn('Living city commuter fleet could not load.', error));
  }

  const evCfg: EvictedDriverConfig = {
    kerbSide: CITIZEN_VIEW.evictedKerbSide,
    stepBack: CITIZEN_VIEW.evictedStepBack,
    pauseSeconds: CITIZEN_VIEW.evictedPauseSeconds,
    walkSpeed: CITIZEN_VIEW.evictedWalkSpeed,
    walkSeconds: CITIZEN_VIEW.evictedWalkSeconds,
    lifetimeSeconds: CITIZEN_VIEW.evictedLifetimeSeconds,
  };

  const spawnEvictedDriver = (id: number, x: number, z: number, yaw: number): void => {
    spawnEvictedCitizenDriver(evictedDrivers, sim.registry, evCfg, id, x, z, yaw);
  };

  const applyImpact = (citizenId: number, closingSpeed: number, totalMinutes: number): CitizenInterruptReport | null => {
    if (closingSpeed < 1.5 || bumpCooldowns.has(citizenId)) return null;
    bumpCooldowns.set(citizenId, CITIZEN_VIEW.bumpCooldownSeconds);
    const delayMinutes = Math.min(45, Math.round(6 + closingSpeed * 0.9));
    const stressHit = Math.min(35, Math.round(8 + closingSpeed * 0.8));
    const aggressionHit = Math.min(40, Math.round(10 + closingSpeed * 0.95));
    const damage = computeCitizenCrashDamage(closingSpeed);
    if (!online) {
      if (damage > 0) {
        const res = damageCitizenVehicle(sim, citizenId, damage, totalMinutes, { delayMinutes, stressHit, aggressionHit });
        if (res?.destroyed) {
          const active = sim.active.get(citizenId);
          if (active) {
            knownWrecked.add(citizenId);
            spawnEvictedDriver(citizenId, active.x, active.z, active.yaw);
          }
        }
      } else {
        interruptCitizen(sim, citizenId, delayMinutes, stressHit, aggressionHit, totalMinutes, true);
        const active = sim.active.get(citizenId);
        if (active && active.inVehicle) {
          active.speed *= 0.35;
          active.braking = true;
        }
      }
    }
    return { citizenId, delayMinutes, stressHit, aggressionHit, damage };
  };

  return {
    group,
    sim,
    get activeCount() {
      return online ? remotes.size : sim.active.size;
    },
    setOnline(next) {
      if (online === next) return;
      online = next;
      evictedDrivers.clear();
      knownWrecked.clear();
      if (online) {
        sim.active.clear();
        sim.activeVehicleIds.clear();
      } else {
        remotes.clear();
        remoteVehicleIds.clear();
        hasRemoteMinute = false;
      }
    },
    setDaylight(day) {
      fleet?.setDaylight(day);
    },
    applyServerSnapshot(minute, tuples, elapsed) {
      remoteMinute = minute;
      hasRemoteMinute = true;
      presentIds.clear();
      remoteVehicleIds.clear();
      for (const tuple of tuples) {
        const snap = decodeCitizenSnapshot(tuple);
        if (!snap) continue;
        presentIds.add(snap.id);
        upsertRemoteCitizenRender(remotes, knownWrecked, evictedDrivers, sim.registry, evCfg, snap, elapsed);
        if (snap.inVehicle) remoteVehicleIds.add(snap.id);
      }
      for (const id of remotes.keys()) {
        if (!presentIds.has(id)) remotes.delete(id);
      }
      if (hasObserver) refreshParkedDestinationCars(lastObserverX, lastObserverZ, remoteMinute);
    },
    isLotCarParked(lotIndex) {
      if (online) {
        const primaryId = sim.registry.homePrimaryByLot.get(lotIndex);
        if (primaryId !== undefined && remoteVehicleIds.has(primaryId)) return false;
        return isDrivewayCarVisible(sim, lotIndex, remoteMinute);
      }
      return isDrivewayCarVisible(sim, lotIndex, sim.lastTotalMinutes);
    },
    step(totalMinutes, elapsed, dt, observerX, observerZ, obstacles, timeScale = WORLD_CLOCK.defaultScale) {
      lastObserverX = observerX;
      lastObserverZ = observerZ;
      hasObserver = true;
      for (const [id, cd] of bumpCooldowns) {
        const next = cd - dt;
        if (next <= 0) bumpCooldowns.delete(id);
        else bumpCooldowns.set(id, next);
      }
      stepEvictedCitizenDrivers(evictedDrivers, evCfg, dt);
      if (online) {
        if (!hasRemoteMinute) remoteMinute = totalMinutes;
        stepRemoteCitizenRenders(remotes, remoteVehicleIds, CITIZEN_VIEW.remoteStaleSeconds, elapsed, dt);
        refreshParkedDestinationCars(observerX, observerZ, remoteMinute);
        return [];
      }
      const events = stepCitizens(sim, world, totalMinutes, elapsed, dt, [{ x: observerX, z: observerZ }], obstacles, timeScale);
      for (const agent of sim.active.values()) {
        if (agent.wrecked && agent.inVehicle && !knownWrecked.has(agent.id)) {
          knownWrecked.add(agent.id);
          spawnEvictedDriver(agent.id, agent.x, agent.z, agent.yaw);
        }
      }
      refreshParkedDestinationCars(observerX, observerZ, totalMinutes);
      return events;
    },
    draw(x, z, seconds, camera, exhaust) {
      if (!fleet) return;
      vehicleViews.length = 0;
      const maxDistSq = CITIZEN_SIM.despawnRadius * CITIZEN_SIM.despawnRadius;
      if (online) {
        for (const r of remotes.values()) {
          if (!r.inVehicle || (r.x - x) ** 2 + (r.z - z) ** 2 > maxDistSq) continue;
          if (vehicleViews.length >= CITIZEN_VIEW.capacity) break;
          vehicleViews.push({
            x: r.x, y: 0, z: r.z, yaw: r.yaw, pitch: 0, paint: r.paint,
            strobe: false, dim: r.wrecked, charred: r.wrecked, braking: r.braking,
            exhaust: { key: r, speed: r.wrecked ? 0 : Math.max(r.speed, r.renderSpeed) },
          });
        }
      } else {
        for (const agent of sim.active.values()) {
          if (!agent.inVehicle || (agent.x - x) ** 2 + (agent.z - z) ** 2 > maxDistSq) continue;
          if (vehicleViews.length >= CITIZEN_VIEW.capacity) break;
          vehicleViews.push({
            x: agent.x, y: 0, z: agent.z, yaw: agent.yaw, pitch: 0, paint: agent.profile.paint,
            strobe: false, dim: agent.wrecked, charred: agent.wrecked, braking: agent.braking,
            exhaust: { key: agent, speed: agent.wrecked ? 0 : agent.speed },
          });
        }
      }
      const parkMaxSq = CITIZEN_VIEW.parkedCarReach * CITIZEN_VIEW.parkedCarReach;
      for (const p of parkedCars) {
        if (vehicleViews.length >= CITIZEN_VIEW.capacity) break;
        if ((p.x - x) ** 2 + (p.z - z) ** 2 > parkMaxSq) continue;
        vehicleViews.push({
          x: p.x, y: 0, z: p.z, yaw: p.yaw, pitch: 0, paint: p.paint,
          strobe: false, dim: true, charred: false, braking: false,
        });
      }
      fleet.update(vehicleViews, seconds, camera, exhaust);
    },
    offerWalkers(offer, keyOffset, focusX, focusZ) {
      const driverReachSq = CITIZEN_VIEW.driverReach * CITIZEN_VIEW.driverReach;
      const walkerReachSq = CITIZEN_VIEW.walkerReach * CITIZEN_VIEW.walkerReach;
      const indoorReachSq = CITIZEN_VIEW.indoorRenderReach * CITIZEN_VIEW.indoorRenderReach;
      const distSqToFocus = (px: number, pz: number): number =>
        focusX === undefined || focusZ === undefined ? 0 : (px - focusX) ** 2 + (pz - focusZ) ** 2;
      const emit = (
        id: number,
        phase: CitizenPhaseKind,
        x: number,
        z: number,
        yaw: number,
        stride: number,
        walking: boolean,
        inVehicle: boolean,
        wrecked: boolean,
      ): void => {
        if (phase === 'sleeping') return;
        const d2 = distSqToFocus(x, z);
        const profile = sim.registry.citizens[id];
        const seed = profile ? profile.seed : id;
        const slotKey = keyOffset + id;
        if (inVehicle) {
          if (wrecked || d2 > driverReachSq) return;
          poseScratch.x = x;
          poseScratch.y = 0;
          poseScratch.z = z;
          poseScratch.yaw = yaw;
          poseScratch.stride = 0;
          poseScratch.walking = false;
          poseScratch.waiting = false;
          offer(poseScratch, seed, 'driver', slotKey);
          return;
        }
        if (isIndoorPhase(phase)) {
          if (d2 > indoorReachSq) return;
          const floorY = phase === 'at-home'
            ? (profile ? profile.homeFloorY : 0.12)
            : (profile ? profile.workFloorY : 0.06);
          const role = phase === 'at-work' && profile ? profile.workRole : 'street';
          poseScratch.x = x;
          poseScratch.y = floorY;
          poseScratch.z = z;
          poseScratch.yaw = yaw;
          poseScratch.stride = 0;
          poseScratch.walking = false;
          poseScratch.waiting = true;
          offer(poseScratch, seed, role, slotKey);
          return;
        }
        if (d2 > walkerReachSq) return;
        poseScratch.x = x;
        poseScratch.y = walkerGroundY(x, z);
        poseScratch.z = z;
        poseScratch.yaw = yaw;
        poseScratch.stride = stride;
        poseScratch.walking = walking;
        poseScratch.waiting = !walking;
        offer(poseScratch, seed, 'street', slotKey);
      };
      if (online) {
        for (const r of remotes.values()) {
          emit(r.id, r.phase, r.x, r.z, r.yaw, r.stride, r.walking, r.inVehicle, r.wrecked);
        }
      } else {
        for (const agent of sim.active.values()) {
          emit(agent.id, agent.phase, agent.x, agent.z, agent.yaw, agent.stride, agent.walking, agent.inVehicle, agent.wrecked);
        }
      }
      let evIdx = 0;
      const evBase = keyOffset + sim.registry.citizens.length;
      for (const ev of evictedDrivers.values()) {
        if (distSqToFocus(ev.x, ev.z) > walkerReachSq) continue;
        poseScratch.x = ev.x;
        poseScratch.y = walkerGroundY(ev.x, ev.z);
        poseScratch.z = ev.z;
        poseScratch.yaw = ev.yaw;
        poseScratch.stride = ev.stride;
        poseScratch.walking = ev.walking;
        poseScratch.waiting = !ev.walking;
        offer(poseScratch, ev.seed, 'street', evBase + evIdx);
        evIdx++;
      }
    },
    collectTraffic(out) {
      if (online) {
        for (const r of remotes.values()) {
          if (!r.inVehicle) continue;
          out.push({ x: r.x, y: 0, z: r.z, yaw: r.yaw, speed: r.wrecked ? 0 : r.speed, wrecked: r.wrecked });
        }
        return;
      }
      for (const agent of sim.active.values()) {
        if (!agent.inVehicle) continue;
        out.push({ x: agent.x, y: 0, z: agent.z, yaw: agent.yaw, speed: agent.wrecked ? 0 : agent.speed, wrecked: agent.wrecked });
      }
    },
    collectColliders(out) {
      let count = 0;
      const write = (id: number, x: number, z: number, yaw: number, speed: number, wrecked: boolean): void => {
        const effSpeed = wrecked ? 0 : speed;
        const vx = Math.sin(yaw) * effSpeed;
        const vz = Math.cos(yaw) * effSpeed;
        const existing = out[count];
        if (existing && existing.id === id) {
          existing.x = x;
          existing.z = z;
          existing.yaw = yaw;
          existing.vx = vx;
          existing.vz = vz;
          existing.speed = effSpeed;
          existing.wrecked = wrecked;
        } else {
          out[count] = { id, x, z, yaw, vx, vz, speed: effSpeed, wrecked };
        }
        count++;
      };
      if (online) {
        for (const r of remotes.values()) {
          if (!r.inVehicle) continue;
          write(r.id, r.x, r.z, r.yaw, Math.max(r.speed, r.renderSpeed), r.wrecked);
        }
      } else {
        for (const agent of sim.active.values()) {
          if (!agent.inVehicle) continue;
          write(agent.id, agent.x, agent.z, agent.yaw, agent.speed, agent.wrecked);
        }
      }
      if (hasObserver) {
        const colReachSq = CITIZEN_VIEW.parkedColliderReach * CITIZEN_VIEW.parkedColliderReach;
        for (const p of parkedCars) {
          if ((p.x - lastObserverX) ** 2 + (p.z - lastObserverZ) ** 2 > colReachSq) continue;
          write(p.citizenId, p.x, p.z, p.yaw, 0, false);
        }
      }
      out.length = count;
    },
    checkFootHits(actors) {
      const hits: TrafficFootHit[] = [];
      const shape = VEHICLES.sedan;
      const checkCar = (x: number, z: number, yaw: number, speed: number, onHit?: () => void): void => {
        if (speed < IMPACT_RULES.minHitSpeed) return;
        const sinY = Math.sin(yaw);
        const cosY = Math.cos(yaw);
        let hitAny = false;
        for (const a of actors) {
          const dx = a.x - x;
          const dz = a.z - z;
          const lx = dx * cosY - dz * sinY;
          const lz = dx * sinY + dz * cosY;
          if (!overlapsVehicleHeight('sedan', lx, lz, a.y, a.height)) continue;
          if (Math.abs(lx) < shape.halfWidth + IMPACT_RULES.clearance && lz >= 0 && lz < shape.halfLength + IMPACT_RULES.clearance) {
            hits.push({ actorId: a.id, carX: x, carZ: z, carVx: sinY * speed, carVz: cosY * speed, speed });
            hitAny = true;
          }
        }
        if (hitAny) onHit?.();
      };
      if (online) {
        for (const r of remotes.values()) {
          if (!r.inVehicle || r.wrecked) continue;
          checkCar(r.x, r.z, r.yaw, r.speed);
        }
        return hits;
      }
      for (const agent of sim.active.values()) {
        if (!agent.inVehicle || agent.wrecked) continue;
        checkCar(agent.x, agent.z, agent.yaw, agent.speed, () => {
          agent.speed *= 0.55;
          agent.braking = true;
        });
      }
      return hits;
    },
    nearestHudInfo(x, z) {
      let bestDistSq = CLOCK_HUD.inspectDistanceMetres * CLOCK_HUD.inspectDistanceMetres;
      let best: NearbyCitizenHudInfo | null = null;
      if (online) {
        for (const r of remotes.values()) {
          if (r.phase === 'sleeping') continue;
          const dx = r.x - x;
          const dz = r.z - z;
          const d2 = dx * dx + dz * dz;
          if (d2 >= bestDistSq) continue;
          bestDistSq = d2;
          best = {
            name: sim.registry.citizens[r.id]?.name ?? `Citizen #${r.id}`,
            activity: r.activityLabel,
            moodTag: r.moodTag,
            energy: r.energy,
            stress: r.stress,
            aggression: r.aggression,
            delayMinutes: r.delayMinutes,
          };
        }
        return best;
      }
      for (const a of sim.active.values()) {
        if (a.phase === 'sleeping') continue;
        const dx = a.x - x;
        const dz = a.z - z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= bestDistSq) continue;
        bestDistSq = d2;
        best = {
          name: a.profile.name,
          activity: a.activityLabel,
          moodTag: a.moodTag,
          energy: a.energy,
          stress: a.stress,
          aggression: a.aggression,
          delayMinutes: a.delayMinutes,
        };
      }
      return best;
    },
    handleVehicleImpact(citizenId, closingSpeed, totalMinutes) {
      return applyImpact(citizenId, closingSpeed, totalMinutes);
    },
    checkPlayerBump(carX, carZ, carSpeed, totalMinutes) {
      if (carSpeed < 2.2) return null;
      const limitSq = CITIZEN_VIEW.bumpDistanceMetres * CITIZEN_VIEW.bumpDistanceMetres;
      if (online) {
        for (const r of remotes.values()) {
          if (isIndoorPhase(r.phase) || bumpCooldowns.has(r.id)) continue;
          const dx = r.x - carX;
          const dz = r.z - carZ;
          if (dx * dx + dz * dz > limitSq) continue;
          return applyImpact(r.id, carSpeed, totalMinutes);
        }
        return null;
      }
      for (const a of sim.active.values()) {
        if (isIndoorPhase(a.phase) || bumpCooldowns.has(a.id)) continue;
        const dx = a.x - carX;
        const dz = a.z - carZ;
        if (dx * dx + dz * dz > limitSq) continue;
        return applyImpact(a.id, carSpeed, totalMinutes);
      }
      return null;
    },
    shootCitizenVehicle(origin, dir, maxDist, damage, totalMinutes) {
      let bestDist = maxDist;
      let hitId = -1;
      const spec = VEHICLES.sedan;
      if (online) {
        for (const r of remotes.values()) {
          if (!r.inVehicle) continue;
          const t = rayHitsVehicleOBB(origin, dir, bestDist, r.x, 0, r.z, r.yaw, spec.halfWidth, spec.height * 0.5, spec.halfLength);
          if (t !== null) {
            bestDist = t;
            hitId = r.id;
          }
        }
      } else {
        for (const a of sim.active.values()) {
          if (!a.inVehicle) continue;
          const t = rayHitsVehicleOBB(origin, dir, bestDist, a.x, 0, a.z, a.yaw, spec.halfWidth, spec.height * 0.5, spec.halfLength);
          if (t !== null) {
            bestDist = t;
            hitId = a.id;
          }
        }
      }
      if (hitId < 0) return null;
      const hitX = origin.x + dir.x * bestDist;
      const hitY = origin.y + dir.y * bestDist;
      const hitZ = origin.z + dir.z * bestDist;
      if (online) {
        return { citizenId: hitId, x: hitX, y: hitY, z: hitZ, destroyed: false };
      }
      const res = damageCitizenVehicle(sim, hitId, damage, totalMinutes);
      if (res?.destroyed) {
        const active = sim.active.get(hitId);
        if (active) {
          knownWrecked.add(hitId);
          spawnEvictedDriver(hitId, active.x, active.z, active.yaw);
        }
      }
      return { citizenId: hitId, x: hitX, y: hitY, z: hitZ, destroyed: res?.destroyed ?? false };
    },
    shouldRefreshDriveways(dt) {
      drivewayTimer += dt;
      if (drivewayTimer < CITIZEN_VIEW.drivewayRefreshSeconds) return false;
      drivewayTimer = 0;
      return true;
    },
    dispose() {
      disposed = true;
      evictedDrivers.clear();
      knownWrecked.clear();
      fleet?.dispose();
    },
  };
}
