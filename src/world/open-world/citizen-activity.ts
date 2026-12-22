import { dampDamagedCar } from '../../../sim/world/citizen-drive.ts';
import { createParkingMotion, stepParkingPlayback } from './parking-playback.ts';
import type { ParkingPose, HitReceipt, OwaCitizensPacket } from '../../../net/citizen-wire.ts';
import type { TrafficPlayback } from '../../../net/contact-playback.ts';
import * as THREE from 'three';
import { IMPACT_RULES } from '../../../sim/vehicle-impacts.ts';
import { clamp } from '../../../sim/math.ts';
import {
  computeCitizenCrashDamage,
  type CitizenVehicleCollider,
  type CitizenVehicleImpact,
} from '../../../sim/citizen-contacts.ts';
import type { Vec3 } from '../../../sim/vec.ts';
import {
  applyCitizenVehicleImpulse,
  CITIZEN_SIM,
  clearHijackedCitizens,
  createCitizenSim,
  damageCitizenVehicle,
  interruptCitizen,
  isDrivewayCarVisible,
  markCitizenHijacked,
  panicCitizensNear,
  releaseHijackedCitizen,
  setCitizenReserved,
  stepCitizens,
  type CitizenObstacle,
  type CitizenSim,
  type CitizenSimEvent,
} from '../../../sim/world/citizen-sim.ts';
import { buildVehicleBoxesFromAgents, type WalkerVehicleObstacle } from '../../../sim/world/citizen-walk-nav.ts';
import { isIndoorPhase } from '../../../sim/world/citizen-schedule.ts';
import {
  collectParkedDestinationCars,
  type ParkedDestinationCar,
  type PhaseCarHint,
} from '../../../sim/world/citizen-steps.ts';
import type { CitizenPhaseKind } from '../../../sim/world/citizens.ts';
import { decodeCitizenSnapshot } from '../../../sim/world/citizen-sync.ts';
import { WORLD_CLOCK } from '../../../sim/world/world-clock.ts';
import { beachHeightAt, surfaceAt, type World } from '../../../sim/world/world.ts';
import { whenBootSettled } from '../../boot-gate.ts';
import type { OfferExhaust } from '../../fx/near-exhaust.ts';
import type { NearbyCitizenHudInfo } from '../../hud/clock-hud.ts';
import {
  checkCitizenFootHits,
  CITIZEN_SHOT, drivewayColliderId, drivewayPaintForTone,
  collectCitizenColliders,
  collectCitizenTraffic,
  findCitizenVehicleHit,
  findNearestCitizenHudInfo,
  shootCitizenVehicleQuery,
  shootCitizenWalkerQuery,
  type CitizenTrafficCar,
  type CitizenVehicleShotHit,
  type CitizenWalkerShotHit,
} from './citizen-activity-queries.ts';
import {
  applyRemoteCitizenVehicleImpulse,
  panicEvictedCitizenDrivers,
  panicRemoteCitizenWalkers,
  spawnEvictedCitizenDriver,
  stepEvictedCitizenDrivers,
  stepRemoteCitizenRenders,
  upsertRemoteCitizenRender,
  type EvictedCitizenDriver,
  type EvictedDriverConfig,
  type RemoteCitizenRender,
} from './citizen-remote-views.ts';
import {
  CITIZEN_RIG,
  createCitizenVehicleRig,
  dentCitizenVehicleRig,
  drainReadyCitizenImpulses,
  launchCitizenWalkerFall,
  overlapsCarWalkerBox,
  pruneCitizenVehicleRigs,
  queueCitizenImpulse,
  selectNearestCitizenHud,
  stepCitizenVehicleRig,
  stepCitizenWalkerFalls,
  walkerFallShare,
  type CitizenVehicleRig,
  type CitizenWalkerFall,
  type PendingCitizenImpulse,
} from './citizen-vehicle-state.ts';
import { collectCitizenWalkers, type WalkerPoint } from './citizen-walkers.ts';
import type { CoastalPose, CoastalVisitor } from './coastal-people.ts';
import { loadFleetView, type FleetCar, type FleetView } from './fleet-view.ts';
import type { FootHitCandidate, TrafficFootHit } from './town-activity.ts';
export type { CitizenTrafficCar };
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
export interface CitizenInterruptReport extends HitReceipt {
  readonly citizenId: number;
  readonly delayMinutes: number;
  readonly stressHit: number;
  readonly aggressionHit: number;
  readonly damage: number;
  readonly ivx?: number;
  readonly ivz?: number;
  readonly iyr?: number;
}
export interface CitizenActivity {
  readonly group: THREE.Group;
  readonly sim: CitizenSim;
  readonly activeCount: number;
  setOnline(online: boolean): void;
  setDaylight(day: number): void;
  applyServerSnapshot(minute: number, tuples: readonly (readonly number[])[], elapsed: number, simMs?: number, parking?: readonly ParkingPose[], receipts?: OwaCitizensPacket['acceptedHits']): void;
  hitParking(car: CitizenVehicleCollider, impact: CitizenVehicleImpact): void;
  isLotCarParked(lotIndex: number): boolean;
  step(
    totalMinutes: number, elapsed: number, dt: number, observerX: number, observerZ: number,
    obstacles: readonly CitizenObstacle[], timeScale?: number, trafficView?: TrafficPlayback,
  ): readonly CitizenSimEvent[];
  draw(x: number, z: number, seconds: number, camera: THREE.Camera, exhaust?: OfferExhaust): void;
  offerWalkers(offer: CoastalVisitor, keyOffset: number, focusX?: number, focusZ?: number): void;
  collectWalkers(out: WalkerPoint[]): void;
  collectTraffic(out: CitizenTrafficCar[]): void;
  collectColliders(out: CitizenVehicleCollider[]): void;
  checkFootHits(actors: readonly FootHitCandidate[]): TrafficFootHit[];
  nearestHudInfo(x: number, z: number): NearbyCitizenHudInfo | null;
  handleVehicleImpact(citizenId: number, closingSpeed: number, totalMinutes: number, impact?: CitizenVehicleImpact): CitizenInterruptReport | null;
  drainPendingImpulses(): readonly (PendingCitizenImpulse & { citizenId: number })[];
  applySecondary(id: number, vx: number, vz: number, spin: number, dx: number, dz: number): void;
  applyRemoteImpulse(citizenId: number, ivx: number, ivz: number, iyr: number): boolean;
  bumpWalkers(carX: number, carZ: number, carVx: number, carVz: number, carYaw: number, carSpeed: number, totalMinutes: number): CitizenInterruptReport | null;
  checkPlayerBump(carX: number, carZ: number, carSpeed: number, totalMinutes: number): CitizenInterruptReport | null;
  shootCitizenVehicle(origin: Vec3, dir: Vec3, maxDist: number, damage: number, totalMinutes: number): CitizenVehicleShotHit | null;
  shootCitizenWalker(origin: Vec3, dir: Vec3, maxDist: number, damage: number, totalMinutes: number): CitizenWalkerShotHit | null;
  panicWalkersNear(x: number, z: number, radius?: number): number;
  nearestCitizenVehicleDistance(origin: Vec3, dir: Vec3, maxDist: number): number | null;
  wakeParkedVehicle(citizenId: number): boolean;
  releaseParkedVehicle(citizenId: number): boolean;
  reserveCitizen(citizenId: number, reserved: boolean): void;
  claimVehicleForHijack(citizenId: number, totalMinutes?: number): boolean;
  hijackVehicle(citizenId: number, x: number, z: number, yaw: number, wasDriving: boolean, totalMinutes: number, exactPose?: boolean): boolean;
  resetTaken(): void;
  shouldRefreshDriveways(dt: number): boolean;
  dispose(): void;
}
export { selectNearestCitizenHud };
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
  const renderedVehicleIds = new Set<number>();
  const reservedCitizenIds = new Set<number>();
  const walkerVehicleBoxes: WalkerVehicleObstacle[] = [];
  const vehicleViews: FleetCar[] = [];
  const parkingMotion = createParkingMotion(), { displaced } = parkingMotion;
  let hitId = 0;
  const parkedCars: ParkedDestinationCar[] = [];
  const liveHints = new Map<number, PhaseCarHint>();
  const bumpCooldowns = new Map<number, number>();
  const impulseCooldowns = new Map<number, number>();
  const pendingImpulses = new Map<number, PendingCitizenImpulse>();
  const evictedDrivers = new Map<number, EvictedCitizenDriver>();
  const knownWrecked = new Set<number>();
  const vehicleRigs = new Map<number, CitizenVehicleRig>();
  const walkerFalls = new Map<number, CitizenWalkerFall>();
  const walkerHp = new Map<number, number>();
  const walkerFlinches = new Map<number, number>();
  const takenCitizenIds = new Set<number>();
  const takenLotIndices = new Set<number>();
  const parkedHp = new Map<number, number>();
  const parkedWrecked = new Set<number>();
  const poseScratch: CoastalPose = { x: 0, y: 0, z: 0, yaw: 0, stride: 0, walking: false, waiting: false, fallen: 0, flinch: 0 };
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
      for (const [i, car] of parkedCars.entries()) {
        const pose = displaced.get(car.citizenId);
        if (pose) parkedCars[i] = { ...car, x: pose[1], z: pose[2], yaw: pose[3] };
      }
      for (const [id, x, z, yaw] of displaced.values()) {
        const index = -CITIZEN_SHOT.drivewayIdOffset - id, lot = world.houseLots[index];
        if (lot?.car && !takenLotIndices.has(index)) parkedCars.push({ citizenId: id, stallId: id, x, z, yaw, paint: drivewayPaintForTone(lot.tone) });
      }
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
  const isLotCarParkedNow = (lotIndex: number): boolean => {
    if (displaced.has(drivewayColliderId(lotIndex)) || takenLotIndices.has(lotIndex)) return false;
    const primaryId = sim.registry.homePrimaryByLot.get(lotIndex);
    if (primaryId !== undefined && takenCitizenIds.has(primaryId)) return false;
    if (online) {
      if (primaryId !== undefined && remoteVehicleIds.has(primaryId)) return false;
      return isDrivewayCarVisible(sim, lotIndex, remoteMinute);
    }
    return isDrivewayCarVisible(sim, lotIndex, sim.lastTotalMinutes);
  };
  const evCfg: EvictedDriverConfig = {
    kerbSide: CITIZEN_VIEW.evictedKerbSide,
    stepBack: CITIZEN_VIEW.evictedStepBack,
    pauseSeconds: CITIZEN_VIEW.evictedPauseSeconds,
    walkSpeed: CITIZEN_VIEW.evictedWalkSpeed,
    walkSeconds: CITIZEN_VIEW.evictedWalkSeconds,
    lifetimeSeconds: CITIZEN_VIEW.evictedLifetimeSeconds,
  };
  const spawnEvictedDriver = (id: number, x: number, z: number, yaw: number, exactPose = false): void => {
    spawnEvictedCitizenDriver(evictedDrivers, sim.registry, evCfg, id, x, z, yaw, world, exactPose);
  };
  const applyImpact = (
    citizenId: number,
    closingSpeed: number,
    totalMinutes: number,
    impact?: CitizenVehicleImpact,
  ): CitizenInterruptReport | null => {
    const hasImpulse = impact !== undefined && (impact.npcDvx !== 0 || impact.npcDvz !== 0 || impact.npcDyawRate !== 0 || impact.pushX !== 0 || impact.pushZ !== 0);
    const delayMinutes = Math.min(45, Math.round(6 + closingSpeed * 0.9));
    const stressHit = Math.min(35, Math.round(8 + closingSpeed * 0.8));
    const aggressionHit = Math.min(40, Math.round(10 + closingSpeed * 0.95));
    const report = closingSpeed >= 1.5 && !bumpCooldowns.has(citizenId);
    const damage = report ? computeCitizenCrashDamage(closingSpeed) : 0;
    const target = online && damage ? remotes.get(citizenId) : undefined;
    if (target) { dampDamagedCar(target); dampDamagedCar(target.vehicle); }
    if (!online && report) {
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
        if (active && active.inVehicle && !hasImpulse) {
          active.vx *= 0.35; active.vz *= 0.35; active.speed *= 0.35; active.braking = true;
        }
      }
    }
    let queuedImp: PendingCitizenImpulse | undefined;
    if (impact && hasImpulse) {
      if (online) {
        applyRemoteCitizenVehicleImpulse(remotes, citizenId, impact.npcDvx, impact.npcDvz, impact.npcDyawRate, impact.pushX, impact.pushZ);
        queuedImp = queueCitizenImpulse(pendingImpulses, citizenId, impact.npcDvx, impact.npcDvz, impact.npcDyawRate, ++hitId, impact.pushX, impact.pushZ);
        const remote = remotes.get(citizenId);
        if (remote) remote.pendingHit = hitId;
      } else {
        applyCitizenVehicleImpulse(sim, citizenId, impact.npcDvx, impact.npcDvz, impact.npcDyawRate, impact.pushX, impact.pushZ);
      }
      const rig = vehicleRigs.get(citizenId);
      const yaw = online ? remotes.get(citizenId)?.yaw : sim.active.get(citizenId)?.yaw;
      if (rig && yaw !== undefined && impact.forceB > 0) {
        dentCitizenVehicleRig(rig, yaw, impact.forceB, impact.hitNx, impact.hitNz, impact.bias);
      }
    }
    if (!report) {
      if (queuedImp && !impulseCooldowns.has(citizenId)) {
        pendingImpulses.delete(citizenId);
        impulseCooldowns.set(citizenId, 0.05);
        return {
          citizenId, delayMinutes: 0, stressHit: 0, aggressionHit: 0, damage: 0,
          ...queuedImp,
        };
      }
      return null;
    }
    bumpCooldowns.set(citizenId, CITIZEN_VIEW.bumpCooldownSeconds);
    if (queuedImp) {
      pendingImpulses.delete(citizenId);
      impulseCooldowns.set(citizenId, 0.05);
    }
    return {
      citizenId, delayMinutes, stressHit, aggressionHit, damage,
      ...queuedImp, ivx: queuedImp?.ivx ?? impact?.npcDvx, ivz: queuedImp?.ivz ?? impact?.npcDvz, iyr: queuedImp?.iyr ?? impact?.npcDyawRate,
    };
  };
  const stepVehicleRigFor = (
    id: number, x: number, z: number, yaw: number, speed: number, longAccel: number, latAccel: number,
    dt: number, obsX: number, obsZ: number, elapsed: number,
  ): void => {
    let rig = vehicleRigs.get(id);
    if (!rig) {
      rig = createCitizenVehicleRig(elapsed);
      vehicleRigs.set(id, rig);
    }
    const nearFocus = (x - obsX) ** 2 + (z - obsZ) ** 2 <= CITIZEN_RIG.wheelProbeReachSq;
    stepCitizenVehicleRig(rig, world, x, z, yaw, speed, longAccel, latAccel, dt, nearFocus, elapsed);
  };

  return {
    group,
    sim,
    get activeCount() { return online ? remotes.size : sim.active.size; },
    setOnline(next) {
      if (online === next) return;
      online = next;
      parkingMotion.clear();
      evictedDrivers.clear();
      knownWrecked.clear();
      vehicleRigs.clear();
      walkerFalls.clear();
      walkerHp.clear(); walkerFlinches.clear();
      takenCitizenIds.clear();
      reservedCitizenIds.clear();
      takenLotIndices.clear();
      parkedHp.clear(); parkedWrecked.clear();
      impulseCooldowns.clear(); pendingImpulses.clear();
      if (online) {
        sim.active.clear();
        sim.activeVehicleIds.clear();
      } else {
        remotes.clear();
        remoteVehicleIds.clear();
        hasRemoteMinute = false;
      }
    },
    setDaylight(day) { fleet?.setDaylight(day); },
    hitParking(car, hit) { if (parkingMotion.strike(car, hit)) drivewayTimer = CITIZEN_VIEW.drivewayRefreshSeconds; },
    applyServerSnapshot(minute, tuples, elapsed, simMs, parking, receipts) {
      if (parkingMotion.receive(parking)) drivewayTimer = CITIZEN_VIEW.drivewayRefreshSeconds;
      for (const [id, hit] of receipts ?? []) {
        const r = remotes.get(id);
        if (r && r.pendingHit === hit) { r.pendingHit = undefined; }
      }
      remoteMinute = minute;
      hasRemoteMinute = true;
      presentIds.clear();
      remoteVehicleIds.clear();
      for (const tuple of tuples) {
        const snap = decodeCitizenSnapshot(tuple);
        if (!snap) continue;
        presentIds.add(snap.id);
        upsertRemoteCitizenRender(remotes, knownWrecked, evictedDrivers, sim.registry, evCfg, snap, elapsed, world, takenCitizenIds, simMs);
        if (snap.inVehicle) remoteVehicleIds.add(snap.id);
      }
      for (const id of remotes.keys()) {
        if (!presentIds.has(id)) remotes.delete(id);
      }
      if (hasObserver) refreshParkedDestinationCars(lastObserverX, lastObserverZ, remoteMinute);
    },
    isLotCarParked(lotIndex) {
      return isLotCarParkedNow(lotIndex);
    },
    step(totalMinutes, elapsed, dt, observerX, observerZ, obstacles, timeScale = WORLD_CLOCK.defaultScale, trafficView) {
      lastObserverX = observerX;
      lastObserverZ = observerZ;
      hasObserver = true;
      if (sim) {
        for (const [id, cd] of bumpCooldowns) {
          const next = cd - dt;
          if (next <= 0) bumpCooldowns.delete(id); else bumpCooldowns.set(id, next);
        }
        for (const [id, cd] of impulseCooldowns) {
          const next = cd - dt;
          if (next <= 0) impulseCooldowns.delete(id); else impulseCooldowns.set(id, next);
        }
        for (const [id, fl] of walkerFlinches) {
          const next = fl - dt;
          if (next <= 0) walkerFlinches.delete(id); else walkerFlinches.set(id, next);
        }
      }
      buildVehicleBoxesFromAgents(online ? remotes : sim.active, walkerVehicleBoxes);
      stepEvictedCitizenDrivers(evictedDrivers, evCfg, dt, world, walkerVehicleBoxes, obstacles);
      stepCitizenWalkerFalls(walkerFalls, walkerGroundY, dt, (id, fall) => {
        const r = remotes.get(id);
        if (r && !r.inVehicle && !isIndoorPhase(r.phase)) Object.assign(r, { x: fall.x, z: fall.z, yaw: fall.yaw, panicReturning: true });
      });
      if (online) {
        if (!hasRemoteMinute) remoteMinute = totalMinutes;
        for (const rid of reservedCitizenIds) {
          const r = remotes.get(rid);
          if (r && r.inVehicle) { r.vehicle.vx *= 0.65; r.vehicle.vz *= 0.65; r.vehicle.speed *= 0.65; r.vehicle.braking = true; }
        }
        stepRemoteCitizenRenders(remotes, remoteVehicleIds, CITIZEN_VIEW.remoteStaleSeconds, elapsed, dt, world, trafficView);
        trafficView?.rendered?.(remotes);
        for (const r of remotes.values()) {
          if (r.inVehicle) stepVehicleRigFor(r.id, r.x, r.z, r.yaw, r.renderSpeed, r.longAccel, r.latAccel, dt, observerX, observerZ, elapsed);
        }
        pruneCitizenVehicleRigs(vehicleRigs, elapsed);
        if (trafficView?.buffered && stepParkingPlayback(trafficView, displaced, parkedCars, world, isLotCarParkedNow)) {
          drivewayTimer = CITIZEN_VIEW.drivewayRefreshSeconds;
        }
        if (trafficView?.buffered && parkingMotion.advance(trafficView, dt)) drivewayTimer = CITIZEN_VIEW.drivewayRefreshSeconds;
        refreshParkedDestinationCars(observerX, observerZ, remoteMinute);
        return [];
      }
      const events = stepCitizens(sim, world, totalMinutes, elapsed, dt, [{ x: observerX, z: observerZ }], obstacles, timeScale);
      for (const agent of sim.active.values()) {
        if (agent.inVehicle) {
          stepVehicleRigFor(agent.id, agent.x, agent.z, agent.yaw, agent.speed, agent.longAccel, agent.latAccel, dt, observerX, observerZ, elapsed);
        }
        if (agent.wrecked && agent.inVehicle && !knownWrecked.has(agent.id)) {
          knownWrecked.add(agent.id);
          spawnEvictedDriver(agent.id, agent.x, agent.z, agent.yaw);
        }
      }
      pruneCitizenVehicleRigs(vehicleRigs, elapsed);
      refreshParkedDestinationCars(observerX, observerZ, totalMinutes);
      return events;
    },
    draw(x, z, seconds, camera, exhaust) {
      if (!fleet) return;
      vehicleViews.length = 0;
      renderedVehicleIds.clear();
      const maxDistSq = CITIZEN_SIM.despawnRadius * CITIZEN_SIM.despawnRadius;
      if (online) {
        for (const r of remotes.values()) {
          if (!r.inVehicle || takenCitizenIds.has(r.id) || (r.x - x) ** 2 + (r.z - z) ** 2 > maxDistSq) continue;
          if (vehicleViews.length >= CITIZEN_VIEW.capacity) break;
          renderedVehicleIds.add(r.id);
          const rig = vehicleRigs.get(r.id);
          vehicleViews.push({
            structure: rig?.chassis, x: r.x, y: rig ? rig.y : 0, z: r.z, yaw: r.yaw,
            pitch: rig ? rig.pitch : 0, roll: rig ? rig.roll : 0, steer: r.steer, paint: r.paint,
            strobe: false, dim: r.wrecked, charred: r.wrecked, braking: r.braking,
            exhaust: { key: r, speed: r.wrecked ? 0 : Math.max(r.speed, r.renderSpeed) },
          });
        }
      } else {
        for (const agent of sim.active.values()) {
          if (!agent.inVehicle || takenCitizenIds.has(agent.id) || (agent.x - x) ** 2 + (agent.z - z) ** 2 > maxDistSq) continue;
          if (vehicleViews.length >= CITIZEN_VIEW.capacity) break;
          renderedVehicleIds.add(agent.id);
          const rig = vehicleRigs.get(agent.id);
          vehicleViews.push({
            structure: rig?.chassis, x: agent.x, y: rig ? rig.y : 0, z: agent.z, yaw: agent.yaw,
            pitch: rig ? rig.pitch : 0, roll: rig ? rig.roll : 0, steer: agent.steer, paint: agent.profile.paint,
            strobe: false, dim: agent.wrecked, charred: agent.wrecked, braking: agent.braking,
            exhaust: { key: agent, speed: agent.wrecked ? 0 : agent.speed },
          });
        }
      }
      const parkMaxSq = CITIZEN_VIEW.parkedCarReach * CITIZEN_VIEW.parkedCarReach;
      for (const p of parkedCars) {
        if (takenCitizenIds.has(p.citizenId)) continue;
        if (vehicleViews.length >= CITIZEN_VIEW.capacity) break;
        if ((p.x - x) ** 2 + (p.z - z) ** 2 > parkMaxSq) continue;
        const wrecked = parkedWrecked.has(p.citizenId);
        vehicleViews.push({
          x: p.x, y: 0, z: p.z, yaw: p.yaw, pitch: 0, paint: p.paint,
          strobe: false, dim: true, charred: wrecked, braking: false,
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
        id: number, phase: CitizenPhaseKind, x: number, z: number, yaw: number,
        stride: number, walking: boolean, inVehicle: boolean, wrecked: boolean,
      ): void => {
        const profile = sim.registry.citizens[id];
        const seed = profile ? profile.seed : id;
        const slotKey = keyOffset + id;
        const activeFall = walkerFalls.get(id);
        if (activeFall && activeFall.down > 0) {
          if (distSqToFocus(activeFall.x, activeFall.z) > walkerReachSq) return;
          const flinchRem = walkerFlinches.get(id) ?? 0;
          const flinch = flinchRem > 0 ? Math.sin((flinchRem / CITIZEN_SHOT.flinchSeconds) * Math.PI) : 0;
          poseScratch.x = activeFall.x; poseScratch.y = activeFall.y; poseScratch.z = activeFall.z;
          poseScratch.yaw = activeFall.yaw; poseScratch.stride = stride; poseScratch.walking = false; poseScratch.waiting = false;
          poseScratch.fallen = walkerFallShare(activeFall.down, activeFall.duration); poseScratch.flinch = flinch;
          poseScratch.fall = { vx: activeFall.vx, vy: activeFall.vy, vz: activeFall.vz, spin: activeFall.spin, down: activeFall.down, duration: activeFall.duration, groundY: walkerGroundY(activeFall.x, activeFall.z) };
          offer(poseScratch, seed, 'street', slotKey);
          return;
        }
        if (phase === 'sleeping') return;
        const d2 = distSqToFocus(x, z);
        if (inVehicle) {
          if (wrecked || takenCitizenIds.has(id) || d2 > driverReachSq || (fleet !== null && !renderedVehicleIds.has(id))) return;
          const rig = vehicleRigs.get(id);
          poseScratch.x = x; poseScratch.y = rig ? rig.y : 0; poseScratch.z = z;
          poseScratch.yaw = yaw; poseScratch.stride = 0; poseScratch.walking = false; poseScratch.waiting = false; poseScratch.fallen = 0; poseScratch.flinch = 0;
          offer(poseScratch, seed, 'driver', slotKey);
          return;
        }
        if (isIndoorPhase(phase)) {
          if (d2 > indoorReachSq) return;
          const floorY = phase === 'at-home'
            ? (profile ? profile.homeFloorY : 0.12)
            : (profile ? profile.workFloorY : 0.06);
          const role = phase === 'at-work' && profile ? profile.workRole : 'street';
          const flinchRem = walkerFlinches.get(id) ?? 0;
          const flinch = flinchRem > 0 ? Math.sin((flinchRem / CITIZEN_SHOT.flinchSeconds) * Math.PI) : 0;
          poseScratch.x = x; poseScratch.y = floorY; poseScratch.z = z;
          poseScratch.yaw = yaw; poseScratch.stride = 0; poseScratch.walking = false; poseScratch.waiting = true; poseScratch.fallen = 0; poseScratch.flinch = flinch;
          poseScratch.fall = undefined;
          offer(poseScratch, seed, role, slotKey);
          return;
        }
        if (d2 > walkerReachSq) return;
        const flinchRem = walkerFlinches.get(id) ?? 0;
        const flinch = flinchRem > 0 ? Math.sin((flinchRem / CITIZEN_SHOT.flinchSeconds) * Math.PI) : 0;
        poseScratch.x = x; poseScratch.y = walkerGroundY(x, z); poseScratch.z = z;
        poseScratch.yaw = yaw; poseScratch.stride = stride; poseScratch.walking = walking; poseScratch.waiting = !walking; poseScratch.fallen = 0; poseScratch.flinch = flinch;
        poseScratch.fall = undefined;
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
        const fall = walkerFalls.get(-1 - ev.id);
        const flinchRem = walkerFlinches.get(-1 - ev.id) ?? 0;
        const flinch = flinchRem > 0 ? Math.sin((flinchRem / CITIZEN_SHOT.flinchSeconds) * Math.PI) : 0;
        if (fall && fall.down > 0) {
          poseScratch.x = fall.x; poseScratch.y = fall.y; poseScratch.z = fall.z;
          poseScratch.yaw = fall.yaw; poseScratch.stride = ev.stride; poseScratch.walking = false; poseScratch.waiting = false;
          poseScratch.fallen = walkerFallShare(fall.down, fall.duration); poseScratch.flinch = flinch;
          poseScratch.fall = { vx: fall.vx, vy: fall.vy, vz: fall.vz, spin: fall.spin, down: fall.down, duration: fall.duration, groundY: walkerGroundY(fall.x, fall.z) };
        } else {
          poseScratch.x = ev.x; poseScratch.y = walkerGroundY(ev.x, ev.z); poseScratch.z = ev.z;
          poseScratch.yaw = ev.yaw; poseScratch.stride = ev.stride; poseScratch.walking = ev.walking; poseScratch.waiting = !ev.walking; poseScratch.fallen = 0; poseScratch.flinch = flinch;
          poseScratch.fall = undefined;
        }
        offer(poseScratch, ev.seed, 'street', evBase + evIdx);
        evIdx++;
      }
    },
    collectWalkers(out) { collectCitizenWalkers(online, remotes, sim.active, evictedDrivers, walkerFalls, out); },
    collectTraffic(out) { collectCitizenTraffic(online, remotes, sim, out, takenCitizenIds); },
    collectColliders(out) {
      collectCitizenColliders(
        online, remotes, sim, parkedCars, hasObserver, lastObserverX, lastObserverZ,
        CITIZEN_VIEW.parkedColliderReach, out, takenCitizenIds, world, takenLotIndices, isLotCarParkedNow, parkedWrecked,
      );
      for (const c of out) {
        const pose = c.parked && displaced.get(c.id);
        if (pose) { c.vx = pose[4]; c.vz = pose[5]; c.speed = Math.hypot(c.vx, c.vz); }
      }
    },
    checkFootHits(actors) { return checkCitizenFootHits(online, remotes, sim, actors, takenCitizenIds); },
    nearestHudInfo(x, z) { return findNearestCitizenHudInfo(online, remotes, sim, x, z); },
    handleVehicleImpact(citizenId, closingSpeed, totalMinutes, impact) { return applyImpact(citizenId, closingSpeed, totalMinutes, impact); },
    drainPendingImpulses() { return drainReadyCitizenImpulses(pendingImpulses, impulseCooldowns); },
    applySecondary(id, vx, vz, spin, dx, dz) { if (online) applyRemoteCitizenVehicleImpulse(remotes, id, vx, vz, spin, dx, dz); else applyCitizenVehicleImpulse(sim, id, vx, vz, spin, dx, dz); },
    applyRemoteImpulse(citizenId, ivx, ivz, iyr) {
      const r = remotes.get(citizenId);
      if (!r) return false;
      if (r.inVehicle) return applyRemoteCitizenVehicleImpulse(remotes, citizenId, ivx, ivz, iyr);
      const speed = Math.hypot(ivx, ivz);
      if (speed < 1.5) return false;
      return launchCitizenWalkerFall(walkerFalls, citizenId, r.x, walkerGroundY(r.x, r.z), r.z, r.x - ivx * 0.1, r.z - ivz * 0.1, ivx, ivz, speed);
    },
    bumpWalkers(carX, carZ, carVx, carVz, carYaw, carSpeed, totalMinutes) {
      if (carSpeed < 2.2) return null;
      const checkWalker = (id: number, wx: number, wz: number, isCitizen: boolean): CitizenInterruptReport | null => {
        if (!overlapsCarWalkerBox(wx, wz, carX, carZ, carYaw)) return null;
        if (!launchCitizenWalkerFall(walkerFalls, id, wx, walkerGroundY(wx, wz), wz, carX, carZ, carVx, carVz, carSpeed)) return null;
        const hitDmg = Math.round(clamp(carSpeed * IMPACT_RULES.damagePerSpeed, IMPACT_RULES.minDamage, IMPACT_RULES.maxDamage));
        const nextHp = Math.max(0, (walkerHp.get(id) ?? CITIZEN_SHOT.walkerMaxHp) - hitDmg);
        walkerHp.set(id, nextHp);
        const fall = walkerFalls.get(id);
        if (nextHp <= 0) {
          walkerHp.set(id, CITIZEN_SHOT.walkerMaxHp);
          if (fall) {
            fall.down = CITIZEN_RIG.walkerKnockoutSeconds;
            fall.duration = CITIZEN_RIG.walkerKnockoutSeconds;
            fall.grace = CITIZEN_RIG.walkerKnockoutSeconds + CITIZEN_RIG.walkerRecoverGrace;
          }
        }
        if (!isCitizen) return { citizenId: -1, delayMinutes: 0, stressHit: 0, aggressionHit: 0, damage: hitDmg };
        const delayMinutes = Math.min(45, Math.round(10 + carSpeed * 1.1));
        const stressHit = Math.min(35, Math.round(14 + carSpeed * 0.9));
        const aggressionHit = Math.min(40, Math.round(14 + carSpeed));
        if (!online) interruptCitizen(sim, id, delayMinutes, stressHit, aggressionHit, totalMinutes, true);
        return {
          citizenId: id, delayMinutes, stressHit, aggressionHit, damage: 0,
          ivx: fall?.vx, ivz: fall?.vz, iyr: fall?.spin,
        };
      };
      if (online) {
        for (const r of remotes.values()) {
          if (r.inVehicle || isIndoorPhase(r.phase) || r.phase === 'sleeping') continue;
          const hit = checkWalker(r.id, r.x, r.z, true);
          if (hit) return hit;
        }
      } else {
        for (const a of sim.active.values()) {
          if (a.inVehicle || isIndoorPhase(a.phase) || a.phase === 'sleeping') continue;
          const hit = checkWalker(a.id, a.x, a.z, true);
          if (hit) return hit;
        }
      }
      for (const ev of evictedDrivers.values()) {
        const hit = checkWalker(-1 - ev.id, ev.x, ev.z, false);
        if (hit) return hit;
      }
      return null;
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
      return shootCitizenVehicleQuery(
        online, remotes, sim, vehicleRigs, knownWrecked, spawnEvictedDriver, origin, dir, maxDist, damage, totalMinutes,
        parkedCars, takenCitizenIds, parkedHp, parkedWrecked, world, takenLotIndices, isLotCarParkedNow,
      );
    },
    shootCitizenWalker(origin, dir, maxDist, damage, totalMinutes) {
      return shootCitizenWalkerQuery(
        online, remotes, sim, evictedDrivers, walkerFalls, walkerHp, walkerFlinches, walkerGroundY, origin, dir, maxDist, damage, totalMinutes,
      );
    },
    panicWalkersNear(x, z, radius) {
      const evicted = panicEvictedCitizenDrivers(evictedDrivers, x, z, radius);
      if (online) return evicted + panicRemoteCitizenWalkers(remotes, x, z, radius);
      return evicted + panicCitizensNear(sim, x, z, radius, sim.lastTotalMinutes);
    },
    nearestCitizenVehicleDistance(origin, dir, maxDist) {
      return findCitizenVehicleHit(
        online, remotes, sim, origin, dir, maxDist, parkedCars, takenCitizenIds, world, takenLotIndices, isLotCarParkedNow,
      )?.distance ?? null;
    },
    wakeParkedVehicle(citizenId) {
      if (citizenId <= -CITIZEN_SHOT.drivewayIdOffset) {
        const lotIndex = -CITIZEN_SHOT.drivewayIdOffset - citizenId;
        takenLotIndices.add(lotIndex);
        return true;
      }
      takenCitizenIds.add(citizenId);
      for (let i = parkedCars.length - 1; i >= 0; i--) {
        if (parkedCars[i]?.citizenId === citizenId) parkedCars.splice(i, 1);
      }
      return false;
    },
    releaseParkedVehicle(citizenId) {
      if (citizenId <= -CITIZEN_SHOT.drivewayIdOffset) {
        takenLotIndices.delete(-CITIZEN_SHOT.drivewayIdOffset - citizenId);
        return true;
      }
      takenCitizenIds.delete(citizenId);
      if (!online) releaseHijackedCitizen(sim, citizenId);
      return false;
    },
    reserveCitizen(citizenId, reserved) {
      if (citizenId < 0) return;
      if (reserved) reservedCitizenIds.add(citizenId); else reservedCitizenIds.delete(citizenId);
      if (!online) setCitizenReserved(sim, citizenId, reserved);
    },
    claimVehicleForHijack(citizenId, totalMinutes = sim.lastTotalMinutes) {
      reservedCitizenIds.delete(citizenId);
      if (citizenId <= -CITIZEN_SHOT.drivewayIdOffset) { takenLotIndices.add(-CITIZEN_SHOT.drivewayIdOffset - citizenId); return true; }
      takenCitizenIds.add(citizenId);
      for (let i = parkedCars.length - 1; i >= 0; i--) { if (parkedCars[i]?.citizenId === citizenId) parkedCars.splice(i, 1); }
      if (!online) markCitizenHijacked(sim, citizenId, totalMinutes, false);
      return false;
    },
    hijackVehicle(citizenId, x, z, yaw, wasDriving, totalMinutes, exactPose = false) {
      reservedCitizenIds.delete(citizenId);
      if (citizenId <= -CITIZEN_SHOT.drivewayIdOffset) { takenLotIndices.add(-CITIZEN_SHOT.drivewayIdOffset - citizenId); return true; }
      takenCitizenIds.add(citizenId);
      for (let i = parkedCars.length - 1; i >= 0; i--) { if (parkedCars[i]?.citizenId === citizenId) parkedCars.splice(i, 1); }
      if (wasDriving) spawnEvictedDriver(citizenId, x, z, yaw, exactPose);
      if (!online) markCitizenHijacked(sim, citizenId, totalMinutes, wasDriving);
      return false;
    },
    resetTaken() {
      takenCitizenIds.clear(); reservedCitizenIds.clear(); takenLotIndices.clear();
      clearHijackedCitizens(sim);
      parkedHp.clear(); parkedWrecked.clear(); walkerHp.clear(); walkerFlinches.clear();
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
      vehicleRigs.clear();
      walkerFalls.clear();
      walkerHp.clear(); walkerFlinches.clear();
      takenCitizenIds.clear();
      reservedCitizenIds.clear();
      takenLotIndices.clear();
      parkedHp.clear(); parkedWrecked.clear();
      impulseCooldowns.clear(); pendingImpulses.clear();
      fleet?.dispose();
    },
  };
}
