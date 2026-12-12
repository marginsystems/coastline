import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Group, Object3D } from 'three';
import type { PlayerState } from '../../sim/player.ts';
import { createDriverDoorMotion, driverDoorTarget } from './car-door.ts';

const car = { x: 4, z: 8, yaw: Math.PI };

test('the driver door opens before the exit crosses the body and closes after the exit', () => {
  const chassis = new Group();
  const pivot = new Object3D();
  pivot.name = 'DriverDoorPivot';
  chassis.add(pivot);
  const door = createDriverDoorMotion(chassis);
  assert.ok(door);
  const exit: Extract<PlayerState['mode'], { kind: 'exiting-vehicle' }> = {
    kind: 'exiting-vehicle', vehicleId: 1, progress: 0, duration: 0.54, exitX: 2.3, exitY: 0, exitZ: 8,
  };
  door.update(exit, car, 1 / 60);
  assert.ok(pivot.rotation.y === 0);
  exit.progress = 0.39;
  door.update(exit, car, 1 / 60);
  assert.ok(pivot.rotation.y > -1 && pivot.rotation.y < 0);
  for (let i = 0; i < 16; i++) door.update(exit, car, 1 / 60);
  const open = pivot.rotation.y;
  assert.ok(open < -1.25);
  exit.progress = 0.98;
  door.update(exit, car, 1 / 60);
  assert.equal(pivot.rotation.y, open);

  const onFoot = { kind: 'on-foot' } as const;
  door.update(onFoot, car, 1 / 60);
  assert.ok(pivot.rotation.y > open && pivot.rotation.y < 0);
  for (let frame = 0; frame < 60; frame++) door.update(onFoot, car, 1 / 60);
  assert.equal(pivot.rotation.y, 0);
  assert.equal(driverDoorTarget({ ...exit, exitX: 5.7 }, car), 0);
});
