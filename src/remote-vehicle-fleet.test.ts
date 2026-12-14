import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createPlayerState } from '../sim/player.ts';
import { PLAYER_VEHICLES } from '../sim/vehicle-catalog.ts';
import type { VehicleKind } from '../sim/world/vehicle-contact.ts';
import type { RemoteActorView } from './net-session.ts';
import { createRemoteVehicleFleet, REMOTE_VEHICLE_FLEET, REMOTE_VEHICLE_MODELS } from './remote-vehicle-fleet.ts';
import type { FleetCar, FleetView, FleetViewOptions } from './world/open-world/fleet-view.ts';

function makeDrivingRemote(id: number, vehicleKind: VehicleKind, x: number, z: number, paint = 'red'): RemoteActorView {
  const player = createPlayerState(x, 0, z, 0.5);
  return {
    id,
    owaId: `p-${id}`,
    name: `Driver-${id}`,
    player,
    vehicleId: id,
    driving: true,
    speed: 25,
    paint,
    vehicleKind,
    weapon: null,
    crouched: false,
    ads: false,
    reloading: false,
    reloadProgress: 0,
    ragdoll: false,
    hammerActive: false,
    steer: 0,
    kills: 0,
  };
}

test('remote vehicle fleet lazily loads each non-coupe class GLB and routes driving remotes to the matching model', async () => {
  const added: THREE.Object3D[] = [];
  const prepared: THREE.Group[] = [];
  const loadCalls: { readonly url: string; readonly capacity: number; readonly options?: FleetViewOptions }[] = [];
  const updates = new Map<string, readonly FleetCar[]>();
  const resolvers = new Map<string, (fleet: FleetView) => void>();
  const daylight = new Map<string, number>();

  const makeMockFleet = (url: string): FleetView => ({
    group: new THREE.Group(),
    overlays: [],
    glass: [],
    update(cars) {
      updates.set(url, [...cars]);
    },
    setDaylight(day) {
      daylight.set(url, day);
    },
    dispose() {},
  });

  const fleet = createRemoteVehicleFleet({
    scene: { add: (...objs: THREE.Object3D[]) => { added.push(...objs); return new THREE.Scene(); } },
    onPrepareRoot: (g) => { prepared.push(g); },
    loadFleet: (url, capacity, options) => new Promise<FleetView>((resolve) => {
      loadCalls.push({ url, capacity, options });
      resolvers.set(url, resolve);
    }),
  });

  const camera = new THREE.PerspectiveCamera();
  const coupeRemote = makeDrivingRemote(1, 'coupe', 0, 0);
  const suvRemote = makeDrivingRemote(2, 'suv', 20, 30, 'blue');
  const superRemote = makeDrivingRemote(3, 'supercar', -10, 40, 'red');
  const cruiserRemote = makeDrivingRemote(4, 'cruiser', 5, 15, 'white');
  const ambulanceRemote = makeDrivingRemote(5, 'ambulance', 12, 18, 'silver');

  fleet.update([coupeRemote, suvRemote, superRemote, cruiserRemote, ambulanceRemote], 1, camera, undefined);
  assert.equal(fleet.handles('coupe'), false);
  assert.equal(fleet.handles('suv'), false);
  assert.equal(fleet.handles('supercar'), false);
  assert.equal(loadCalls.length, 4);
  assert.equal(loadCalls[0]?.url, PLAYER_VEHICLES.suv.modelUrl);
  assert.equal(loadCalls[0]?.options?.lightbar, false);
  assert.equal(loadCalls[1]?.url, PLAYER_VEHICLES.supercar.modelUrl);
  assert.equal(loadCalls[1]?.options?.lightbar, false);
  assert.equal(loadCalls[2]?.url, REMOTE_VEHICLE_MODELS.cruiser.url);
  assert.equal(loadCalls[2]?.options?.lightbar, true);
  assert.equal(loadCalls[3]?.url, REMOTE_VEHICLE_MODELS.ambulance.url);
  assert.equal(loadCalls[3]?.options?.lightbar, true);

  fleet.update([coupeRemote, suvRemote, superRemote], 1.1, camera, undefined);
  assert.equal(loadCalls.length, 4);

  for (const [url, resolve] of resolvers) resolve(makeMockFleet(url));
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(fleet.handles('coupe'), false);
  assert.equal(fleet.handles('suv'), true);
  assert.equal(fleet.handles('supercar'), true);
  assert.equal(fleet.handles('cruiser'), true);
  assert.equal(fleet.handles('ambulance'), true);
  assert.equal(added.length, 4);
  assert.equal(prepared.length, 4);
  fleet.setDaylight(0.4);
  assert.deepEqual([...daylight.values()], [0.4, 0.4, 0.4, 0.4]);

  fleet.update([coupeRemote, suvRemote, superRemote, cruiserRemote, ambulanceRemote], 2, camera, undefined);
  assert.equal(updates.get(PLAYER_VEHICLES.suv.modelUrl)?.length, 1);
  assert.equal(updates.get(PLAYER_VEHICLES.suv.modelUrl)?.[0]?.x, 20);
  assert.equal(updates.get(PLAYER_VEHICLES.supercar.modelUrl)?.length, 1);
  assert.equal(updates.get(REMOTE_VEHICLE_MODELS.cruiser.url)?.[0]?.strobe, true);
  assert.equal(updates.get(REMOTE_VEHICLE_MODELS.ambulance.url)?.[0]?.paint, REMOTE_VEHICLE_FLEET.ambulanceWhiteHex);

  fleet.update([coupeRemote], 3, camera, undefined);
  assert.equal(updates.get(PLAYER_VEHICLES.suv.modelUrl)?.length, 0);
  assert.equal(updates.get(PLAYER_VEHICLES.supercar.modelUrl)?.length, 0);
  fleet.dispose();
});
