import * as THREE from 'three';
import { rayHitsVehicleOBB } from '../../../sim/combat.ts';
import { dampAngle, lerp } from '../../../sim/math.ts';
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

export const CITIZEN_VIEW = {
  bodyModel: 'models/traffic/sedan.glb',
  capacity: CITIZEN_SIM.maxActiveVehicles + 8,
  remoteBlendRate: 11,
  remoteSnapDistSq: 400,
  remoteStaleSeconds: 3.5,
  drivewayRefreshSeconds: 1.5,
  bumpDistanceMetres: 4.2,
  bumpCooldownSeconds: 1.2,
} as const;

interface RemoteCitizenRender {
  readonly id: number;
  x: number;
  z: number;
  yaw: number;
  targetX: number;
  targetZ: number;
  targetYaw: number;
  speed: number;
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
  offerWalkers(offer: CoastalVisitor, keyOffset: number): void;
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
    if (!existing) {
      remotes.set(snap.id, {
        id: snap.id,
        x: snap.x,
        z: snap.z,
        yaw: snap.yaw,
        targetX: snap.x,
        targetZ: snap.z,
        targetYaw: snap.yaw,
        speed: snap.speed,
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
    const dx = snap.x - existing.x;
    const dz = snap.z - existing.z;
    if (dx * dx + dz * dz > CITIZEN_VIEW.remoteSnapDistSq) {
      existing.x = snap.x;
      existing.z = snap.z;
      existing.yaw = snap.yaw;
    }
    existing.targetX = snap.x;
    existing.targetZ = snap.z;
    existing.targetYaw = snap.yaw;
    existing.speed = snap.speed;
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
        const blend = 1 - Math.exp(-CITIZEN_VIEW.remoteBlendRate * dt);
        for (const [id, r] of [...remotes]) {
          if (elapsed - r.lastSeenElapsed > CITIZEN_VIEW.remoteStaleSeconds) {
            remotes.delete(id);
            remoteVehicleIds.delete(id);
            continue;
          }
          r.x = lerp(r.x, r.targetX, blend);
          r.z = lerp(r.z, r.targetZ, blend);
          r.yaw = dampAngle(r.yaw, r.targetYaw, CITIZEN_VIEW.remoteBlendRate, dt);
          if (r.walking) r.stride += r.speed * dt;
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
            exhaust: { key: r, speed: r.wrecked ? 0 : r.speed },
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
    offerWalkers(offer, keyOffset) {
      let slot = 0;
      const maxSlots = CITIZEN_SIM.maxActiveWalkers;
      if (online) {
        for (const r of remotes.values()) {
          if (r.inVehicle || slot >= maxSlots) continue;
          const profile = sim.registry.citizens[r.id];
          offer(
            { x: r.x, y: 0.16, z: r.z, yaw: r.yaw, stride: r.stride, walking: r.walking, waiting: !r.walking },
            profile ? profile.seed : r.id,
            'street',
            keyOffset + slot,
          );
          slot++;
        }
        return;
      }
      for (const agent of sim.active.values()) {
        if (agent.inVehicle || slot >= maxSlots) continue;
        offer(
          { x: agent.x, y: 0.16, z: agent.z, yaw: agent.yaw, stride: agent.stride, walking: agent.walking, waiting: !agent.walking },
          agent.profile.seed,
          'street',
          keyOffset + slot,
        );
        slot++;
      }
    },
    nearestHudInfo(x, z) {
      if (online) {
        const list = [...remotes.values()].map((r) => ({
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
      const list = [...sim.active.values()].map((a) => ({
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
        ? [...remotes.values()].map((r) => ({ id: r.id, x: r.x, z: r.z, inVehicle: r.inVehicle }))
        : [...sim.active.values()].map((a) => ({ id: a.id, x: a.x, z: a.z, inVehicle: a.inVehicle }));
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
