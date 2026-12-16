import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createRapierPhysics } from '../physics.ts';
import { stepDoors, toggleDoor } from './doors.ts';
import { MALIBU } from './malibu.ts';
import { HOUSE_PLANS, HOUSE_STYLES, type HouseStyle } from './neighborhoods.ts';
import { lotLocalToWorld, RESIDENCE_INTERIOR, RESIDENCE_LAYOUTS } from './residence-interiors.ts';
import { buildWorld, pushOutOfBlocks, surfaceBelow } from './world.ts';
import { tryInteractDoor } from './world-doors.ts';

test('all 889 suburban residences across all 9 styles have working F front doors, garage shutters, walk-in interiors, stairs, and apartment roof elevators', async () => {
  await RAPIER.init();
  const world = buildWorld(MALIBU);
  const ri = world.residenceInteriors;

  assert.equal(ri.lots.length, world.houseLots.length);
  assert.ok(ri.lots.length > 800);

  const byStyle = new Map<HouseStyle, { plain?: typeof ri.lots[number]; mirrored?: typeof ri.lots[number] }>();
  for (const item of ri.lots) {
    const layout = RESIDENCE_LAYOUTS[item.lot.style];
    assert.ok(world.doors.byTag.has(item.frontDoorTag), `missing front door for lot ${item.lotIndex}`);
    if (layout.garage) {
      assert.ok(item.garageDoorTag && world.doors.byTag.has(item.garageDoorTag), `missing garage door for lot ${item.lotIndex}`);
    } else {
      assert.equal(item.garageDoorTag, null);
    }
    if (layout.secondFloorY && layout.stair) {
      assert.equal(item.ramps.length, 1, `missing stair ramp for lot ${item.lotIndex}`);
    }
    if (layout.apartments) {
      assert.ok(item.lobbyElevTag && world.doors.byTag.has(item.lobbyElevTag), `missing lobby elevator for lot ${item.lotIndex}`);
      assert.ok(item.roofElevTag && world.doors.byTag.has(item.roofElevTag), `missing roof elevator for lot ${item.lotIndex}`);
    }
    let pair = byStyle.get(item.lot.style);
    if (!pair) {
      pair = {};
      byStyle.set(item.lot.style, pair);
    }
    if (item.lot.mirrored) {
      if (!pair.mirrored) pair.mirrored = item;
    } else if (!pair.plain) {
      pair.plain = item;
    }
  }
  assert.equal(byStyle.size, HOUSE_STYLES.length);

  const phys = createRapierPhysics(RAPIER, world);
  for (const style of HOUSE_STYLES) {
    const pair = byStyle.get(style);
    assert.ok(pair?.plain && pair?.mirrored, `missing unmirrored or mirrored sample for ${style}`);
    const layout = RESIDENCE_LAYOUTS[style];
    for (const sample of [pair.plain, pair.mirrored]) {
      const tag = `${style}${sample.lot.mirrored ? ':mirrored' : ':plain'}`;
      const fId = world.doors.byTag.get(sample.frontDoorTag);
      assert.ok(fId !== undefined, `missing front door for ${tag}`);

      const outside = lotLocalToWorld(sample.lot, layout.door.u, layout.door.front + 1.0);
      const inside = lotLocalToWorld(sample.lot, layout.door.u, layout.door.front - 1.3);
      const y = layout.door.step + 0.05;

      const atDoor = lotLocalToWorld(sample.lot, layout.door.u, layout.door.front + 0.04);
      assert.ok(pushOutOfBlocks(world, atDoor.x, atDoor.z, 0.35, y, 1.72), `closed front door ${tag} should block`);

      phys.sync(outside.x, y, outside.z, 1.78);
      const blocked = phys.move(inside.x - outside.x, 0, inside.z - outside.z);
      const closedDist = Math.hypot(outside.x + blocked.x - inside.x, outside.z + blocked.z - inside.z);
      assert.ok(closedDist > 0.4, `Rapier closed front door ${tag} should block (dist=${closedDist.toFixed(2)})`);

      toggleDoor(world.doors, fId);
      for (let i = 0; i < 120; i++) stepDoors(world.doors, 1 / 120);
      phys.syncStorefronts();
      phys.sync(outside.x, y, outside.z, 1.78);
      const walked = phys.move(inside.x - outside.x, 0, inside.z - outside.z);
      const openDist = Math.hypot(outside.x + walked.x - inside.x, outside.z + walked.z - inside.z);
      assert.ok(openDist < 0.28, `Rapier opened front door ${tag} should allow entry (dist=${openDist.toFixed(2)})`);
      assert.equal(pushOutOfBlocks(world, inside.x, inside.z, 0.35, RESIDENCE_INTERIOR.floorY + 0.05, 1.72), null, `${tag} interior blocked`);

      if (sample.garageDoorTag && layout.garage) {
        const gMass = HOUSE_PLANS[style].masses.find((m) => m.part === 'garage');
        assert.ok(gMass);
        const gMid = (gMass.u0 + gMass.u1) * 0.5;
        const gId = world.doors.byTag.get(sample.garageDoorTag);
        assert.ok(gId !== undefined);
        const gOut = lotLocalToWorld(sample.lot, gMid, gMass.front + 1.0);
        const gIn = lotLocalToWorld(sample.lot, gMid, gMass.front - 1.6);

        phys.sync(gOut.x, 0.1, gOut.z, 1.78);
        const gBlocked = phys.move(gIn.x - gOut.x, 0, gIn.z - gOut.z);
        assert.ok(Math.hypot(gOut.x + gBlocked.x - gIn.x, gOut.z + gBlocked.z - gIn.z) > 0.4, `closed garage ${tag} should block`);

        toggleDoor(world.doors, gId);
        for (let i = 0; i < 120; i++) stepDoors(world.doors, 1 / 120);
        phys.syncStorefronts();
        phys.sync(gOut.x, 0.1, gOut.z, 1.78);
        const gWalked = phys.move(gIn.x - gOut.x, 0, gIn.z - gOut.z);
        assert.ok(Math.hypot(gOut.x + gWalked.x - gIn.x, gOut.z + gWalked.z - gIn.z) < 0.28, `opened garage ${tag} should clear`);
      }

      for (const intTag of sample.interiorDoorTags) {
        const iId = world.doors.byTag.get(intTag);
        assert.ok(iId !== undefined, `missing interior door ${intTag}`);
        const def = world.doors.defs[iId];
        assert.ok(def);
        assert.ok(pushOutOfBlocks(world, def.x, def.z, 0.35, RESIDENCE_INTERIOR.floorY + 0.05, 1.72), `closed interior door ${intTag} should block`);
        toggleDoor(world.doors, iId);
        for (let i = 0; i < 120; i++) stepDoors(world.doors, 1 / 120);
        assert.equal(pushOutOfBlocks(world, def.x, def.z, 0.35, RESIDENCE_INTERIOR.floorY + 0.05, 1.72), null, `opened interior door ${intTag} should allow passage`);
      }

      if (layout.secondFloorY && layout.stair) {
        assert.equal(sample.ramps.length, 1, `${tag} should have interior stairs`);
        const top = lotLocalToWorld(sample.lot, layout.stair.u, layout.stair.back + 0.2);
        const floor = surfaceBelow(world, top.x, layout.secondFloorY + 0.5, top.z, 1.2);
        assert.ok(floor !== null && Math.abs(floor - layout.secondFloorY) < 0.35, `${tag} stair top missing surface`);
        const mainMass = HOUSE_PLANS[style].masses.find((m) => m.part === 'main');
        const upperMass = HOUSE_PLANS[style].masses.find((m) => m.part === 'upper');
        const slabMass = style === 'modern' && upperMass ? upperMass : mainMass;
        assert.ok(slabMass);
        const stU0 = layout.stair.u - (RESIDENCE_INTERIOR.stairWidth * 0.5 + 0.08);
        if (stU0 - (slabMass.u0 + RESIDENCE_INTERIOR.wall) > 0.5) {
          const leftPt = lotLocalToWorld(sample.lot, (slabMass.u0 + RESIDENCE_INTERIOR.wall + stU0) * 0.5, (layout.stair.back + layout.stair.front) * 0.5);
          const leftFloor = surfaceBelow(world, leftPt.x, layout.secondFloorY + 0.5, leftPt.z, 1.2);
          assert.ok(leftFloor !== null && Math.abs(leftFloor - layout.secondFloorY) < 0.35, `${tag} 2F slab left of stairwell missing`);
        }
        if (style === 'modern' && upperMass) {
          const overhang = lotLocalToWorld(sample.lot, (upperMass.u0 + upperMass.u1) * 0.5, upperMass.front - 0.7);
          const overhangFloor = surfaceBelow(world, overhang.x, layout.secondFloorY + 0.5, overhang.z, 1.2);
          assert.ok(overhangFloor !== null && Math.abs(overhangFloor - layout.secondFloorY) < 0.35, `${tag} modern upper front overhang slab missing`);
          const stairMid = lotLocalToWorld(sample.lot, layout.stair.u, (layout.stair.back + layout.stair.front) * 0.5);
          assert.equal(pushOutOfBlocks(world, stairMid.x, stairMid.z, 0.3, layout.secondFloorY - 0.1, 0.6), null, `${tag} modern stairwell headroom blocked`);
        }
      }
    }
  }

  const apt = byStyle.get('apartments')?.plain;
  assert.ok(apt && apt.lobbyElevPos && apt.roofElevPos);
  const events: Parameters<typeof tryInteractDoor>[3] = [];
  const upTarget: number[] = [];
  const wentUp = tryInteractDoor(
    world,
    { x: apt.lobbyElevPos.x, y: apt.lobbyElevPos.y + 0.1, z: apt.lobbyElevPos.z },
    null,
    events,
    (t) => { upTarget.push(t.y); },
  );
  assert.equal(wentUp, true);
  assert.ok((upTarget[0] ?? 0) >= 9.0);
  const downTarget: number[] = [];
  const wentDown = tryInteractDoor(
    world,
    { x: apt.roofElevPos.x, y: apt.roofElevPos.y + 0.1, z: apt.roofElevPos.z },
    null,
    events,
    (t) => { downTarget.push(t.y); },
  );
  assert.equal(wentDown, true);
  assert.ok(downTarget[0] !== undefined && downTarget[0] < 1.0);

  const allHouses = world.houseLots.flatMap((l) => l.solids.map((s) => s.bounds));
  for (const lot of world.houseLots) {
    for (const strip of [...lot.hedges, ...lot.walls]) {
      const hitsHouse = allHouses.some(
        (h) => strip.minX < h.maxX && strip.maxX > h.minX && strip.minZ < h.maxZ && strip.maxZ > h.minZ,
      );
      assert.equal(hitsHouse, false, `hedge or garden wall on ${lot.style} lot must not intersect any building interior`);
    }
  }

  phys.dispose();
});
