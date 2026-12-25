import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import type { SimEvent } from '../combat.ts';
import { createRapierPhysics } from '../physics.ts';
import { mulberry32 } from '../rng.ts';
import { createWorld } from '../world.ts';
import { vitrineBayKey } from './commercial-interiors.ts';
import { doorSolids, nearestDoor, shatterDoor, toggleDoor } from './doors.ts';
import {
  blockedByInteriorGlass,
  pushOutOfInteriorGlass,
  rayHitInteriorGlass,
  shatterGlassOnShot,
  shatterInteriorGlass,
} from './interior-glass.ts';
import { MALIBU } from './malibu.ts';
import { pushOutOfSolid } from './roof-geometry.ts';
import type { Push } from './push-geometry.ts';
import { faceToWorld } from './shopfronts.ts';
import { VEHICLES } from './vehicle-contact.ts';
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

    const sunrise = malibu.commercialInteriors.shops.find((s) => s.unit.name === 'Sunrise Rye' && Math.round(s.x) === 15 && Math.round(s.z) === 275);
    assert.ok(sunrise);
    const vitrineBay = sunrise.unit.bays.find((b) => b.vitrine);
    assert.ok(vitrineBay?.vitrine);
    const vitrinePaneId = malibu.commercialInteriors.vitrineGlassByBay.get(vitrineBayKey(sunrise.unit.id, vitrineBay.column));
    assert.ok(vitrinePaneId !== undefined);
    const vitrinePane = malibu.interiorGlass.panes[vitrinePaneId];
    assert.ok(vitrinePane && vitrinePane.kind === 'shop-vitrine');
    const insidePt = faceToWorld(sunrise.unit.face, vitrineBay.vitrine.u, -1.2);
    const outDir = { x: Math.sin(sunrise.unit.face.yaw), y: 0, z: Math.cos(sunrise.unit.face.yaw) };
    const beforeVitrine = world.shotRayDist({ x: insidePt.x, y: 1.5, z: insidePt.z }, outDir, 25);
    assert.ok(beforeVitrine < 2.3, `expected intact shop vitrine to stop bullet, got t=${beforeVitrine}`);
    const vitrineEvents: SimEvent[] = [];
    assert.equal(shatterGlassOnShot(malibu, { x: insidePt.x, y: 1.5, z: insidePt.z }, outDir, beforeVitrine, vitrineEvents), true);
    assert.equal(malibu.interiorGlass.broken[vitrinePane.id], 1);
    assert.ok(vitrineEvents.some((e) => e.kind === 'glass-shatter'));
    const afterVitrine = world.shotRayDist({ x: insidePt.x, y: 1.5, z: insidePt.z }, outDir, 25);
    assert.ok(afterVitrine > 10, `shattered shop vitrine must open to gunfire, got t=${afterVitrine}`);
    assert.equal(world.blockedAt(vitrinePane.x, 0.55, vitrinePane.z, 1.65), null, 'shattered shop vitrine must allow vaulting through');

    const officeWin = malibu.interiorGlass.panes.find((p) => p.kind === 'office-window');
    assert.ok(officeWin, 'expected carved 2F-4F office exterior windows in interiorGlass');
    const onx = Math.sin(officeWin.yaw);
    const onz = Math.cos(officeWin.yaw);
    const oOrigin = { x: officeWin.x - onx * 1.2, y: officeWin.y + 0.9, z: officeWin.z - onz * 1.2 };
    const oDir = { x: onx, y: 0, z: onz };
    const oBefore = world.shotRayDist(oOrigin, oDir, 25);
    assert.ok(oBefore < 1.6, `expected intact 2F-4F office window to stop bullet, got t=${oBefore}`);
    const oEvents: SimEvent[] = [];
    assert.equal(shatterGlassOnShot(malibu, oOrigin, oDir, oBefore, oEvents), true);
    assert.equal(malibu.interiorGlass.broken[officeWin.id], 1);
    assert.ok(oEvents.some((e) => e.kind === 'glass-shatter'));
    const oAfter = world.shotRayDist(oOrigin, oDir, 25);
    assert.ok(oAfter > 10, `shattered 2F-4F office window must open to gunfire, got t=${oAfter}`);
  } finally {
    phys.dispose();
  }
});

test('shop glass meets the real outline of a car, so one can park alongside without being shoved', () => {
  const { interiorGlass } = buildWorld(MALIBU);
  const pane = interiorGlass.panes.find((p) => p.kind === 'shop-vitrine');
  assert.ok(pane);
  const { halfWidth, halfLength, height } = VEHICLES.coupe;
  const reach = Math.hypot(halfWidth, halfLength);
  const nx = Math.sin(pane.yaw), nz = Math.cos(pane.yaw);
  for (const [turn, extent] of [[0, halfLength], [Math.PI / 2, halfWidth]] as const) {
    const pushAt = (gap: number): Push | null => {
      const distance = pane.solid.halfZ + extent + gap;
      return pushOutOfInteriorGlass(interiorGlass, pane.x + nx * distance, pane.z + nz * distance, reach, 0, height, { halfWidth, halfLength, yaw: pane.yaw + turn });
    };
    assert.equal(pushAt(0.05), null);
    const touch = pushAt(-0.05);
    assert.ok(touch && Math.abs(touch.depth - 0.05) < 0.001);
    assert.ok(touch.nx * nx + touch.nz * nz > 0.999);
  }
});

test('skipping panes out of reach finds the same deepest push as testing every pane', () => {
  const { interiorGlass } = buildWorld(MALIBU);
  const random = mulberry32(31);
  let contacts = 0;
  for (let i = 0; i < 3000; i++) {
    const target = interiorGlass.panes[Math.floor(random() * interiorGlass.panes.length)];
    assert.ok(target);
    if (i % 40 === 0) shatterInteriorGlass(interiorGlass, target.id);
    const body = i % 2 ? { yaw: random() * 7, halfWidth: 0.95, halfLength: 2.35 } : undefined;
    const radius = body ? 2.6 : 0.35, bottom = target.y + random() - 0.5;
    const x = target.x + (random() - 0.5) * 7, z = target.z + (random() - 0.5) * 7;
    let deepest = 0;
    for (const pane of interiorGlass.panes) {
      if (interiorGlass.broken[pane.id] === 1) continue;
      deepest = Math.max(deepest, pushOutOfSolid(pane.solid, x, z, radius, bottom, 1.7, body)?.depth ?? 0);
    }
    assert.equal(pushOutOfInteriorGlass(interiorGlass, x, z, radius, bottom, 1.7, body)?.depth ?? 0, deepest);
    if (deepest > 0) contacts++;
  }
  assert.ok(contacts > 500, `${contacts} contacts`);
});
