import { beginBoarding, stepVehicleTransition } from '../../sim/boarding.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, SkinnedMesh, Vector3 } from 'three';
import { createPlayerState, MOVE } from '../../sim/player.ts';
import { driverDoorWorld, driverSeatWorld, findSafeExitSpot, spawnVehicles } from '../../sim/vehicles.ts';
import { createWorld } from '../../sim/world.ts';
import { loadCharacterAssetsFromDisk } from '../../test/character-rig.ts';
import { groundProbeFor } from './ground-probe.ts';
import { CharacterRig } from './character-view.ts';

test('the seated rig fits the cushion, pedal box and steering wheel even on a turned car', async () => {
  const rig = new CharacterRig(await loadCharacterAssetsFromDisk(), new Scene());
  const world = createWorld();
  const [vehicle] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(vehicle);
  vehicle.car.yaw = -1.85;
  const seat = driverSeatWorld(vehicle);
  const player = createPlayerState(seat.x, seat.y, seat.z, vehicle.car.yaw);
  player.mode = { kind: 'driving', vehicleId: vehicle.id };
  for (let i = 0; i < 30; i++) {
    rig.update({
      dt: 1 / 22, player, vehicle, weapon: null, hammerActive: false, hammerSwing: 0,
      activeHeal: null, reloading: false, ads: false, openingChest: false, consuming: false, steerAngle: 0, ground: null,
    });
    if (i === 0 || i === 29) {
      const hair = rig.root.getObjectByName('Hair_short01');
      assert.ok(hair instanceof SkinnedMesh);
      rig.root.updateMatrixWorld(true);
      const v = new Vector3();
      for (let j = 0; j < hair.geometry.getAttribute('position').count; j++) {
        hair.getVertexPosition(j, v).applyMatrix4(hair.matrixWorld);
        assert.ok(v.y < vehicle.air.y + 1.24, String(v.y - vehicle.air.y));
      }
    }
  }
  const local = (name: string) => {
    const bone = rig.root.getObjectByName('DEF-' + name);
    assert.ok(bone);
    const point = bone.getWorldPosition(new Vector3());
    point.sub(new Vector3(vehicle.car.x, vehicle.air.y, vehicle.car.z));
    return point.applyAxisAngle(new Vector3(0, 1, 0), -vehicle.car.yaw);
  };
  assert.ok(local('hips').distanceTo(new Vector3(0.42, 0.47, -0.22)) < 0.04);
  for (const side of ['L', 'R']) {
    const ankle = local('foot' + side);
    assert.ok(ankle.y > 0.32 && ankle.y < 0.39 && ankle.z > 0.3);
    const grip = local('hand' + side);
    assert.ok(grip.distanceTo(new Vector3(side === 'L' ? 0.52 : 0.21, 0.745, 0.175)) < 0.1);
  }
});

test('the outer shoe clears a raised curb even when the exit point itself is on the road', async () => {
  const rig = new CharacterRig(await loadCharacterAssetsFromDisk(), new Scene());
  const world = createWorld();
  const [vehicle] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(vehicle);
  vehicle.car.yaw = 0;
  const seat = driverSeatWorld(vehicle), x = vehicle.car.x, z = vehicle.car.z;
  const player = createPlayerState(seat.x, seat.y, seat.z);
  const ground = (px: number) => vehicle.air.y + (px > x + 1.55 ? 0.16 : 0);
  const shoes = rig.root.getObjectByName('Footwear'), point = new Vector3();
  assert.ok(shoes instanceof SkinnedMesh);
  player.mode = { kind: 'exiting-vehicle', vehicleId: vehicle.id, progress: 0, duration: 1, exitX: x + 1.52, exitZ: z - 0.5, exitY: vehicle.air.y };
  const feet = ['DEF-footL', 'DEF-footR'].map(name => {
    const ankle = rig.root.getObjectByName(name);
    assert.ok(ankle);
    return { ankle, previous: new Vector3() };
  });
  const dt = 1 / 60;
  for (let i = 0; i < 60; i++) {
    stepVehicleTransition(1, player, [vehicle], world, dt, []);
    rig.update({
      dt, player, vehicle, weapon: null, hammerActive: false, hammerSwing: 0, activeHeal: null,
      reloading: false, ads: false, openingChest: false, consuming: false, steerAngle: 0, ground,
    });
    rig.root.updateMatrixWorld(true);
    for (const { ankle, previous } of feet) {
      ankle.getWorldPosition(point);
      if (i === 59) assert.ok(previous.distanceTo(point) < 0.035, ankle.name + ' ' + previous.distanceTo(point));
      previous.copy(point);
    }
    for (let j = 0; j < shoes.geometry.getAttribute('position').count; j++) {
      shoes.getVertexPosition(j, point).applyMatrix4(shoes.matrixWorld);
      assert.ok(point.y >= ground(point.x) - 0.005, i + ' ' + point.toArray());
    }
  }
  assert.equal(player.mode.kind, 'on-foot');
});

