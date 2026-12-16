import * as THREE from 'three';
import {
  createRemoteInterpTrack,
  stepRemoteInterp,
  type RemoteInterpSample,
  type RemoteInterpTrack,
} from '../../../net/remote-interp.ts';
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
import type { CoastalVisitor } from './coastal-people.ts';
import { loadFleetView, type FleetCar, type FleetView } from './fleet-view.ts';
import type { FootHitCandidate, TrafficFootHit } from './town-activity.ts';

export const CITIZEN_VIEW = {
  bodyModel: 'models/traffic/sedan.glb',
  capacity: CITIZEN_SIM.maxActiveVehicles + 8,
  driverReach: 115,
  remoteBlendRate: 11,
  remoteSnapDistSq: 400,
  remoteStaleSeconds: 3.5,
  drivewayRefreshSeconds: 1.5,
  bumpDistanceMetres: 4.2,
  bumpCooldownSeconds: 1.2,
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
  checkFootHits(actors: readonly FootHitCandidate[]): TrafficFootHit[];
  nearestHudInfo(x: number, z: number): NearbyCitizenHudInfo | null;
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
  const vehicleViews: FleetCar[] = [];
  const bumpCooldowns = new Map<number, number>();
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

  const upsertRemote = (snap: DecodedCitizenSnap, elapsed: number): void => {
    const existing = remotes.get(snap.id);
    const recvTimeMs = elapsed * 1000;
    const speed = snap.wrecked ? 0 : snap.speed;
    const driving = snap.inVehicle && !snap.wrecked;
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

  return {
    group,
    sim,
    get activeCount() {
      return online ? remotes.size : sim.active.size;
    },
    setOnline(next) {
      if (online === next) return;
      online = next;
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
      const present = new Set<number>();
      remoteVehicleIds.clear();
      for (const tuple of tuples) {
        const snap = decodeCitizenSnapshot(tuple);
        if (!snap) continue;
        present.add(snap.id);
        upsertRemote(snap, elapsed);
        if (snap.inVehicle) remoteVehicleIds.add(snap.id);
      }
      for (const id of [...remotes.keys()]) {
        if (!present.has(id)) remotes.delete(id);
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
      for (const [id, cd] of [...bumpCooldowns]) {
        const next = cd - dt;
        if (next <= 0) bumpCooldowns.delete(id);
        else bumpCooldowns.set(id, next);
      }
      if (online) {
        if (!hasRemoteMinute) remoteMinute = totalMinutes;
        const nowMs = elapsed * 1000;
        for (const [id, r] of [...remotes]) {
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
      return stepCitizens(sim, world, totalMinutes, elapsed, dt, [{ x: observerX, z: observerZ }], obstacles, timeScale);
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
            strobe: false, dim: r.wrecked, braking: r.braking,
            exhaust: { key: r, speed: r.wrecked ? 0 : Math.max(r.speed, r.renderSpeed) },
          });
        }
      } else {
        for (const agent of sim.active.values()) {
          if (!agent.inVehicle || (agent.x - x) ** 2 + (agent.z - z) ** 2 > maxDistSq) continue;
          vehicleViews.push({
            x: agent.x, y: 0, z: agent.z, yaw: agent.yaw, pitch: 0, paint: agent.profile.paint,
            strobe: false, dim: agent.wrecked, braking: agent.braking,
            exhaust: { key: agent, speed: agent.wrecked ? 0 : agent.speed },
          });
        }
      }
      fleet.update(vehicleViews, seconds, camera, exhaust);
    },
    offerWalkers(offer, keyOffset, focusX, focusZ) {
      let driverSlot = 0;
      let walkerSlot = 0;
      const maxDrivers = CITIZEN_SIM.maxActiveVehicles;
      const maxWalkers = CITIZEN_SIM.maxActiveWalkers;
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
          offer({ x, y: 0, z, yaw, stride: 0, walking: false, waiting: false }, seed, 'driver', keyOffset + driverSlot);
          driverSlot++;
          return;
        }
        if (isIndoorPhase(phase) || walkerSlot >= maxWalkers) return;
        offer({ x, y: 0.16, z, yaw, stride, walking, waiting: !walking }, seed, 'street', keyOffset + maxDrivers + walkerSlot);
        walkerSlot++;
      };
      if (online) {
        for (const r of remotes.values()) {
          emit(r.id, r.phase, r.x, r.z, r.yaw, r.stride, r.walking, r.inVehicle, r.wrecked);
        }
        return;
      }
      for (const agent of sim.active.values()) {
        emit(agent.id, agent.phase, agent.x, agent.z, agent.yaw, agent.stride, agent.walking, agent.inVehicle, agent.wrecked);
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
      if (online) {
        const list = [...remotes.values()].filter((r) => !isIndoorPhase(r.phase)).map((r) => ({
          name: sim.registry.citizens[r.id]?.name ?? `Citizen #${r.id}`,
          activity: r.activityLabel,
          moodTag: r.moodTag,
          energy: r.energy,
          stress: r.stress,
          aggression: r.aggression,
          delayMinutes: r.delayMinutes,
          x: r.x,
          z: r.z,
        }));
        return selectNearestCitizenHud(list, x, z);
      }
      const list = [...sim.active.values()].filter((a) => !isIndoorPhase(a.phase)).map((a) => ({
        name: a.profile.name,
        activity: a.activityLabel,
        moodTag: a.moodTag,
        energy: a.energy,
        stress: a.stress,
        aggression: a.aggression,
        delayMinutes: a.delayMinutes,
        x: a.x,
        z: a.z,
      }));
      return selectNearestCitizenHud(list, x, z);
    },
    checkPlayerBump(carX, carZ, carSpeed, totalMinutes) {
      if (carSpeed < 2.2) return null;
      const limitSq = CITIZEN_VIEW.bumpDistanceMetres * CITIZEN_VIEW.bumpDistanceMetres;
      const iter = online
        ? [...remotes.values()].filter((r) => !isIndoorPhase(r.phase)).map((r) => ({ id: r.id, x: r.x, z: r.z, inVehicle: r.inVehicle }))
        : [...sim.active.values()].filter((a) => !isIndoorPhase(a.phase)).map((a) => ({ id: a.id, x: a.x, z: a.z, inVehicle: a.inVehicle }));
      for (const item of iter) {
        if (bumpCooldowns.has(item.id)) continue;
        const dx = item.x - carX;
        const dz = item.z - carZ;
        if (dx * dx + dz * dz > limitSq) continue;
        bumpCooldowns.set(item.id, CITIZEN_VIEW.bumpCooldownSeconds);
        const delayMinutes = Math.min(45, Math.round(8 + carSpeed * 0.9));
        const stressHit = Math.min(35, Math.round(10 + carSpeed * 0.8));
        const aggressionHit = Math.min(40, Math.round(12 + carSpeed * 0.95));
        if (!online) {
          interruptCitizen(sim, item.id, delayMinutes, stressHit, aggressionHit, totalMinutes, true);
          const active = sim.active.get(item.id);
          if (active && active.inVehicle) {
            active.speed *= 0.35;
            active.braking = true;
          }
        }
        return { citizenId: item.id, delayMinutes, stressHit, aggressionHit, damage: Math.round(carSpeed * 2.2) };
      }
      return null;
    },
    shootCitizenVehicle(origin, dir, maxDist, damage, totalMinutes) {
      let bestDist = maxDist;
      let hitId = -1;
      const list = online
        ? [...remotes.values()].filter((r) => r.inVehicle)
        : [...sim.active.values()].filter((a) => a.inVehicle);
      const spec = VEHICLES.sedan;
      for (const item of list) {
        const t = rayHitsVehicleOBB(origin, dir, bestDist, item.x, 0, item.z, item.yaw, spec.halfWidth, spec.height * 0.5, spec.halfLength);
        if (t !== null) {
          bestDist = t;
          hitId = item.id;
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
      fleet?.dispose();
    },
  };
}
