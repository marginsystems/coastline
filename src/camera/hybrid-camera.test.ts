import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import * as THREE from 'three';
import { createRapierPhysics } from '../../sim/physics.ts';
import { driverDoorWorld, driverSeatWorld, findSafeExitSpot, spawnVehicles } from '../../sim/vehicles.ts';
import { createPlayerState, MOVE } from '../../sim/player.ts';
import { beginBoarding, stepVehicleTransition } from '../../sim/boarding.ts';
import { createWorld, WORLD_PHYS } from '../../sim/world.ts';
import { CAM, cameraFloorHeight, computeDamageFlinch, createHybridCamera } from './hybrid-camera.ts';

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
    assert.ok(facing.x * Math.sin(vehicle.car.yaw) + facing.z * Math.cos(vehicle.car.yaw) > 0.95);

    for (let step = 12; step <= Math.ceil(MOVE.exitSeconds * 60); step++) {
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

test('the on-foot camera stays clear of the Market shelf and back wall', async () => {
  await RAPIER.init();
  const world = createWorld();
  const market = [...world.malibu.storefronts.values()].find((store) => store.id === 'main-street-market');
  assert.ok(market);
  const shelf = market.solids.find((solid) => solid.maxY === 1.68);
  const backWall = market.wall[2];
  assert.ok(shelf && backWall);
  const player = createPlayerState(shelf.maxX + 0.42, 0, shelf.maxZ - 0.35, 0);
  const camera = new THREE.PerspectiveCamera();
  const rig = createHybridCamera();
  const frame = (left: boolean, ads: boolean) => rig.update(camera, player, null, world, left, ads, 1, false, 0, 0, 0, 1 / 60);

  const physics = createRapierPhysics(RAPIER, world.malibu);
  world.phys = physics;
  try {
    frame(false, false);
    assert.ok(camera.position.x > shelf.maxX + 0.2 && camera.position.x < player.x);
    assert.ok(camera.position.z < player.z - 3);
    assert.ok(camera.getWorldDirection(new THREE.Vector3()).z > 0.99);

    for (let step = 0; step < 60; step++) frame(true, true);
    assert.ok(camera.position.x > player.x + 0.6);
    assert.ok(camera.position.z < player.z - 1.5 && camera.position.z > player.z - 1.7);

    player.x = market.x;
    player.z = backWall.minZ - 0.39;
    player.yaw = Math.PI;
    frame(true, false);
    assert.ok(camera.position.z < backWall.minZ - 0.1 && camera.position.z > player.z);
  } finally {
    physics.dispose();
  }
});

test('the elimination camera frames the ground and restores the aim on respawn', () => {
  const world = createWorld();
  const [spawn] = world.map.vehicleSpawns;
  assert.ok(spawn);
  const player = createPlayerState(spawn.x, world.groundAt(spawn.x, spawn.z), spawn.z, spawn.yaw);
  player.pitch = 0.32;
  const camera = new THREE.PerspectiveCamera(64, 16 / 9);
  const rig = createHybridCamera();
  const direction = new THREE.Vector3();
  const frame = (): void => {
    rig.update(camera, player, null, world, false, false, 1, false, 0, 0, 0, 1 / 60);
    camera.updateMatrixWorld();
  };
  frame();
  const alivePitch = camera.getWorldDirection(direction).y;

  player.alive = false;
  for (let step = 0; step < 60; step++) frame();
  assert.ok(camera.getWorldDirection(direction).y < -0.25);
  const body = new THREE.Vector3(player.x, player.y + 0.12, player.z).project(camera);
  assert.ok(Math.abs(body.x) < 0.35 && Math.abs(body.y) < 0.6);

  player.alive = true;
  frame();
  assert.ok(Math.abs(camera.getWorldDirection(direction).y - alivePitch) < 0.02);
});

test('the on-foot camera stays above sea level while swimming in the ocean', () => {
  const world = createWorld();
  let oceanX = 0;
  let oceanZ = 0;
  let found = false;
  for (let z = 300; z <= 900 && !found; z += 16) {
    for (let x = -400; x <= 400 && !found; x += 24) {
      if (world.isDeepWater(x, z)) {
        oceanX = x;
        oceanZ = z;
        found = true;
      }
    }
  }
  assert.ok(found, 'expected deep Pacific Ocean water sample in Malibu');
  assert.equal(cameraFloorHeight(world, oceanX, oceanZ), Math.max(world.groundAt(oceanX, oceanZ), WORLD_PHYS.seaLevel) + CAM.floorClearance);
  assert.equal(
    cameraFloorHeight({ groundAt: () => -3.5, surfaceAt: () => 'water' }, 0, 0),
    WORLD_PHYS.seaLevel + CAM.floorClearance,
  );
  assert.equal(
    cameraFloorHeight({ groundAt: () => -3.5, surfaceAt: () => 'road' }, 0, 0),
    -3.5 + CAM.floorClearance,
  );

  const player = createPlayerState(oceanX, WORLD_PHYS.seaLevel - 0.6, oceanZ, 0);
  player.swimming = true;
  player.pitch = 0.7;
  const camera = new THREE.PerspectiveCamera(64, 16 / 9);
  const rig = createHybridCamera();
  rig.update(camera, player, null, world, false, false, 1, false, 0, 0, 0, 1 / 60);
  assert.ok(
    camera.position.y >= WORLD_PHYS.seaLevel + CAM.floorClearance - 1e-4,
    `expected camera above ocean surface, got y=${camera.position.y.toFixed(3)}`,
  );
});

test('computeDamageFlinch rolls away from flanking gunfire, amplifies shield breaks, and honors shakeScale', () => {
  const fromRight = computeDamageFlinch(0, 0, 0, -10, 0, 25, false, -1);
  const fromLeft = computeDamageFlinch(0, 0, 0, 10, 0, 25, false, 1);
  assert.ok(fromRight.rollImpulse > 0, `shot from right (-X at yaw=0) should roll positive (left), got ${fromRight.rollImpulse}`);
  assert.ok(fromLeft.rollImpulse < 0, `shot from left (+X at yaw=0) should roll negative (right), got ${fromLeft.rollImpulse}`);
  assert.ok(Math.abs(fromRight.rollImpulse + fromLeft.rollImpulse) < 1e-6);

  const broke = computeDamageFlinch(0, 0, 0, -10, 0, 25, true);
  assert.ok(broke.trauma > fromRight.trauma);
  assert.ok(broke.fovKick > fromRight.fovKick);

  const zero = computeDamageFlinch(0, 0, 0, 5, 5, 0, false);
  assert.deepEqual(zero, { rollImpulse: 0, trauma: 0, fovKick: 0 });

  const world = createWorld();
  const [spawn] = world.map.vehicleSpawns;
  assert.ok(spawn);
  const player = createPlayerState(spawn.x, world.groundAt(spawn.x, spawn.z), spawn.z, 0);
  const camA = new THREE.PerspectiveCamera(64, 16 / 9);
  const camB = new THREE.PerspectiveCamera(64, 16 / 9);
  const rigA = createHybridCamera();
  const rigB = createHybridCamera();
  rigB.setShakeScale(0);
  rigA.update(camA, player, null, world, false, false, 1, false, 0, 0, 0, 1 / 60);
  rigB.update(camB, player, null, world, false, false, 1, false, 0, 0, 0, 1 / 60);
  rigA.flinch?.(player.x - 10, player.z, player.x, player.z, player.yaw, 40, true);
  rigB.flinch?.(player.x - 10, player.z, player.x, player.z, player.yaw, 40, true);
  rigA.update(camA, player, null, world, false, false, 1, false, 0, 0, 0, 1 / 60);
  rigB.update(camB, player, null, world, false, false, 1, false, 0, 0, 0, 1 / 60);
  assert.ok(camA.fov > camB.fov + 0.05, 'flinch should punch camera FOV when shakeScale > 0');
});

test('a manual orbit over the car keeps the driver in frame through boarding', async () => {
  const world = createWorld();
  const [vehicle] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(vehicle);
  const door = driverDoorWorld(vehicle, world);
  const player = createPlayerState(door.x, door.y, door.z, vehicle.car.yaw);
  assert.ok(beginBoarding(1, player, vehicle, [vehicle], world, 0));
  await RAPIER.init();
  const phys = createRapierPhysics(RAPIER, world.malibu);
  world.phys = phys;
  try {
    phys.syncVehicles([{ id: vehicle.id, kind: vehicle.kind, x: vehicle.car.x, y: vehicle.air.y, z: vehicle.car.z, yaw: vehicle.car.yaw }]);
    const camera = new THREE.PerspectiveCamera(64, 16 / 9);
    const rig = createHybridCamera();
    for (let i = 0; i < 60; i++) {
      const offset = Math.min(1, i / 26) * Math.PI / 2;
      rig.update(camera, player, vehicle, world, false, false, 1, false, offset, 0.49, 0, 1 / 60);
      camera.updateMatrixWorld();
      const centre = new THREE.Vector3(door.x, door.y + 1, door.z);
      assert.ok(camera.position.distanceTo(centre) > 2.3);
      assert.ok(Math.abs(centre.project(camera).y) < 0.67);
    }
    assert.ok(camera.position.y > vehicle.air.y + 1.6);
  } finally {
    phys.dispose();
  }
});