test('leaving a parked coupe plants the driver’s first step directly on the Main Street curb', async () => {
  const world = createWorld();
  const [vehicle] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(vehicle);
  Object.assign(vehicle.car, { x: -4.25, z: 188, yaw: Math.PI });
  const seat = driverSeatWorld(vehicle);
  const parking = findSafeExitSpot(vehicle, world, MOVE.standHeight);
  const exit = { x: vehicle.car.x - 1.68, y: vehicle.air.y, z: vehicle.car.z + 0.57 };
  assert.ok(parking.x > exit.x + 0.15);
  const ground = groundProbeFor(world);
  const top = ground(exit.x - 0.14, 0.55, exit.z);
  assert.ok(top !== null && top > exit.y + 0.14);
  const assets = await loadCharacterAssetsFromDisk();
  for (const hz of [22, 60]) {
    const rig = new CharacterRig(assets, new Scene());
    const player = createPlayerState(seat.x, seat.y, seat.z, vehicle.car.yaw);
    player.mode = { kind: 'driving', vehicleId: vehicle.id };
    const shoes = rig.root.getObjectByName('Footwear'), ankle = rig.root.getObjectByName('DEF-footL');
    assert.ok(shoes instanceof SkinnedMesh && ankle);
    const point = new Vector3(), plant = new Vector3();
    for (let i = -10; i < hz * (MOVE.exitSeconds + 0.2); i++) {
      if (i === 0) {
        player.mode = {
          kind: 'exiting-vehicle', vehicleId: vehicle.id, duration: MOVE.exitSeconds,
          progress: 0, exitX: exit.x, exitY: exit.y, exitZ: exit.z,
        };
      }
      if (i >= 0) stepVehicleTransition(1, player, [vehicle], world, 1 / hz, []);
      rig.update({
        dt: 1 / hz, player, vehicle, weapon: null, activeHeal: null, hammerActive: false, hammerSwing: 0,
        reloading: false, ads: false, openingChest: false, consuming: false, steerAngle: 0, ground,
      });
      if (i < hz * MOVE.exitSeconds * 0.5) continue;
      rig.root.updateMatrixWorld(true);
      for (let j = 0; j < shoes.geometry.getAttribute('position').count; j++) {
        shoes.getVertexPosition(j, point).applyMatrix4(shoes.matrixWorld);
        if (point.y > 0.21) continue;
        const y = ground(point.x, 0.55, point.z);
        assert.ok(y !== null && point.y >= y - 0.003, [hz, i, point.y, y].join(' '));
      }
      if (i < hz * MOVE.exitSeconds * 0.775) continue;
      ankle.getWorldPosition(point);
      if (!plant.lengthSq()) plant.copy(point);
      assert.ok(point.y > top + 0.08 && point.y < top + 0.103);
      assert.ok(plant.distanceTo(point) < 0.014, [hz, i, plant.distanceTo(point)].join(' '));
    }
  }
});

test('car exit and entry keep both feet tucked close to the hips without wide splits or frog knees', async () => {
  const assets = await loadCharacterAssetsFromDisk();
  const world = createWorld();
  const [vehicle] = spawnVehicles(world.map.vehicleSpawns, world);
  assert.ok(vehicle);
  vehicle.car.yaw = 0;
  vehicle.air.y = 0;
  const flat = { ...world, groundAt: () => 0, blockedAt: () => null, isDeepWater: () => false };
  const seat = driverSeatWorld(vehicle);
  const door = driverDoorWorld(vehicle, flat);
  const rig = new CharacterRig(assets, new Scene());
  const footL = rig.root.getObjectByName('DEF-footL');
  const footR = rig.root.getObjectByName('DEF-footR');
  const shinL = rig.root.getObjectByName('DEF-shinL');
  const hips = rig.root.getObjectByName('DEF-hips');
  assert.ok(footL && footR && shinL && hips);
  const a = new Vector3(), b = new Vector3(), h = new Vector3(), k = new Vector3();

  const player = createPlayerState(seat.x, 0, seat.z, 0);
  player.mode = { kind: 'exiting-vehicle', vehicleId: vehicle.id, progress: 0, duration: MOVE.exitSeconds, exitX: door.x, exitY: 0, exitZ: door.z };
  let maxExitSpan = 0;
  for (let i = 0; i < 75 && player.mode.kind === 'exiting-vehicle'; i++) {
    stepVehicleTransition(1, player, [vehicle], flat, 1 / 60, []);
    rig.update({ dt: 1 / 60, player, vehicle, weapon: null, activeHeal: null, hammerActive: false, hammerSwing: 0, reloading: false, ads: false, openingChest: false, consuming: false, steerAngle: 0, ground: () => 0 });
    rig.root.updateMatrixWorld(true);
    footL.getWorldPosition(a);
    footR.getWorldPosition(b);
    hips.getWorldPosition(h);
    shinL.getWorldPosition(k);
    maxExitSpan = Math.max(maxExitSpan, Math.hypot(a.x - b.x, a.z - b.z));
    assert.ok(k.y < h.y + 0.26, `exit knee too high ${k.y - h.y}`);
  }
  assert.ok(maxExitSpan < 0.72, `exit foot spread too wide ${maxExitSpan}`);

  vehicle.driverId = null;
  vehicle.doorHold = 1;
  const entrant = createPlayerState(door.x, 0, door.z, -Math.PI * 0.5);
  assert.ok(beginBoarding(1, entrant, vehicle, [vehicle], flat, 0));
  let maxEnterSpan = 0;
  for (let i = 0; i < 120 && entrant.mode.kind === 'entering-vehicle'; i++) {
    stepVehicleTransition(1, entrant, [vehicle], flat, 1 / 60, []);
    rig.update({ dt: 1 / 60, player: entrant, vehicle, weapon: null, activeHeal: null, hammerActive: false, hammerSwing: 0, reloading: false, ads: false, openingChest: false, consuming: false, steerAngle: 0, ground: () => 0 });
    rig.root.updateMatrixWorld(true);
    footL.getWorldPosition(a);
    footR.getWorldPosition(b);
    hips.getWorldPosition(h);
    shinL.getWorldPosition(k);
    maxEnterSpan = Math.max(maxEnterSpan, Math.hypot(a.x - b.x, a.z - b.z));
    assert.ok(k.y < h.y + 0.16, `entry knee too high ${k.y - h.y}`);
  }
  assert.ok(maxEnterSpan < 0.56, `entry foot spread too wide ${maxEnterSpan}`);
});
