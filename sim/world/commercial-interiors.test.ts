import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createRapierPhysics } from '../physics.ts';
import { COMMERCIAL_INTERIOR, rectFromFace, rectsOverlap } from './commercial-layout.ts';
import { stepDoors, toggleDoor } from './doors.ts';
import { MALIBU } from './malibu.ts';
import { faceToWorld, planShopStreet } from './shopfronts.ts';
import { buildWorld, pushOutOfBlocks, surfaceBelow } from './world.ts';
import { tryInteractDoor } from './world-doors.ts';

test('all 86 commercial blocks, 826 retail shops, and 61 office/tower roof elevators are accessible in TS and Rapier physics', async () => {
  await RAPIER.init();
  const world = buildWorld(MALIBU);
  const ci = world.commercialInteriors;
  const street = planShopStreet(world);
  const nonCafeUnits = street.units.filter((u) => !world.standaloneInteriors.has(u.face.block));

  assert.equal(ci.blocks.size, 86);
  assert.equal(ci.shops.length, nonCafeUnits.length);
  assert.equal(ci.lobbies.length, 61);
  assert.equal(ci.kioskSolids.length, 61);
  assert.ok(ci.shops.filter((s) => s.depth >= 5.0).length >= 790, 'corner cavity fitting should preserve full depth for >= 790 shops');
  assert.ok(ci.vitrineGlassByBay.size >= 900, 'carved shop vitrines should register breakable interiorGlass panes');
  const beanShore = ci.shops.find((s) => s.unit.name === 'Bean Shore Coffee' && Math.round(s.x) === 15 && Math.round(s.z) === 275);
  assert.ok(beanShore && beanShore.depth >= 5.0 && beanShore.uMax - beanShore.uMin >= 8.0, 'Bean Shore Coffee corner shop must keep a full room');

  for (const b of ci.blocks.values()) {
    const rects = b.shops.map((s) => rectFromFace(s.unit.face, s.uMin, s.uMax, -s.depth, -COMMERCIAL_INTERIOR.wall));
    for (let i = 0; i < rects.length; i++) {
      const a = rects[i];
      if (!a) continue;
      for (let j = i + 1; j < rects.length; j++) {
        const other = rects[j];
        if (!other) continue;
        assert.equal(rectsOverlap(a, other, 0), false, `shop cavities ${i} and ${j} overlap`);
      }
    }
  }

  const slidingShop = ci.shops.find((s) => s.unit.sliding);
  const hingedShop = ci.shops.find((s) => !s.unit.sliding);
  assert.ok(slidingShop && hingedShop);

  for (const s of ci.shops) {
    const id = world.doors.byTag.get(s.doorTag);
    assert.ok(id !== undefined, `missing door for ${s.doorTag}`);
    const atDoor = faceToWorld(s.unit.face, s.doorU, 0.08);
    assert.ok(pushOutOfBlocks(world, atDoor.x, atDoor.z, 0.35, s.floorY + 0.05, 1.75), `closed door ${s.doorTag} should block`);
  }

  const phys = createRapierPhysics(RAPIER, world);
  for (const sample of [slidingShop, hingedShop]) {
    const id = world.doors.byTag.get(sample.doorTag);
    assert.ok(id !== undefined);
    const outside = faceToWorld(sample.unit.face, sample.doorU, 1.1);
    const inside = faceToWorld(sample.unit.face, sample.doorU, -1.2);
    phys.sync(outside.x, sample.floorY + 0.05, outside.z, 1.78);
    const blocked = phys.move(inside.x - outside.x, 0, inside.z - outside.z);
    const closedDist = Math.hypot(outside.x + blocked.x - inside.x, outside.z + blocked.z - inside.z);
    assert.ok(closedDist > 0.4, `Rapier closed door ${sample.doorTag} should block entry (dist=${closedDist.toFixed(2)})`);

    toggleDoor(world.doors, id);
    for (let i = 0; i < 120; i++) stepDoors(world.doors, 1 / 120);
    phys.syncStorefronts();
    phys.sync(outside.x, sample.floorY + 0.05, outside.z, 1.78);
    const walked = phys.move(inside.x - outside.x, 0, inside.z - outside.z);
    const openDist = Math.hypot(outside.x + walked.x - inside.x, outside.z + walked.z - inside.z);
    assert.ok(openDist < 0.25, `Rapier opened door ${sample.doorTag} should allow entry (dist=${openDist.toFixed(2)})`);
  }

  for (const s of ci.shops) {
    const id = world.doors.byTag.get(s.doorTag);
    if (id !== undefined && !world.doors.states[id]?.targetOpen) toggleDoor(world.doors, id);
  }
  for (const l of ci.lobbies) {
    if (l.doorTag) {
      const id = world.doors.byTag.get(l.doorTag);
      if (id !== undefined) toggleDoor(world.doors, id);
    }
  }
  for (let i = 0; i < 120; i++) stepDoors(world.doors, 1 / 120);

  for (const s of ci.shops) {
    const atDoor = faceToWorld(s.unit.face, s.doorU, 0);
    const inside = faceToWorld(s.unit.face, s.doorU, -Math.min(1.2, (s.depth + COMMERCIAL_INTERIOR.wall) * 0.5));
    assert.equal(pushOutOfBlocks(world, atDoor.x, atDoor.z, 0.35, s.floorY + 0.05, 1.75), null, `${s.doorTag} door blocked when open`);
    assert.equal(pushOutOfBlocks(world, inside.x, inside.z, 0.35, s.floorY + 0.05, 1.75), null, `${s.doorTag} interior blocked`);
  }

  const events: Parameters<typeof tryInteractDoor>[3] = [];
  for (const l of ci.lobbies) {
    if (l.hasOwnLobby) {
      const atDoor = faceToWorld({ x: l.faceX, z: l.faceZ, yaw: l.yaw }, l.doorU, 0);
      assert.equal(pushOutOfBlocks(world, atDoor.x, atDoor.z, 0.35, l.floorY + 0.05, 1.75), null, `lobby ${l.blockIndex} door blocked`);
    }
    assert.equal(pushOutOfBlocks(world, l.lobbyElevator.standX, l.lobbyElevator.standZ, 0.35, l.lobbyElevator.standY, 1.75), null);
    assert.equal(pushOutOfBlocks(world, l.roofElevator.standX, l.roofElevator.standZ, 0.35, l.roofElevator.standY, 1.75), null);
    const roofFloor = surfaceBelow(world, l.roofElevator.standX, l.roofElevator.standY + 0.5, l.roofElevator.standZ, 2.0);
    assert.ok(roofFloor !== null && Math.abs(roofFloor - l.roofElevator.y) < 0.25, `lobby ${l.blockIndex} roof elevator missing floor`);
  }

  const sampleLobby = ci.lobbies.find((l) => l.hasOwnLobby);
  assert.ok(sampleLobby);
  const landedRoof: { y: number }[] = [];
  const wentUp = tryInteractDoor(
    world,
    { x: sampleLobby.lobbyElevator.standX, y: sampleLobby.lobbyElevator.standY, z: sampleLobby.lobbyElevator.standZ },
    null,
    events,
    (t) => { landedRoof.push({ y: t.y }); },
  );
  assert.equal(wentUp, true);
  assert.ok((landedRoof[0]?.y ?? 0) > 14);

  const landedLobby: { y: number }[] = [];
  const wentDown = tryInteractDoor(
    world,
    { x: sampleLobby.roofElevator.standX, y: sampleLobby.roofElevator.standY, z: sampleLobby.roofElevator.standZ },
    null,
    events,
    (t) => { landedLobby.push({ y: t.y }); },
  );
  assert.equal(wentDown, true);
  assert.ok(landedLobby[0] !== undefined && landedLobby[0].y < 1);

  phys.dispose();
});
