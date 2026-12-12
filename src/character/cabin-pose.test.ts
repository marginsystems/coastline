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
