import type * as THREE from 'three';
import { IDLE_INPUT, type CarState } from '../sim/car.ts';
import { isPlayerVehicleId, isSpecialVehicleId, PLAYER_VEHICLES, type SpecialVehicleId } from '../sim/vehicle-catalog.ts';
import type { Chassis } from '../sim/chassis.ts';
import { VEHICLES, type VehicleKind } from '../sim/world/vehicle-contact.ts';
import type { OfferExhaust } from './fx/near-exhaust.ts';
import type { RemoteActorView } from './net-session.ts';
import { paintById, type CarVisual } from './world/car-model.ts';
import { rearMedicalCompartment } from './world/open-world/emergency.ts';
import { loadFleetView, type FleetCar, type FleetView, type FleetViewOptions } from './world/open-world/fleet-view.ts';
import { cachedSpecialVehicleFactory, loadSpecialVehicleFactory } from './world/special-vehicles-loader.ts';

export const REMOTE_VEHICLE_FLEET = {
  capacity: 16,
  boostTopShare: 0.94,
  brakeSpeedFloor: 0.2,
  retryCooldownMs: 3000,
  ambulanceWhiteHex: 0xf4f6f9,
  ambulanceFlashHz: 14,
  ambulanceLampGlow: 2.8,
} as const;

export interface RemoteVehicleModelSpec {
  readonly url: string;
  readonly lightbar: boolean;
  readonly fixedPaint?: number;
}

export const REMOTE_VEHICLE_MODELS: Readonly<Record<VehicleKind, RemoteVehicleModelSpec>> = {
  coupe: { url: PLAYER_VEHICLES.coupe.modelUrl, lightbar: false },
  vantage: { url: PLAYER_VEHICLES.vantage.modelUrl, lightbar: false },
  gt4rs: { url: PLAYER_VEHICLES.gt4rs.modelUrl, lightbar: false },
  gts911: { url: PLAYER_VEHICLES.gts911.modelUrl, lightbar: false },
  gt: { url: PLAYER_VEHICLES.gt.modelUrl, lightbar: false },
  suv: { url: PLAYER_VEHICLES.suv.modelUrl, lightbar: false },
  supercar: { url: PLAYER_VEHICLES.supercar.modelUrl, lightbar: false },
  sedan: { url: 'models/traffic/sedan.glb', lightbar: false },
  cruiser: { url: 'models/traffic/police.glb', lightbar: true },
  ambulance: { url: 'models/traffic/sedan.glb', lightbar: false, fixedPaint: REMOTE_VEHICLE_FLEET.ambulanceWhiteHex },
  jet: { url: 'procedural:jet', lightbar: false },
  ufo: { url: 'procedural:ufo', lightbar: false },
  cart: { url: 'procedural:cart', lightbar: false },
  banana: { url: 'procedural:banana', lightbar: false },
  duck: { url: 'procedural:duck', lightbar: false },
  couch: { url: 'procedural:couch', lightbar: false },
};

export interface RemoteVehicleFleetDeps {
  readonly scene: Pick<THREE.Scene, 'add'>;
  readonly onPrepareRoot?: (group: THREE.Group) => void;
  readonly loadFleet?: (url: string, capacity: number, options?: FleetViewOptions) => Promise<FleetView>;
  readonly makeAmbulanceBox?: () => ReturnType<typeof rearMedicalCompartment>;
  readonly makeSpecialVisual?: (kind: SpecialVehicleId) => CarVisual;
  readonly nowMs?: () => number;
}

export interface LocalParkedVehicle {
  readonly id: number;
  readonly kind: VehicleKind;
  readonly paint: string;
  readonly hp: number;
  readonly driverId: number | null;
  readonly delivery?: { readonly brake: number };
  readonly car: {
    readonly x: number;
    readonly z: number;
    readonly yaw: number;
    readonly speed: number;
    readonly forwardSpeed?: number;
    readonly wheelAngle?: number;
    readonly wheelSpin?: number;
    readonly boosting: boolean;
    readonly structure?: Chassis;
  };
  readonly air: {
    readonly y: number;
    readonly pitch: number;
    readonly roll?: number;
    readonly airborne?: boolean;
  };
}

