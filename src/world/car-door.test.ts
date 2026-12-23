import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Object3D } from 'three';
import type { PlayerState } from '../../sim/player.ts';
import { createDoorMotion, createDoorMotions, createDriverDoorMotion, doorHandle, doorTarget, driverDoorTarget, modeForVehicleDoor } from './car-door.ts';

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

test('driver door reset snaps pivot closed and modeForVehicleDoor isolates non-matching vehicleIds', () => {
  const chassis = new Group();
  const pivot = new Object3D();
  pivot.name = 'DriverDoorPivot';
  chassis.add(pivot);
  const door = createDriverDoorMotion(chassis);
  assert.ok(door);
  const exitOther: Extract<PlayerState['mode'], { kind: 'exiting-vehicle' }> = {
    kind: 'exiting-vehicle', vehicleId: 9, progress: 0.5, duration: 0.54, exitX: 2.3, exitY: 0, exitZ: 8,
  };
  assert.equal(driverDoorTarget(modeForVehicleDoor(exitOther, 1), car, false), 0);
  assert.ok(driverDoorTarget(modeForVehicleDoor(exitOther, 9), car, false) < -1.25);
  for (let i = 0; i < 20; i++) door.update(exitOther, car, 1 / 60);
  assert.ok(pivot.rotation.y < -1.2);
  door.reset();
  assert.equal(pivot.rotation.y, 0);
});

test('doorHandle follows per-vehicle hinge geometry and falls back to coupe defaults', () => {
  const coupeClosed = doorHandle(0, 'coupe');
  const defaultClosed = doorHandle(0);
  assert.deepEqual(coupeClosed, defaultClosed);
  const gt4Closed = doorHandle(0, 'gt4rs');
  const suvClosed = doorHandle(0, 'suv');
  assert.ok(gt4Closed.x > coupeClosed.x);
  assert.ok(gt4Closed.y < coupeClosed.y);
  assert.ok(suvClosed.y > coupeClosed.y);
  const gt4Open = doorHandle(-1.36, 'gt4rs');
  assert.ok(gt4Open.x > gt4Closed.x + 0.9);
});

test('createDriverDoorMotion extracts a hinged procedural driver door when DriverDoorPivot is absent', () => {
  const chassis = new Group();
  const bodyMat = new MeshStandardMaterial({ name: 'Paint' });
  const bodyGeo = new BoxGeometry(1.9, 1.0, 4.4, 6, 4, 12);
  bodyGeo.translate(0, 0.72, 0);
  const originalGeo = bodyGeo;
  const bodyMesh = new Mesh(bodyGeo, bodyMat);
  bodyMesh.name = 'Body';
  chassis.add(bodyMesh);
  const wheels = [
    { x: -0.82, z: 1.3, rear: false },
    { x: 0.82, z: 1.3, rear: false },
    { x: -0.82, z: -1.2, rear: true },
    { x: 0.82, z: -1.2, rear: true },
  ];
  const door = createDriverDoorMotion(chassis, wheels);
  assert.ok(door);
  assert.equal(door.pivot.name, 'DriverDoorPivot');
  assert.notEqual(bodyMesh.geometry, originalGeo);
  assert.ok(door.pivot.position.x > 0.75);
  const exit: Extract<PlayerState['mode'], { kind: 'exiting-vehicle' }> = {
    kind: 'exiting-vehicle', vehicleId: 1, progress: 0.4, duration: 0.54, exitX: 2.3, exitY: 0, exitZ: 8,
  };
  for (let i = 0; i < 20; i++) door.update(exit, car, 1 / 60);
  assert.ok(door.pivot.rotation.y < -1.2);
});

test('passenger-side boarding swings a mirrored passenger door and leaves the driver door shut', () => {
  const chassis = new Group();
  const bodyGeo = new BoxGeometry(1.9, 1.0, 4.4, 6, 4, 12);
  bodyGeo.translate(0, 0.72, 0);
  const bodyMesh = new Mesh(bodyGeo, new MeshStandardMaterial({ name: 'Paint' }));
  bodyMesh.name = 'Body';
  chassis.add(bodyMesh);
  const wheels = [
    { x: -0.82, z: 1.3, rear: false },
    { x: 0.82, z: 1.3, rear: false },
    { x: -0.82, z: -1.2, rear: true },
    { x: 0.82, z: -1.2, rear: true },
  ];
  const driver = createDoorMotion(chassis, 1, wheels);
  const passenger = createDoorMotion(chassis, -1, wheels);
  assert.ok(driver && passenger);
  assert.equal(passenger.pivot.name, 'PassengerDoorPivot');
  assert.ok(passenger.pivot.position.x < -0.75);
  let passengerVerts = 0;
  passenger.pivot.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    node.geometry.computeBoundingBox();
    const box = node.geometry.boundingBox;
    assert.ok(box && box.max.x < 0);
    passengerVerts += node.geometry.getAttribute('position').count;
  });
  assert.ok(passengerVerts > 0);
  const board: Extract<PlayerState['mode'], { kind: 'entering-vehicle' }> = {
    kind: 'entering-vehicle', vehicleId: 1, phase: 'board', progress: 0.3, duration: 1, path: [], remaining: 0, held: 0,
    open: false, retreat: false, seat: { x: 0, y: 0, z: 0, yaw: 0 }, startYaw: 0, doorX: 0, doorY: 0, doorZ: 0, side: -1, cross: 0,
  };
  assert.equal(driverDoorTarget(board, car), 0);
  assert.ok(doorTarget(board, car, -1) < -1);
  for (let i = 0; i < 30; i++) {
    driver.update(board, car, 1 / 60);
    passenger.update(board, car, 1 / 60);
  }
  assert.equal(driver.pivot.rotation.y, 0);
  assert.ok(passenger.pivot.rotation.y > 1);
});

test('both doors are cut on separate frames, driver side first', async () => {
  const chassis = new Group();
  chassis.add(new Mesh(new BoxGeometry(1.92, 1.1, 4.4, 8, 6, 16), new MeshStandardMaterial()));
  const wheels = [-0.8, 0.8].flatMap((x) => [{ x, z: 1.35, rear: false }, { x, z: -1.35, rear: true }]);
  const names = (): string[] => ['DriverDoorPivot', 'PassengerDoorPivot'].filter((name) => chassis.getObjectByName(name));
  const doors = createDoorMotions(chassis, wheels);
  assert.deepEqual(names(), ['DriverDoorPivot']);
  assert.equal((await doors).length, 2);
  assert.deepEqual(names(), ['DriverDoorPivot', 'PassengerDoorPivot']);
});
