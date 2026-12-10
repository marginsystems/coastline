import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { driverSeatWorld, findSafeExitSpot, spawnVehicles } from '../../sim/vehicles.ts';
import { createPlayerState, MOVE } from '../../sim/player.ts';
import { stepVehicleTransition } from '../../sim/boarding.ts';
import { createWorld } from '../../sim/world.ts';
import { createHybridCamera } from './hybrid-camera.ts';

for (const hood of [false, true]) {
  test(`the ${hood ? 'hood' : 'chase'} camera blends toward the exit before the player leaves the seat`, () => {
    const world = createWorld();
    const [vehicle] = spawnVehicles(world.map.vehicleSpawns.slice(0, 1), world);
    assert.ok(vehicle);
    const seat = driverSeatWorld(vehicle);
    const player = createPlayerState(seat.x, seat.y, seat.z, vehicle.car.yaw);
    player.mode = { kind: 'driving', vehicleId: vehicle.id };
    const camera = new THREE.PerspectiveCamera();
    const rig = createHybridCamera();
    const frame = (): void => rig.update(camera, player, vehicle, world, false, false, 1, false, 0, 0, 0, 1 / 60);
    frame();
    if (hood) {
      assert.equal(rig.cycleDriveView(), 'hood');
      for (let step = 0; step < 60; step++) frame();
    }
    const drivingCamera = camera.position.clone();

    const exit = findSafeExitSpot(vehicle, world, MOVE.standHeight);
    player.mode = {
      kind: 'exiting-vehicle', vehicleId: vehicle.id, progress: 0,
      duration: MOVE.exitSeconds, exitX: exit.x, exitY: exit.y, exitZ: exit.z,
    };
    frame();
    const firstExitFrame = camera.position.clone();
    for (let step = 0; step < 12; step++) {
      stepVehicleTransition(1, player, [vehicle], world, 1 / 60, []);
      frame();
    }
    const earlyExitFrame = camera.position.clone();
    const facing = camera.getWorldDirection(new THREE.Vector3());
    assert.ok(Math.abs(earlyExitFrame.x - exit.x) < 0.8);
    assert.ok(facing.z < -0.95);

    for (let step = 12; step < 36; step++) {
      stepVehicleTransition(1, player, [vehicle], world, 1 / 60, []);
      frame();
    }
    const travel = drivingCamera.distanceTo(camera.position);
    assert.ok(travel > 1);
    assert.ok(firstExitFrame.distanceTo(drivingCamera) < travel * 0.5);
    assert.ok(earlyExitFrame.distanceTo(camera.position) < 0.1);
    assert.equal(player.mode.kind, 'on-foot');
  });
}
