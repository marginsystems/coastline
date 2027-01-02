import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { IDLE_INPUT } from '../../sim/car.ts';
import { createPlayerState } from '../../sim/player.ts';
import { spawnVehicles } from '../../sim/vehicles.ts';
import { createWorld } from '../../sim/world.ts';
import type { RemoteActorView } from '../net-session.ts';
import { updateParkedFleet } from './actor-rigs-frame.ts';
import { lampLit } from './open-world/fleet-lamps.ts';
import type { FleetCar, FleetView } from './open-world/fleet-view.ts';

test('a coupe nobody is in stands dark, and one with a driver or on its way to you keeps its lights', () => {
  const spots = [0, 10, 20, 30, 40].map((x) => ({ x, z: 0, yaw: 0, kind: 'coupe' as const, paint: 'silver' }));
  const [empty, driven, delivered, rolling, wrecked] = spawnVehicles(spots, createWorld());
  assert.ok(empty && driven && delivered && rolling && wrecked);
  driven.driverId = 7;
  delivered.delivery = { ...IDLE_INPUT, throttle: 1 };
  rolling.car.speed = 5;
  wrecked.hp = 0;
  const friend: RemoteActorView = {
    id: 9, owaId: 'p-9', name: 'Friend', player: createPlayerState(50, 0, 0, 0), vehicleId: 9, driving: true, speed: 20, paint: 'red', vehicleKind: 'coupe',
    weapon: null, crouched: false, ads: false, reloading: false, reloadProgress: 0, ragdoll: false, hammerActive: false, steer: 0, kills: 0,
  };
  const shown: FleetCar[] = [];
  const parkedFleet: FleetView = { group: new THREE.Group(), overlays: [], glass: [], update(cars) { shown.push(...cars); }, setDaylight() {}, dispose() {} };
  updateParkedFleet({
    parkedFleet, parkedList: [], vehicles: [empty, driven, delivered, rolling, wrecked], heroVeh: null, remotes: [friend],
    elapsed: 1, camera: new THREE.PerspectiveCamera(), exhaustOffer: undefined,
  });
  assert.deepEqual(shown.map((car) => ({ x: car.x, head: lampLit(car, 'head'), tail: lampLit(car, 'tail') })), [
    { x: 0, head: false, tail: false },
    { x: 10, head: true, tail: true },
    { x: 20, head: true, tail: true },
    { x: 30, head: false, tail: true },
    { x: 40, head: false, tail: false },
    { x: 50, head: true, tail: true },
  ]);
});
