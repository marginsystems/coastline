import type * as THREE from 'three';
import { PLAYER_VEHICLES } from '../sim/vehicle-catalog.ts';
import type { VehicleKind } from '../sim/world/vehicle-contact.ts';
import type { OfferExhaust } from './fx/near-exhaust.ts';
import type { RemoteActorView } from './net-session.ts';
import { paintById } from './world/car-model.ts';
import { loadFleetView, type FleetCar, type FleetView, type FleetViewOptions } from './world/open-world/fleet-view.ts';

export const REMOTE_VEHICLE_FLEET = {
  capacity: 16,
  boostSpeed: 38,
  retryCooldownMs: 3000,
  ambulanceWhiteHex: 0xf4f6f9,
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
  ambulance: { url: 'models/traffic/sedan.glb', lightbar: true, fixedPaint: REMOTE_VEHICLE_FLEET.ambulanceWhiteHex },
};

export interface RemoteVehicleFleetDeps {
  readonly scene: Pick<THREE.Scene, 'add'>;
  readonly onPrepareRoot?: (group: THREE.Group) => void;
  readonly loadFleet?: (url: string, capacity: number, options?: FleetViewOptions) => Promise<FleetView>;
  readonly nowMs?: () => number;
}

export interface RemoteVehicleFleet {
  handles(kind: VehicleKind): boolean;
  setDaylight(day: number): void;
  update(remotes: readonly RemoteActorView[], elapsed: number, camera: THREE.Camera, exhaustOffer: OfferExhaust | undefined): void;
  dispose(): void;
}

export function createRemoteVehicleFleet(deps: RemoteVehicleFleetDeps): RemoteVehicleFleet {
  const loadFleet = deps.loadFleet ?? loadFleetView;
  const nowMs = deps.nowMs ?? Date.now;
  const loaded = new Map<VehicleKind, FleetView>();
  const pending = new Set<VehicleKind>();
  const failedAt = new Map<VehicleKind, number>();
  const buckets = new Map<VehicleKind, FleetCar[]>();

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
      loaded.set(kind, fleet);
    }).catch(() => {
      pending.delete(kind);
      failedAt.set(kind, nowMs());
    });
  };

  return {
    handles(kind) {
      return kind !== 'coupe' && loaded.has(kind);
    },
    setDaylight(day) {
      for (const fleet of loaded.values()) fleet.setDaylight(day);
    },
    update(remotes, elapsed, camera, exhaustOffer) {
      for (const list of buckets.values()) list.length = 0;
      for (const remote of remotes) {
        if (!remote.driving) continue;
        const kind = remote.vehicleKind ?? 'coupe';
        if (kind === 'coupe') continue;
        ensureLoaded(kind);
        if (!loaded.has(kind)) continue;
        let list = buckets.get(kind);
        if (!list) {
          list = [];
          buckets.set(kind, list);
        }
        const spec = REMOTE_VEHICLE_MODELS[kind];
        list.push({
          x: remote.player.x,
          y: remote.player.y,
          z: remote.player.z,
          yaw: remote.player.yaw,
          pitch: 0,
          paint: spec.fixedPaint ?? paintById(remote.paint).colour,
          strobe: kind === 'cruiser' || kind === 'ambulance',
          dim: !remote.player.alive || Boolean(remote.loadout?.headlightsOff),
          braking: false,
          boosting: remote.speed > REMOTE_VEHICLE_FLEET.boostSpeed,
          exhaust: { key: remote, speed: remote.speed },
        });
      }
      for (const [kind, fleet] of loaded) {
        fleet.update(buckets.get(kind) ?? [], elapsed, camera, exhaustOffer);
      }
    },
    dispose() {
      for (const fleet of loaded.values()) fleet.dispose();
      loaded.clear();
      buckets.clear();
      pending.clear();
      failedAt.clear();
    },
  };
}
