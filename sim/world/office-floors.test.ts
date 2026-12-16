import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createRapierPhysics } from '../physics.ts';
import { COMMERCIAL_INTERIOR } from './commercial-layout.ts';
import { stepDoors, toggleDoor } from './doors.ts';
import { MALIBU } from './malibu.ts';
import { OFFICE_FLOOR_SPEC } from './office-floors.ts';
import { faceToWorld } from './shopfronts.ts';
import { TOWER_GEOMETRY } from './tower-tiers.ts';
import { buildWorld, pushOutOfBlocks, surfaceBelow } from './world.ts';

test('office and tower buildings carve walkable multi-story interiors with stairs and 6 interactive doors per floor', async () => {
  await RAPIER.init();
  const world = buildWorld(MALIBU);
  const offices = world.commercialInteriors.officeFloors;

  assert.ok(offices.length >= 50, `expected >= 50 multi-story offices/towers, got ${offices.length}`);

  let totalFloors = 0;
  let totalOfficeDoors = 0;
  for (const office of offices) {
    assert.ok(office.floors.length >= 1 && office.floors.length <= OFFICE_FLOOR_SPEC.maxUpperFloors);
    assert.ok(office.topCarvedY <= Math.min(office.block.height, TOWER_GEOMETRY.podium) - OFFICE_FLOOR_SPEC.capMargin + 1e-3);
    assert.equal(office.flights.length, office.floors.length);

    const archMid = faceToWorld(office.face, (office.archU0 + office.archU1) * 0.5, office.foyerVMax - 0.1);
    assert.equal(pushOutOfBlocks(world, archMid.x, archMid.z, 0.35, COMMERCIAL_INTERIOR.floorY + 0.05, 1.75), null, `office ${office.blockIndex} 1F stairwell arch blocked`);

    const blockData = world.commercialInteriors.blocks.get(office.block);
    assert.ok(blockData);
    assert.ok(blockData.solids.length > blockData.shell.length, 'office interior partitions and slabs must stay in solids only, not exterior shell');
    const firstFloor = office.floors[0];
    if (firstFloor) {
      const conf = firstFloor.rooms.find((r) => r.kind === 'conf');
      if (conf) {
        const cm = faceToWorld(office.face, (conf.u0 + conf.u1) * 0.5, (conf.v0 + conf.v1) * 0.5);
        const shellInConf = blockData.shell.some(
          (s) => s.minX < cm.x && s.maxX > cm.x && s.minZ < cm.z && s.maxZ > cm.z && s.minY <= firstFloor.floorY + 1.0 && s.maxY > firstFloor.floorY + 0.1,
        );
        assert.equal(shellInConf, false, `office ${office.blockIndex} exterior shell must not cover 2F conference room interior`);
      }
    }

    for (const floor of office.floors) {
      totalFloors++;
      assert.equal(floor.rooms.length, 6);
      assert.ok(floor.windowBays.length >= 2, `office ${office.blockIndex} ${floor.floorNumber}F must have front window bays`);
      const sampleBay = floor.windowBays[0];
      if (sampleBay) {
        const winMid = faceToWorld(office.face, (sampleBay.u0 + sampleBay.u1) * 0.5, -0.14);
        const midY = (sampleBay.sillY + sampleBay.headY) * 0.5;
        const shellBlockingWindow = blockData.shell.some(
          (s) => s.minX < winMid.x && s.maxX > winMid.x && s.minZ < winMid.z && s.maxZ > winMid.z && s.minY < midY && s.maxY > midY,
        );
        assert.equal(shellBlockingWindow, false, `office ${office.blockIndex} ${floor.floorNumber}F exterior shell must carve real window opening`);
        const glassCollider = blockData.solids.some(
          (s) => s.minX <= winMid.x && s.maxX >= winMid.x && s.minZ <= winMid.z && s.maxZ >= winMid.z && s.minY < midY && s.maxY > midY,
        );
        assert.equal(glassCollider, true, `office ${office.blockIndex} ${floor.floorNumber}F window bay must keep safety glass collider`);
      }
      for (const room of floor.rooms) {
        totalOfficeDoors++;
        const doorId = world.doors.byTag.get(room.doorTag);
        assert.ok(doorId !== undefined, `missing interior door ${room.doorTag}`);
        const dp = faceToWorld(office.face, room.doorU, room.doorV);
        assert.ok(pushOutOfBlocks(world, dp.x, dp.z, 0.35, floor.floorY + 0.05, 1.75), `closed office door ${room.doorTag} should block`);
      }
    }
  }

  assert.ok(totalFloors >= 150, `expected >= 150 carved upper office floors, got ${totalFloors}`);
  assert.equal(totalOfficeDoors, totalFloors * 6);

  const sample = offices.find((o) => o.floors.length === 3);
  assert.ok(sample, 'expected a 3-upper-floor tower or office building');

  for (const floor of sample.floors) {
    for (const room of floor.rooms) {
      const id = world.doors.byTag.get(room.doorTag);
      assert.ok(id !== undefined);
      toggleDoor(world.doors, id);
    }
  }
  for (let i = 0; i < 120; i++) stepDoors(world.doors, 1 / 120);

  for (const floor of sample.floors) {
    for (const room of floor.rooms) {
      const dp = faceToWorld(sample.face, room.doorU, room.doorV);
      assert.equal(pushOutOfBlocks(world, dp.x, dp.z, 0.35, floor.floorY + 0.05, 1.75), null, `opened office door ${room.doorTag} should allow passage`);
      const insideU = (room.u0 + room.u1) * 0.5;
      const insideV = (room.v0 + room.v1) * 0.5;
      const floorHit = surfaceBelow(world, faceToWorld(sample.face, insideU, insideV).x, floor.floorY + 0.6, faceToWorld(sample.face, insideU, insideV).z, 1.4);
      assert.ok(floorHit !== null && Math.abs(floorHit - floor.floorY) < 0.15, `${room.doorTag} missing floor slab`);
    }
  }

  const phys = createRapierPhysics(RAPIER, world);
  phys.syncStorefronts();

  for (const flight of sample.flights) {
    const goBack = flight.endV < flight.startV;
    const startPt = faceToWorld(sample.face, flight.laneU, flight.startV + (goBack ? 0.45 : -0.45));
    const endPt = faceToWorld(sample.face, flight.laneU, flight.endV + (goBack ? -0.55 : 0.55));
    let px = startPt.x;
    let py = flight.baseY;
    let pz = startPt.z;
    const totalDist = Math.hypot(endPt.x - startPt.x, endPt.z - startPt.z);
    const dirX = (endPt.x - startPt.x) / totalDist;
    const dirZ = (endPt.z - startPt.z) / totalDist;
    for (let s = 0; s < 160; s++) {
      const rem = Math.hypot(endPt.x - px, endPt.z - pz);
      if (rem < 0.25) break;
      const step = Math.min(0.08, rem);
      phys.sync(px, py, pz, 1.78);
      const moved = phys.move(dirX * step, -0.02, dirZ * step);
      px += moved.x;
      py += moved.y;
      pz += moved.z;
      const ground = surfaceBelow(world, px, py + 0.5, pz, 1.2);
      if (ground !== null && ground > py - 0.3) py = ground;
    }
    assert.ok(
      Math.abs(py - flight.topY) < 0.3,
      `expected Rapier stair climb ${flight.fromFloor}F->${flight.toFloor}F to reach ${flight.topY.toFixed(2)}, ended at ${py.toFixed(2)}`,
    );
  }

  phys.dispose();
});
