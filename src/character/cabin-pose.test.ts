import { stepVehicleTransition } from '../../sim/boarding.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, SkinnedMesh, Vector3 } from 'three';
import { createPlayerState } from '../../sim/player.ts';
import { driverSeatWorld, spawnVehicles } from '../../sim/vehicles.ts';
import { createWorld } from '../../sim/world.ts';
import { loadCharacterAssetsFromDisk } from '../../test/character-rig.ts';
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
