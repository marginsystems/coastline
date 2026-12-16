import * as THREE from 'three';
import {
  createRemoteInterpTrack,
  stepRemoteInterp,
  type RemoteInterpSample,
  type RemoteInterpTrack,
} from '../../../net/remote-interp.ts';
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
import type { CitizenPhaseKind } from '../../../sim/world/citizens.ts';
import {
  decodeCitizenSnapshot,
  phaseActivityLabel,
  type DecodedCitizenSnap,
} from '../../../sim/world/citizen-sync.ts';
import type { CitizenMoodTag } from '../../../sim/world/citizen-mood.ts';
import { VEHICLES } from '../../../sim/world/vehicle-contact.ts';
import { WORLD_CLOCK } from '../../../sim/world/world-clock.ts';
import type { World } from '../../../sim/world/world.ts';
import { whenBootSettled } from '../../boot-gate.ts';
import type { OfferExhaust } from '../../fx/near-exhaust.ts';
import { CLOCK_HUD, type NearbyCitizenHudInfo } from '../../hud/clock-hud.ts';
import type { CoastalPose, CoastalVisitor } from './coastal-people.ts';
import { loadFleetView, type FleetCar, type FleetView } from './fleet-view.ts';
import type { FootHitCandidate, TrafficFootHit } from './town-activity.ts';

