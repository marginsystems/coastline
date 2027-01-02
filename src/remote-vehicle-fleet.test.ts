import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createPlayerState } from '../sim/player.ts';
import { PLAYER_VEHICLES } from '../sim/vehicle-catalog.ts';
import { VEHICLES, type VehicleKind } from '../sim/world/vehicle-contact.ts';
import type { RemoteActorView } from './net-session.ts';
import { createRemoteVehicleFleet, REMOTE_VEHICLE_FLEET, REMOTE_VEHICLE_MODELS, type LocalParkedVehicle } from './remote-vehicle-fleet.ts';
import { lampLit } from './world/open-world/fleet-lamps.ts';
import type { FleetCar, FleetView, FleetViewOptions } from './world/open-world/fleet-view.ts';

function makeDrivingRemote(
  id: number,
  vehicleKind: VehicleKind,
  x: number,
  z: number,
  paint = 'red',
  overrides: { readonly speed?: number; readonly pitch?: number; readonly braking?: boolean } = {},
): RemoteActorView {
  const player = createPlayerState(x, 0, z, 0.5);
  player.pitch = overrides.pitch ?? 0;
  return {
    id,
    owaId: `p-${id}`,
    name: `Driver-${id}`,
    player,
    vehicleId: id,
    driving: true,
    speed: overrides.speed ?? 25,
    braking: overrides.braking,
    paint,
    vehicleKind,
    weapon: null,
    crouched: false,
    ads: false,
    reloading: false,
    reloadProgress: 0,
    ragdoll: false,
    hammerActive: false,
    steer: 0.27,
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

  fleet.setDaylight(0.25);

  const camera = new THREE.PerspectiveCamera();
  const coupeRemote = makeDrivingRemote(1, 'coupe', 0, 0);
  const suvRemote = makeDrivingRemote(2, 'suv', 20, 30, 'blue', { pitch: 0.18, braking: true, speed: 30 });
  const superRemote = makeDrivingRemote(3, 'supercar', -10, 40, 'red', { speed: 46 });
  const cruiserRemote = makeDrivingRemote(4, 'cruiser', 5, 15, 'white', { speed: VEHICLES.cruiser.topSpeed * 0.96 });
  const ambulanceRemote = makeDrivingRemote(5, 'ambulance', 12, 18, 'silver', { pitch: -0.09 });
  const makeLocalVeh = (id: number, kind: VehicleKind, x: number, z: number, paint: string): LocalParkedVehicle => ({
    id,
    kind,
    paint,
    hp: 350,
    driverId: null,
    car: { x, z, yaw: 0, speed: 0, boosting: false },
    air: { y: 0, pitch: 0 },
  });
  const parkedLocalGt = makeLocalVeh(90, 'gt', 88, -40, 'cream');
  const heroSuv = makeLocalVeh(91, 'suv', 0, 0, 'black');

  fleet.update([coupeRemote, suvRemote, superRemote, cruiserRemote, ambulanceRemote], 1, camera, undefined, [parkedLocalGt, heroSuv], heroSuv);
  assert.equal(fleet.handles('coupe'), false);
  assert.equal(fleet.handles('suv'), false);
  assert.equal(fleet.handles('supercar'), false);
  assert.equal(loadCalls.length, 5);
  assert.equal(loadCalls[0]?.url, PLAYER_VEHICLES.gt.modelUrl);
  assert.equal(loadCalls[1]?.url, PLAYER_VEHICLES.suv.modelUrl);
  assert.equal(loadCalls[1]?.options?.lightbar, false);
  assert.equal(loadCalls[2]?.url, PLAYER_VEHICLES.supercar.modelUrl);
  assert.equal(loadCalls[2]?.options?.lightbar, false);
  assert.equal(loadCalls[3]?.url, REMOTE_VEHICLE_MODELS.cruiser.url);
  assert.equal(loadCalls[3]?.options?.lightbar, true);
  assert.equal(loadCalls[4]?.url, REMOTE_VEHICLE_MODELS.ambulance.url);
  assert.equal(loadCalls[4]?.options?.lightbar, true);

  fleet.update([coupeRemote, suvRemote, superRemote], 1.1, camera, undefined, [parkedLocalGt, heroSuv], heroSuv);
  assert.equal(loadCalls.length, 5);

  for (const [url, resolve] of resolvers) resolve(makeMockFleet(url));
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(fleet.handles('coupe'), false);
  assert.equal(fleet.handles('gt'), true);
  assert.equal(fleet.handles('suv'), true);
  assert.equal(fleet.handles('supercar'), true);
  assert.equal(fleet.handles('cruiser'), true);
  assert.equal(fleet.handles('ambulance'), true);
  assert.equal(added.length, 5);
  assert.equal(prepared.length, 5);
  assert.deepEqual([...daylight.values()], [0.25, 0.25, 0.25, 0.25, 0.25], 'lazy-loaded fleets must inherit cached daylight immediately');
  fleet.setDaylight(0.4);
  assert.deepEqual([...daylight.values()], [0.4, 0.4, 0.4, 0.4, 0.4]);

  fleet.update([coupeRemote, suvRemote, superRemote, cruiserRemote, ambulanceRemote], 2, camera, undefined, [parkedLocalGt, heroSuv], heroSuv);
  assert.equal(updates.get(REMOTE_VEHICLE_MODELS.cruiser.url)?.[0]?.steer, cruiserRemote.steer);
  assert.equal(updates.get(PLAYER_VEHICLES.gt.modelUrl)?.length, 1, 'parked non-hero local GT renders through GT fleet');
  assert.equal(updates.get(PLAYER_VEHICLES.gt.modelUrl)?.[0]?.x, 88);
  assert.equal(updates.get(PLAYER_VEHICLES.suv.modelUrl)?.length, 1, 'hero SUV is excluded from fleet batch');
  assert.equal(updates.get(PLAYER_VEHICLES.suv.modelUrl)?.[0]?.x, 20);
  assert.equal(updates.get(PLAYER_VEHICLES.suv.modelUrl)?.[0]?.pitch, 0.18);
  assert.equal(updates.get(PLAYER_VEHICLES.suv.modelUrl)?.[0]?.braking, true);
  assert.equal(updates.get(PLAYER_VEHICLES.supercar.modelUrl)?.[0]?.boosting, false, '46 m/s cruising supercar must not show boost flames');
  assert.equal(updates.get(REMOTE_VEHICLE_MODELS.cruiser.url)?.[0]?.strobe, true);
  assert.equal(updates.get(REMOTE_VEHICLE_MODELS.cruiser.url)?.[0]?.boosting, true);
  assert.equal(updates.get(REMOTE_VEHICLE_MODELS.ambulance.url)?.[0]?.strobe, true);
  assert.equal(updates.get(REMOTE_VEHICLE_MODELS.ambulance.url)?.[0]?.paint, REMOTE_VEHICLE_FLEET.ambulanceWhiteHex);

  fleet.update([coupeRemote], 3, camera, undefined, [], null);
  assert.equal(updates.get(PLAYER_VEHICLES.suv.modelUrl)?.length, 0);
  assert.equal(updates.get(PLAYER_VEHICLES.supercar.modelUrl)?.length, 0);
  assert.equal(updates.get(REMOTE_VEHICLE_MODELS.ambulance.url)?.length, 0);

  const jetRemote = makeDrivingRemote(8, 'jet', 40, 60, 'white', { speed: 55 });
  fleet.update([jetRemote], 3.1, camera, undefined, [], null);
  await new Promise((resolve) => setTimeout(resolve, 25));
  fleet.update([jetRemote], 3.2, camera, undefined, [], null);
  assert.equal(fleet.handles('jet'), true);
  assert.ok(added.some((obj) => obj.name === 'special-jet'), 'lazy special vehicle chunk attaches on subsequent update');
  fleet.dispose();
});