export interface RemoteVehicleFleet {
  handles(kind: VehicleKind): boolean;
  setDaylight(day: number): void;
  update(
    remotes: readonly RemoteActorView[],
    elapsed: number,
    camera: THREE.Camera,
    exhaustOffer: OfferExhaust | undefined,
    vehicles?: readonly LocalParkedVehicle[],
    heroVeh?: LocalParkedVehicle | null,
  ): void;
  dispose(): void;
}

export function createRemoteVehicleFleet(deps: RemoteVehicleFleetDeps): RemoteVehicleFleet {
  const loadFleet = deps.loadFleet ?? loadFleetView;
  const makeAmbulanceBox = deps.makeAmbulanceBox ?? rearMedicalCompartment;
  const customSpecialVisual = deps.makeSpecialVisual;
  const nowMs = deps.nowMs ?? Date.now;
  let specialFactoryLoading = false;
  let specialFactoryFailedAt: number | null = null;
  const loaded = new Map<VehicleKind, FleetView>();
  const pending = new Set<VehicleKind>();
  const failedAt = new Map<VehicleKind, number>();
  const buckets = new Map<VehicleKind, FleetCar[]>();
  const specialPools = new Map<SpecialVehicleId, CarVisual[]>();
  const specialShown = new Map<SpecialVehicleId, number>();
  const remoteBank = new Map<number, { yaw: number; roll: number }>();
  const ambulanceBoxes: ReturnType<typeof rearMedicalCompartment>[] = [];
  let currentDaylight: number | null = null;
  let lastElapsed: number | null = null;
  const proxyOffsets = new Float32Array(4);
  const proxyCar = {
    forwardSpeed: 0,
    speed: 0,
    wheelAngle: 0,
    wheelSpin: 0,
    boosting: false,
    structure: undefined as Chassis | undefined,
  } as unknown as CarState;

  const ensureLoaded = (kind: VehicleKind): void => {
    if (kind === 'coupe' || isSpecialVehicleId(kind) || loaded.has(kind) || pending.has(kind)) return;
    const prevFail = failedAt.get(kind);
    if (prevFail !== undefined && nowMs() - prevFail < REMOTE_VEHICLE_FLEET.retryCooldownMs) return;
    pending.add(kind);
    const spec = REMOTE_VEHICLE_MODELS[kind];
    void loadFleet(spec.url, REMOTE_VEHICLE_FLEET.capacity, { lightbar: spec.lightbar }).then((fleet) => {
      pending.delete(kind);
      failedAt.delete(kind);
      deps.onPrepareRoot?.(fleet.group);
      deps.scene.add(fleet.group);
      if (currentDaylight !== null) fleet.setDaylight(currentDaylight);
      loaded.set(kind, fleet);
    }).catch(() => {
      pending.delete(kind);
      failedAt.set(kind, nowMs());
    });
  };

  const pushToBucket = (kind: VehicleKind, car: FleetCar): void => {
    let list = buckets.get(kind);
    if (!list) {
      list = [];
      buckets.set(kind, list);
    }
    list.push(car);
  };

  const showSpecial = (
    kind: SpecialVehicleId,
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch: number,
    roll: number,
    speed: number,
    boosting: boolean,
    wrecked: boolean,
    airborne: boolean,
    dt: number,
    wheelAngle = 0,
    structure?: Chassis,
  ): void => {
    let pool = specialPools.get(kind);
    if (!pool) {
      pool = [];
      specialPools.set(kind, pool);
    }
    const idx = specialShown.get(kind) ?? 0;
    let visual = pool[idx];
    if (!visual) {
      const factory = customSpecialVisual ?? cachedSpecialVehicleFactory();
      if (!factory) {
        if (!specialFactoryLoading && (specialFactoryFailedAt === null || nowMs() - specialFactoryFailedAt >= REMOTE_VEHICLE_FLEET.retryCooldownMs)) {
          specialFactoryLoading = true;
          void loadSpecialVehicleFactory()
            .then(() => {
              specialFactoryLoading = false;
              specialFactoryFailedAt = null;
            })
            .catch(() => {
              specialFactoryLoading = false;
              specialFactoryFailedAt = nowMs();
            });
        }
        return;
      }
      visual = factory(kind);
      deps.onPrepareRoot?.(visual.root);
      deps.scene.add(visual.root);
      if (currentDaylight !== null) visual.setDaylight?.(currentDaylight);
      pool.push(visual);
    }
    specialShown.set(kind, idx + 1);
    visual.root.visible = true;
    visual.root.position.set(x, y, z);
    visual.root.rotation.set(pitch, yaw, roll, 'YXZ');
    visual.setWrecked?.(wrecked);
    proxyCar.speed = speed;
    proxyCar.forwardSpeed = speed;
    proxyCar.wheelAngle = wheelAngle;
    proxyCar.wheelSpin = boosting ? 0.5 : 0;
    proxyCar.boosting = boosting;
    proxyCar.structure = structure;
    visual.update(proxyCar, IDLE_INPUT, 30, dt, {
      grounded: !airborne,
      landingSpeed: 0,
      sport: false,
      offsets: proxyOffsets,
      kind,
    });
  };

  return {
    handles(kind) {
      return isSpecialVehicleId(kind) || (kind !== 'coupe' && loaded.has(kind));
    },
    setDaylight(day) {
      currentDaylight = day;
      for (const fleet of loaded.values()) fleet.setDaylight(day);
      for (const pool of specialPools.values()) for (const v of pool) v.setDaylight?.(day);
    },
    update(remotes, elapsed, camera, exhaustOffer, vehicles, heroVeh) {
      const dt = lastElapsed === null ? 1 / 60 : Math.min(0.1, Math.max(1 / 240, elapsed - lastElapsed));
      lastElapsed = elapsed;
      for (const list of buckets.values()) list.length = 0;
      specialShown.clear();
      if (vehicles) {
        for (const v of vehicles) {
          if (heroVeh && v.id === heroVeh.id) continue;
          if (isSpecialVehicleId(v.kind)) {
            showSpecial(
              v.kind, v.car.x, v.air.y, v.car.z, v.car.yaw, v.air.pitch, v.air.roll ?? 0,
              v.car.forwardSpeed ?? v.car.speed, v.car.boosting, v.hp <= 0, Boolean(v.air.airborne),
              dt, v.car.wheelAngle ?? 0, v.car.structure,
            );
            continue;
          }
          if (!isPlayerVehicleId(v.kind) || v.kind === 'coupe') continue;
          ensureLoaded(v.kind);
          if (!loaded.has(v.kind)) continue;
          pushToBucket(v.kind, {
            x: v.car.x,
            y: v.air.y,
            z: v.car.z,
            yaw: v.car.yaw,
            pitch: v.air.pitch,
            structure: v.car.structure,
            paint: paintById(v.paint).colour,
            strobe: false,
            dim: v.hp <= 0,
            charred: v.hp <= 0,
            braking: v.delivery ? v.delivery.brake > 0 : v.car.speed > REMOTE_VEHICLE_FLEET.brakeSpeedFloor && v.driverId === null,
            boosting: v.car.boosting,
            steer: v.car.wheelAngle,
            exhaust: { key: v, speed: v.car.speed },
          });
        }
      }
      let shownAmbulances = 0;
      for (const remote of remotes) {
        if (!remote.driving) continue;
        const kind = remote.vehicleKind ?? 'coupe';
        if (kind === 'coupe') continue;
        if (isSpecialVehicleId(kind)) {
          const boosting = remote.speed > VEHICLES[kind].topSpeed * REMOTE_VEHICLE_FLEET.boostTopShare;
          const airborne = (kind === 'jet' || kind === 'ufo') && remote.player.y > 2.2;
          let roll = 0;
          if (kind === 'jet' || kind === 'ufo') {
            const prev = remoteBank.get(remote.id);
            let dyaw = prev ? remote.player.yaw - prev.yaw : 0;
            while (dyaw > Math.PI) dyaw -= Math.PI * 2;
            while (dyaw < -Math.PI) dyaw += Math.PI * 2;
            const yawRate = dt > 1e-4 ? dyaw / dt : 0;
            const maxRoll = kind === 'jet' ? 0.72 : 0.34;
            const targetRoll = Math.max(-maxRoll, Math.min(maxRoll, -yawRate * 0.46));
            roll = prev ? prev.roll + (targetRoll - prev.roll) * (1 - Math.exp(-6 * dt)) : 0;
            remoteBank.set(remote.id, { yaw: remote.player.yaw, roll });
          }
          showSpecial(
            kind, remote.player.x, remote.player.y, remote.player.z, remote.player.yaw, remote.player.pitch, roll,
            remote.speed, boosting, !remote.player.alive, airborne, dt, remote.steer,
          );
          continue;
        }
        ensureLoaded(kind);
        if (!loaded.has(kind)) continue;
        const spec = REMOTE_VEHICLE_MODELS[kind];
        pushToBucket(kind, {
          x: remote.player.x,
          y: remote.player.y,
          z: remote.player.z,
          yaw: remote.player.yaw,
          pitch: remote.player.pitch,
          paint: spec.fixedPaint ?? paintById(remote.paint).colour,
          strobe: kind === 'cruiser',
          dim: !remote.player.alive,
          headlightsOff: Boolean(remote.loadout?.headlightsOff),
          braking: Boolean(remote.braking),
          boosting: remote.speed > VEHICLES[kind].topSpeed * REMOTE_VEHICLE_FLEET.boostTopShare,
          steer: remote.steer,
          exhaust: { key: remote, speed: remote.speed },
        });
        if (kind === 'ambulance') {
          let box = ambulanceBoxes[shownAmbulances];
          if (!box) {
            box = makeAmbulanceBox();
            deps.onPrepareRoot?.(box.root);
            deps.scene.add(box.root);
            ambulanceBoxes.push(box);
          }
          shownAmbulances += 1;
          box.root.visible = true;
          box.root.position.set(remote.player.x, remote.player.y, remote.player.z);
          box.root.rotation.set(remote.player.pitch, remote.player.yaw, 0, 'YXZ');
          const flash = Math.sin(elapsed * REMOTE_VEHICLE_FLEET.ambulanceFlashHz);
          box.lamps.forEach((lamp, i) => {
            lamp.material.emissive.copy(lamp.material.color);
            lamp.material.emissiveIntensity = remote.player.alive && flash * (i === 0 ? 1 : -1) > 0
              ? REMOTE_VEHICLE_FLEET.ambulanceLampGlow
              : 0;
          });
        }
      }
      for (let i = shownAmbulances; i < ambulanceBoxes.length; i++) {
        const box = ambulanceBoxes[i];
        if (box) box.root.visible = false;
      }
      for (const [kind, pool] of specialPools) {
        const shown = specialShown.get(kind) ?? 0;
        for (let i = shown; i < pool.length; i++) {
          const v = pool[i];
          if (v) v.root.visible = false;
        }
      }
      for (const [kind, fleet] of loaded) {
        fleet.update(buckets.get(kind) ?? [], elapsed, camera, exhaustOffer);
      }
    },
    dispose() {
      for (const fleet of loaded.values()) fleet.dispose();
      for (const box of ambulanceBoxes) box.root.visible = false;
      for (const pool of specialPools.values()) for (const v of pool) v.root.visible = false;
      specialPools.clear();
      specialShown.clear();
      remoteBank.clear();
      ambulanceBoxes.length = 0;
      loaded.clear();
      buckets.clear();
      pending.clear();
      failedAt.clear();
    },
  };
}
