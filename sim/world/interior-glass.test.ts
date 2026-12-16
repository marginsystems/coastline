import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import type { SimEvent } from '../combat.ts';
import { createRapierPhysics } from '../physics.ts';
import { createWorld } from '../world.ts';
import { doorSolids, nearestDoor, shatterDoor, toggleDoor } from './doors.ts';
import {
  blockedByInteriorGlass,
  rayHitInteriorGlass,
  shatterGlassOnShot,
  shatterInteriorGlass,
} from './interior-glass.ts';
import { MALIBU } from './malibu.ts';
import { blastWorldDoors } from './world-doors.ts';
import { buildWorld, pushOutOfBlocks } from './world.ts';

test('shooting glass doors and 2F-4F office conference glass shatters panes, clears Rapier and analytic colliders, and emits glass-shatter events', async () => {
  await RAPIER.init();
  const world = createWorld(buildWorld(MALIBU));
  const malibu = world.malibu;
  const phys = createRapierPhysics(RAPIER, malibu);
  world.phys = phys;
  try {
    const woodDoor = malibu.doors.defs.find((d) => d.style === 'wood');
    assert.ok(woodDoor);
    assert.equal(shatterDoor(malibu.doors, woodDoor.id), false, 'wood doors must not shatter');

    const glassDoor = malibu.doors.defs.find((d) => d.style === 'glass' && !d.storefrontId && d.kind === 'hinged');
    assert.ok(glassDoor, 'expected a hinged glass door without storefrontId');
    const nx = Math.sin(glassDoor.yaw);
    const nz = Math.cos(glassDoor.yaw);
    const origin = { x: glassDoor.x + nx * 2.0, y: glassDoor.y + 1.1, z: glassDoor.z + nz * 2.0 };
    const dir = { x: -nx, y: 0, z: -nz };

    const blockedEvents: SimEvent[] = [];
    assert.equal(shatterGlassOnShot(malibu, origin, dir, 1.0, blockedEvents), false, 'glass behind closer solid wall must not shatter');
    assert.equal(malibu.doors.states[glassDoor.id]?.shattered, false);

    const shotDist = world.shotRayDist(origin, dir, 10);
    assert.ok(shotDist < 2.2, `expected ray to hit intact glass door, got t=${shotDist}`);
    const doorEvents: SimEvent[] = [];
    assert.equal(shatterGlassOnShot(malibu, origin, dir, shotDist, doorEvents), true);
    const glassState = malibu.doors.states[glassDoor.id];
    assert.ok(glassState && glassState.shattered === true);
    assert.equal(doorSolids(glassDoor, glassState).length, 0);
    assert.equal(toggleDoor(malibu.doors, glassDoor.id), null);
    assert.notEqual(nearestDoor(malibu.doors, glassDoor.x, glassDoor.y, glassDoor.z)?.door.id, glassDoor.id);
    assert.ok(doorEvents.some((e) => e.kind === 'glass-shatter'));

    const postDoorDist = world.shotRayDist(origin, dir, 2.3);
    assert.ok(postDoorDist > 2.25, `shattered glass door collider must disable in Rapier, got t=${postDoorDist}`);

    assert.ok(malibu.interiorGlass.panes.length >= 200, `expected >= 200 office conference glass panes, got ${malibu.interiorGlass.panes.length}`);
    const pane = malibu.interiorGlass.panes[0];
    assert.ok(pane);
    const pnx = Math.sin(pane.yaw);
    const pnz = Math.cos(pane.yaw);
    assert.ok(blockedByInteriorGlass(malibu.interiorGlass, pane.x, pane.y + 0.5, pane.z, 0.35, 1.75));
    assert.ok(pushOutOfBlocks(malibu, pane.x, pane.z, 0.35, pane.y + 0.5, 1.75));

    const paneOrigin = { x: pane.x + pnx * 1.4, y: pane.y + 1.2, z: pane.z + pnz * 1.4 };
    const paneDir = { x: -pnx, y: 0, z: -pnz };
    const paneHit = rayHitInteriorGlass(malibu.interiorGlass, paneOrigin, paneDir, 5);
    assert.ok(paneHit && paneHit.pane.id === pane.id);

    const paneEvents: SimEvent[] = [];
    assert.equal(shatterGlassOnShot(malibu, paneOrigin, paneDir, paneHit.t, paneEvents), true);
    assert.equal(malibu.interiorGlass.broken[pane.id], 1);
    assert.equal(shatterInteriorGlass(malibu.interiorGlass, pane.id), false);
    assert.equal(blockedByInteriorGlass(malibu.interiorGlass, pane.x, pane.y + 0.5, pane.z, 0.35, 1.75), null);
    assert.equal(rayHitInteriorGlass(malibu.interiorGlass, paneOrigin, paneDir, 5), null);
    assert.ok(paneEvents.some((e) => e.kind === 'glass-shatter'));

    const rapierPost = world.shotRayDist(paneOrigin, paneDir, 1.8);
    assert.ok(rapierPost > 1.75, `shattered conference glass collider must disable in Rapier, got t=${rapierPost}`);

    const secondPane = malibu.interiorGlass.panes[1];
    assert.ok(secondPane);
    const blastEvents: SimEvent[] = [];
    const edgeOffset = secondPane.solid.halfX + 0.5;
    const edgeX = secondPane.x + secondPane.solid.cos * edgeOffset;
    const edgeZ = secondPane.z - secondPane.solid.sin * edgeOffset;
    const blasted = blastWorldDoors(malibu, edgeX, secondPane.y + 1.0, edgeZ, 1.0, blastEvents);
    assert.ok(blasted >= 1, 'blast reaching pane near edge must shatter wide conference glass even if centre is outside radius');
    assert.equal(malibu.interiorGlass.broken[secondPane.id], 1);
    assert.ok(blastEvents.some((e) => e.kind === 'glass-shatter'));
  } finally {
    phys.dispose();
  }
});