test('the car you step out of is loaded and compiled before it has to be drawn without you', async () => {
  const added: THREE.Object3D[] = [], order: string[] = [];
  let compiled = (): void => undefined;
  const group = new THREE.Group();
  const fleet = createRemoteVehicleFleet({
    scene: { add: (...objs: THREE.Object3D[]) => { added.push(...objs); return new THREE.Scene(); } },
    onPrepareRoot: () => { order.push('prepare'); },
    compile: (root) => {
      assert.equal(root, group);
      order.push('compile');
      return new Promise<void>((resolve) => { compiled = resolve; });
    },
    loadFleet: async (url) => {
      order.push(url);
      return { group, overlays: [], glass: [], update() {}, setDaylight() {}, dispose() {} };
    },
  });
  const camera = new THREE.PerspectiveCamera();
  const mine = (driverId: number | null): LocalParkedVehicle => ({
    id: 1, kind: 'gt4rs', paint: 'red', hp: 350, driverId, car: { x: 0, z: 0, yaw: 0, speed: 0, boosting: false }, air: { y: 0, pitch: 0 },
  });
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  fleet.update([], 1, camera, undefined, [mine(1)], mine(1));
  await settle();
  assert.deepEqual(order, []);
  fleet.update([], 2, camera, undefined, [mine(null)], mine(null));
  await settle();
  assert.deepEqual(order, [PLAYER_VEHICLES.gt4rs.modelUrl, 'prepare', 'compile']);
  assert.equal(fleet.handles('gt4rs'), false);
  assert.equal(added.length, 0);
  compiled();
  await settle();
  assert.equal(fleet.handles('gt4rs'), true);
  assert.deepEqual(added, [group]);
});

test('a parked car of any class stands dark, and one with a driver or on its way to you keeps its lights', async () => {
  const shown: FleetCar[] = [];
  const fleet = createRemoteVehicleFleet({
    scene: { add: () => new THREE.Scene() },
    loadFleet: async () => ({ group: new THREE.Group(), overlays: [], glass: [], update(cars) { shown.push(...cars); }, setDaylight() {}, dispose() {} }),
  });
  const camera = new THREE.PerspectiveCamera();
  const car = (id: number, change: Partial<LocalParkedVehicle>): LocalParkedVehicle => ({
    id, kind: 'gt', paint: 'red', hp: 350, driverId: null, car: { x: id, z: 0, yaw: 0, speed: 0, boosting: false }, air: { y: 0, pitch: 0 }, ...change,
  });
  const cars = [car(1, {}), car(2, { driverId: 7 }), car(3, { delivery: { brake: 0 } })];
  fleet.update([], 1, camera, undefined, cars, null);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  shown.length = 0;
  fleet.update([makeDrivingRemote(4, 'gt', 4, 0)], 2, camera, undefined, cars, null);
  assert.deepEqual(shown.map((row) => ({ x: row.x, head: lampLit(row, 'head'), tail: lampLit(row, 'tail') })), [
    { x: 1, head: false, tail: false },
    { x: 2, head: true, tail: true },
    { x: 3, head: true, tail: true },
    { x: 4, head: true, tail: true },
  ]);
  fleet.dispose();
});
