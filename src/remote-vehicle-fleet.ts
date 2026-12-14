import type * as THREE from 'three';
import { isPlayerVehicleId, PLAYER_VEHICLES } from '../sim/vehicle-catalog.ts';
import type { Chassis } from '../sim/chassis.ts';
import { VEHICLES, type VehicleKind } from '../sim/world/vehicle-contact.ts';
import type { OfferExhaust } from './fx/near-exhaust.ts';
import type { RemoteActorView } from './net-session.ts';
import { paintById } from './world/car-model.ts';
import { rearMedicalCompartment } from './world/open-world/emergency.ts';
import { loadFleetView, type FleetCar, type FleetView, type FleetViewOptions } from './world/open-world/fleet-view.ts';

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
  gt: { url: PLAYER_VEHICLES.gt.modelUrl, lightbar: false },
  suv: { url: PLAYER_VEHICLES.suv.modelUrl, lightbar: false },
  supercar: { url: PLAYER_VEHICLES.supercar.modelUrl, lightbar: false },
  sedan: { url: 'models/traffic/sedan.glb', lightbar: false },
  cruiser: { url: 'models/traffic/police.glb', lightbar: true },
  ambulance: { url: 'models/traffic/sedan.glb', lightbar: false, fixedPaint: REMOTE_VEHICLE_FLEET.ambulanceWhiteHex },
};

export interface RemoteVehicleFleetDeps {
  readonly scene: Pick<THREE.Scene, 'add'>;
  readonly onPrepareRoot?: (group: THREE.Group) => void;
  readonly loadFleet?: (url: string, capacity: number, options?: FleetViewOptions) => Promise<FleetView>;
  readonly makeAmbulanceBox?: () => ReturnType<typeof rearMedicalCompartment>;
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
    readonly boosting: boolean;
    readonly structure?: Chassis;
  };
  readonly air: {
    readonly y: number;
    readonly pitch: number;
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
  const nowMs = deps.nowMs ?? Date.now;
  const loaded = new Map<VehicleKind, FleetView>();
  const pending = new Set<VehicleKind>();
  const failedAt = new Map<VehicleKind, number>();
  const buckets = new Map<VehicleKind, FleetCar[]>();
  const ambulanceBoxes: ReturnType<typeof rearMedicalCompartment>[] = [];
  let currentDaylight: number | null = null;

  const ensureLoaded = (kind: VehicleKind): void => {
    if (kind === 'coupe' || loaded.has(kind) || pending.has(kind)) return;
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

  return {
    handles(kind) {
      return kind !== 'coupe' && loaded.has(kind);
    },
    setDaylight(day) {
      currentDaylight = day;
      for (const fleet of loaded.values()) fleet.setDaylight(day);
    },
    update(remotes, elapsed, camera, exhaustOffer, vehicles, heroVeh) {
      for (const list of buckets.values()) list.length = 0;
      if (vehicles) {
        for (const v of vehicles) {
          if (!isPlayerVehicleId(v.kind) || v.kind === 'coupe' || (heroVeh && v.id === heroVeh.id)) continue;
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
            exhaust: { key: v, speed: v.car.speed },
          });
        }
      }
      let shownAmbulances = 0;
      for (const remote of remotes) {
        if (!remote.driving) continue;
        const kind = remote.vehicleKind ?? 'coupe';
        if (kind === 'coupe') continue;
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
          dim: !remote.player.alive || Boolean(remote.loadout?.headlightsOff),
          braking: Boolean(remote.braking),
          boosting: remote.speed > VEHICLES[kind].topSpeed * REMOTE_VEHICLE_FLEET.boostTopShare,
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
      for (const [kind, fleet] of loaded) {
        fleet.update(buckets.get(kind) ?? [], elapsed, camera, exhaustOffer);
      }
    },
    dispose() {
      for (const fleet of loaded.values()) fleet.dispose();
      for (const box of ambulanceBoxes) box.root.visible = false;
      ambulanceBoxes.length = 0;
      loaded.clear();
      buckets.clear();
      pending.clear();
      failedAt.clear();
    },
  };
}