export const CITIZEN_VIEW = {
  bodyModel: 'models/traffic/sedan.glb',
  capacity: CITIZEN_SIM.maxActiveVehicles + 8,
  driverReach: 125,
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

interface RemoteCitizenRender {
  readonly id: number;
  readonly track: RemoteInterpTrack;
  sample: RemoteInterpSample;
  seq: number;
  phase: CitizenPhaseKind;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  renderSpeed: number;
  paint: number;
  inVehicle: boolean;
  braking: boolean;
  wrecked: boolean;
  walking: boolean;
  stride: number;
  moodTag: CitizenMoodTag;
  energy: number;
  stress: number;
  aggression: number;
  delayMinutes: number;
  activityLabel: string;
  lastSeenElapsed: number;
}

interface EvictedCitizenDriver {
  readonly id: number;
  readonly seed: number;
  x: number;
  z: number;
  yaw: number;
  stride: number;
  age: number;
  walking: boolean;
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

  const spawnEvictedDriver = (id: number, x: number, z: number, yaw: number): void => {
    if (evictedDrivers.has(id)) return;
    const profile = sim.registry.citizens[id];
    const seed = profile ? profile.seed : id;
    const sine = Math.sin(yaw);
    const cosine = Math.cos(yaw);
    evictedDrivers.set(id, {
      id,
      seed,
      x: x + cosine * CITIZEN_VIEW.evictedKerbSide + sine * CITIZEN_VIEW.evictedStepBack,
      z: z - sine * CITIZEN_VIEW.evictedKerbSide + cosine * CITIZEN_VIEW.evictedStepBack,
      yaw: yaw + Math.PI,
      stride: 0,
      age: 0,
      walking: false,
    });
  };

  const upsertRemote = (snap: DecodedCitizenSnap, elapsed: number): void => {
    const existing = remotes.get(snap.id);
    const recvTimeMs = elapsed * 1000;
    const speed = snap.wrecked ? 0 : snap.speed;
    const driving = snap.inVehicle && !snap.wrecked;
    if (snap.wrecked && snap.inVehicle && !knownWrecked.has(snap.id)) {
      knownWrecked.add(snap.id);
      spawnEvictedDriver(snap.id, snap.x, snap.z, snap.yaw);
    } else if (!snap.wrecked) {
      knownWrecked.delete(snap.id);
      evictedDrivers.delete(snap.id);
    }
    if (!existing) {
      const sample: RemoteInterpSample = {
        x: snap.x, y: 0, z: snap.z, yaw: snap.yaw, speed, driving, alive: true,
        seq: 1, serverTimeMs: 0, recvTimeMs,
      };
      remotes.set(snap.id, {
        id: snap.id,
        track: createRemoteInterpTrack(sample),
        sample,
        seq: 1,
        phase: snap.phase,
        x: snap.x,
        z: snap.z,
        yaw: snap.yaw,
        speed,
        renderSpeed: speed,
        paint: snap.paint,
        inVehicle: snap.inVehicle,
        braking: snap.braking,
        wrecked: snap.wrecked,
        walking: snap.walking,
        stride: 0,
        moodTag: snap.moodTag,
        energy: snap.energy,
        stress: snap.stress,
        aggression: snap.aggression,
        delayMinutes: snap.delayMinutes,
        activityLabel: phaseActivityLabel(snap.phase),
        lastSeenElapsed: elapsed,
      });
      return;
    }
    const nextSeq = existing.seq + 1;
    existing.seq = nextSeq;
    existing.sample = {
      x: snap.x, y: 0, z: snap.z, yaw: snap.yaw, speed, driving, alive: true,
      seq: nextSeq, serverTimeMs: 0, recvTimeMs,
    };
    existing.phase = snap.phase;
    existing.speed = speed;
    existing.paint = snap.paint;
    existing.inVehicle = snap.inVehicle;
    existing.braking = snap.braking;
    existing.wrecked = snap.wrecked;
    existing.walking = snap.walking;
    existing.moodTag = snap.moodTag;
    existing.energy = snap.energy;
    existing.stress = snap.stress;
    existing.aggression = snap.aggression;
    existing.delayMinutes = snap.delayMinutes;
    existing.activityLabel = phaseActivityLabel(snap.phase);
    existing.lastSeenElapsed = elapsed;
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
        upsertRemote(snap, elapsed);
        if (snap.inVehicle) remoteVehicleIds.add(snap.id);
      }
      for (const id of remotes.keys()) {
        if (!presentIds.has(id)) remotes.delete(id);
      }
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
      for (const [id, cd] of bumpCooldowns) {
        const next = cd - dt;
        if (next <= 0) bumpCooldowns.delete(id);
        else bumpCooldowns.set(id, next);
      }
      for (const [id, ev] of evictedDrivers) {
        ev.age += dt;
        if (ev.age >= CITIZEN_VIEW.evictedLifetimeSeconds) {
          evictedDrivers.delete(id);
          continue;
        }
        if (ev.age > CITIZEN_VIEW.evictedPauseSeconds && ev.age < CITIZEN_VIEW.evictedWalkSeconds) {
          const stepDist = CITIZEN_VIEW.evictedWalkSpeed * dt;
          ev.x += Math.sin(ev.yaw) * stepDist;
          ev.z += Math.cos(ev.yaw) * stepDist;
          ev.stride += stepDist;
          ev.walking = true;
        } else {
          ev.walking = false;
        }
      }
      if (online) {
        if (!hasRemoteMinute) remoteMinute = totalMinutes;
        const nowMs = elapsed * 1000;
        for (const [id, r] of remotes) {
          if (elapsed - r.lastSeenElapsed > CITIZEN_VIEW.remoteStaleSeconds) {
            remotes.delete(id);
            remoteVehicleIds.delete(id);
            continue;
          }
          const out = stepRemoteInterp(r.track, r.sample, nowMs, dt, 0);
          r.x = out.x;
          r.z = out.z;
          r.yaw = out.yaw;
          r.renderSpeed = r.wrecked ? 0 : Math.hypot(out.vx, out.vz);
          if (r.walking) r.stride += Math.max(r.speed, r.renderSpeed) * dt;
        }
        return [];
      }
      const events = stepCitizens(sim, world, totalMinutes, elapsed, dt, [{ x: observerX, z: observerZ }], obstacles, timeScale);
      for (const agent of sim.active.values()) {
        if (agent.wrecked && agent.inVehicle && !knownWrecked.has(agent.id)) {
          knownWrecked.add(agent.id);
          spawnEvictedDriver(agent.id, agent.x, agent.z, agent.yaw);
        }
      }
      return events;
    },
    draw(x, z, seconds, camera, exhaust) {
      if (!fleet) return;
      vehicleViews.length = 0;
      const maxDistSq = CITIZEN_SIM.despawnRadius * CITIZEN_SIM.despawnRadius;
      if (online) {
        for (const r of remotes.values()) {
          if (!r.inVehicle || (r.x - x) ** 2 + (r.z - z) ** 2 > maxDistSq) continue;
          vehicleViews.push({
            x: r.x, y: 0, z: r.z, yaw: r.yaw, pitch: 0, paint: r.paint,
            strobe: false, dim: r.wrecked, charred: r.wrecked, braking: r.braking,
            exhaust: { key: r, speed: r.wrecked ? 0 : Math.max(r.speed, r.renderSpeed) },
          });
        }
      } else {
        for (const agent of sim.active.values()) {
          if (!agent.inVehicle || (agent.x - x) ** 2 + (agent.z - z) ** 2 > maxDistSq) continue;
          vehicleViews.push({
            x: agent.x, y: 0, z: agent.z, yaw: agent.yaw, pitch: 0, paint: agent.profile.paint,
            strobe: false, dim: agent.wrecked, charred: agent.wrecked, braking: agent.braking,
            exhaust: { key: agent, speed: agent.wrecked ? 0 : agent.speed },
          });
        }
      }
      fleet.update(vehicleViews, seconds, camera, exhaust);
    },
    offerWalkers(offer, keyOffset, focusX, focusZ) {
      let driverSlot = 0;
      let walkerSlot = 0;
      const maxDrivers = CITIZEN_VIEW.capacity;
      const maxWalkers = CITIZEN_SIM.maxActiveWalkers + 8;
      const reachSq = CITIZEN_VIEW.driverReach * CITIZEN_VIEW.driverReach;
      const withinReach = (px: number, pz: number): boolean =>
        focusX === undefined || focusZ === undefined || (px - focusX) ** 2 + (pz - focusZ) ** 2 <= reachSq;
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
        if (!withinReach(x, z)) return;
        const profile = sim.registry.citizens[id];
        const seed = profile ? profile.seed : id;
        if (inVehicle) {
          if (wrecked || driverSlot >= maxDrivers) return;
          poseScratch.x = x;
          poseScratch.y = 0;
          poseScratch.z = z;
          poseScratch.yaw = yaw;
          poseScratch.stride = 0;
          poseScratch.walking = false;
          poseScratch.waiting = false;
          offer(poseScratch, seed, 'driver', keyOffset + driverSlot);
          driverSlot++;
          return;
        }
        if (isIndoorPhase(phase) || walkerSlot >= maxWalkers) return;
        poseScratch.x = x;
        poseScratch.y = 0.16;
        poseScratch.z = z;
        poseScratch.yaw = yaw;
        poseScratch.stride = stride;
        poseScratch.walking = walking;
        poseScratch.waiting = !walking;
        offer(poseScratch, seed, 'street', keyOffset + maxDrivers + walkerSlot);
        walkerSlot++;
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
      for (const ev of evictedDrivers.values()) {
        if (walkerSlot >= maxWalkers || !withinReach(ev.x, ev.z)) continue;
        poseScratch.x = ev.x;
        poseScratch.y = 0.16;
        poseScratch.z = ev.z;
        poseScratch.yaw = ev.yaw;
        poseScratch.stride = ev.stride;
        poseScratch.walking = ev.walking;
        poseScratch.waiting = !ev.walking;
        offer(poseScratch, ev.seed, 'street', keyOffset + maxDrivers + walkerSlot);
        walkerSlot++;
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
          if (isIndoorPhase(r.phase)) continue;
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
        if (isIndoorPhase(a.phase)) continue;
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
