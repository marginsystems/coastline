import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mulberry32 } from '../rng.ts';
import { pushOutOfSolid, solidContainsPoint } from './roof-geometry.ts';
import type { Footprint } from './vehicle-contact.ts';
import {
  bargeDoorIfSprinting,
  blastDoorsNear,
  blockedByDoors,
  createDoorRegistry,
  doorPromptLabel,
  doorSolids,
  nearestDoor,
  openRollupsNearVehicle,
  pushOutOfDoors,
  rayHitsDoors,
  stepDoors,
  swingAwaySign,
  toggleDoor,
} from './doors.ts';

test('hinged, sliding, and rollup doors block when closed and clear doorway when opened', () => {
  const registry = createDoorRegistry([
    { tag: 'front', kind: 'hinged', label: 'Front Door', x: 0, y: 0, z: 0, yaw: 0, width: 1.2, height: 2.2 },
    { tag: 'market', kind: 'sliding', label: 'Market Doors', x: 20, y: 0, z: 0, yaw: 0, width: 3.8, height: 2.6, doubleLeaf: true },
    { tag: 'garage', kind: 'rollup', label: 'Garage Shutter', x: 40, y: 0, z: 0, yaw: 0, width: 4.0, height: 3.0 },
  ]);

  assert.ok(blockedByDoors(registry, 0, 0.1, 0, 0.35, 1.78));
  assert.ok(pushOutOfDoors(registry, 0, 0.1, 0.35, 0.1, 1.78));
  const closedRay = rayHitsDoors(registry, { x: 0, y: 1.1, z: 3 }, { x: 0, y: 0, z: -1 }, 10);
  assert.ok(closedRay !== null && closedRay.t < 3.1);

  const hit = nearestDoor(registry, 0, 0, 1.4);
  assert.ok(hit && hit.door.id === 0);
  assert.equal(doorPromptLabel(hit.door, hit.state), '[F] Open Front Door');

  assert.equal(toggleDoor(registry, 0), true);
  assert.equal(doorPromptLabel(hit.door, hit.state), '[F] Close Front Door');
  for (let i = 0; i < 40; i++) stepDoors(registry, 1 / 60);

  assert.equal(blockedByDoors(registry, 0, 0.1, 0, 0.35, 1.78), null);
  assert.equal(rayHitsDoors(registry, { x: 0, y: 1.1, z: 3 }, { x: 0, y: 0, z: -1 }, 10), null);

  assert.ok(blockedByDoors(registry, 20, 0.1, 0, 0.35, 1.78));
  assert.equal(toggleDoor(registry, 1), true);
  for (let i = 0; i < 40; i++) stepDoors(registry, 1 / 60);
  assert.equal(blockedByDoors(registry, 20, 0.1, 0, 0.35, 1.78), null);
  const marketDef = registry.defs[1];
  const marketState = registry.states[1];
  assert.ok(marketDef && marketState);
  assert.equal(doorSolids(marketDef, marketState).length, 2);

  assert.ok(blockedByDoors(registry, 40, 0.1, 0, 0.35, 1.78));
  assert.equal(toggleDoor(registry, 2), true);
  assert.equal(registry.activeIds.has(2), true);
  assert.equal(registry.touchedIds.has(2), true);
  for (let i = 0; i < 40; i++) stepDoors(registry, 1 / 60);
  assert.equal(blockedByDoors(registry, 40, 0.1, 0, 0.35, 1.78), null);
  assert.equal(registry.activeIds.size, 0);
  assert.equal(stepDoors(registry, 1 / 60), false);
});

test('hinged doors swing away from the actor on both sides and notify listeners on directional kick', () => {
  const registry = createDoorRegistry([
    { tag: 'front', kind: 'hinged', label: 'Front Door', x: 0, y: 0, z: 0, yaw: 0, width: 1.2, height: 2.2 },
  ]);
  const def = registry.defs[0];
  const state = registry.states[0];
  assert.ok(def && state);

  assert.equal(swingAwaySign(def, 0, 2), -1);
  assert.equal(swingAwaySign(def, 0, -2), 1);

  toggleDoor(registry, 0, 0, 2);
  for (let i = 0; i < 40; i++) stepDoors(registry, 1 / 60);
  const fromPlusZ = doorSolids(def, state)[0];
  assert.ok(fromPlusZ && fromPlusZ.z < -0.2, 'actor on +z must swing door leaf into -z');

  toggleDoor(registry, 0);
  for (let i = 0; i < 40; i++) stepDoors(registry, 1 / 60);
  assert.equal(state.open, 0);

  toggleDoor(registry, 0, 0, -2);
  for (let i = 0; i < 40; i++) stepDoors(registry, 1 / 60);
  const fromMinusZ = doorSolids(def, state)[0];
  assert.ok(fromMinusZ && fromMinusZ.z > 0.2, 'actor on -z must swing door leaf into +z');
});

test('openRollupsNearVehicle, bargeDoorIfSprinting, and blastDoorsNear open doors and bump prop-sync metadata', () => {
  const registry = createDoorRegistry([
    { tag: 'shutter', kind: 'rollup', label: 'Garage Shutter', x: 0, y: 0, z: 0, yaw: 0, width: 4.0, height: 3.0 },
    { tag: 'hinged', kind: 'hinged', label: 'Office Door', x: 20, y: 0, z: 0, yaw: 0, width: 1.1, height: 2.2 },
    { tag: 'elev', kind: 'elevator', label: 'Lobby Elevator', x: 22, y: 0, z: 0, yaw: 0, width: 1.4, height: 2.3 },
  ]);

  const listenerOpens: number[] = [];
  registry.listeners.add((id) => {
    listenerOpens.push(registry.states[id]?.open ?? -1);
  });

  assert.equal(openRollupsNearVehicle(registry, 0, 0, 1.5, Math.PI, 0, false).length, 0);
  assert.equal(openRollupsNearVehicle(registry, 0, 0, 4.5, Math.PI, 18, false).length, 0);
  assert.equal(openRollupsNearVehicle(registry, 0, 0, 4.5, 0, 4, false).length, 0);
  assert.equal(openRollupsNearVehicle(registry, 0, 0, 4.5, Math.PI, 4, false).length, 1);
  assert.equal(registry.states[0]?.targetOpen, true);
  assert.equal(registry.touchedIds.has(0), true);
  assert.ok(registry.revisionVersion >= 1);

  assert.equal(bargeDoorIfSprinting(registry, 20, 0, 0.8, 0, -4.5, false), null);
  assert.equal(bargeDoorIfSprinting(registry, 20, 0, 0.8, 0, -2.0, true), null);
  const barged = bargeDoorIfSprinting(registry, 20, 0, 0.8, 0, -4.5, true);
  assert.ok(barged && barged.id === 1);
  assert.equal(registry.states[1]?.targetOpen, true);
  assert.equal(registry.states[1]?.swingSign, -1);
  assert.ok((registry.states[1]?.open ?? 0) >= 0.24);
  assert.ok(listenerOpens.some((v) => v >= 0.24), 'listener must observe kicked open value');

  const blastReg = createDoorRegistry([
    { tag: 'd0', kind: 'hinged', label: 'Door A', x: 0, y: 0, z: 0, yaw: 0, width: 1.1, height: 2.2 },
    { tag: 'd1', kind: 'rollup', label: 'Garage B', x: 3, y: 0, z: 0, yaw: 0, width: 4.0, height: 3.0 },
    { tag: 'el', kind: 'elevator', label: 'Elevator', x: 1, y: 0, z: 0, yaw: 0, width: 1.4, height: 2.3 },
  ]);
  const blastOpened = blastDoorsNear(blastReg, 0, 1.0, -2.0, 6.0);
  assert.equal(blastOpened.length, 2);
  assert.equal(blastReg.states[0]?.swingSign, 1);
  assert.ok((blastReg.states[0]?.open ?? 0) >= 0.48);
  assert.equal(blastReg.states[2]?.targetOpen, false);
  assert.equal(blastReg.touchedIds.has(0), true);
  assert.equal(blastReg.touchedIds.has(1), true);

  const honkReg = createDoorRegistry([
    { tag: 'h0', kind: 'rollup', label: 'Garage Honk', x: 0, y: 0, z: 0, yaw: 0, width: 4.0, height: 3.0 },
  ]);
  assert.equal(openRollupsNearVehicle(honkReg, 0, 0, 8.2, 0, 0, true).length, 1);
});

test('skipping doors out of reach finds the same contacts as testing every leaf at every opening', () => {
  const kinds = [
    { kind: 'hinged', width: 1.2 }, { kind: 'hinged', width: 2.4 }, { kind: 'sliding', width: 3.8, doubleLeaf: true },
    { kind: 'sliding', width: 2.2 }, { kind: 'rollup', width: 4 },
  ] as const;
  const registry = createDoorRegistry(Array.from({ length: 60 }, (_, i) => ({
    ...kinds[i % kinds.length] ?? kinds[0], tag: `door-${i}`, label: 'Door', x: (i % 10) * 3.1 - 14, y: i % 3 === 0 ? 3 : 0, z: Math.floor(i / 10) * 3.3 - 8, yaw: i * 0.37, height: 2.3,
  })));
  const random = mulberry32(77);
  let pushes = 0, blocks = 0;
  for (let i = 0; i < 8000; i++) {
    for (const state of registry.states) if (random() < 0.05) { state.open = random(); state.swingSign = random() < 0.5 ? -1 : 1; }
    const body: Footprint | undefined = i % 2 ? { yaw: random() * 7, halfWidth: 0.95, halfLength: 2.35 } : undefined;
    const x = random() * 34 - 17, z = random() * 26 - 13, bottom = random() * 4, radius = body ? 2.6 : 0.35;
    const cellsHold = (id: number) => [...registry.cells.values()].some((list) => list.includes(id));
    let deepest = 0, inside = false;
    for (const door of registry.defs) {
      const state = registry.states[door.id];
      assert.ok(state && cellsHold(door.id));
      for (const solid of doorSolids(door, state)) {
        deepest = Math.max(deepest, pushOutOfSolid(solid, x, z, radius, bottom, 1.7, body)?.depth ?? 0);
        inside ||= solidContainsPoint(solid, x, bottom, z, 0.35, 1.7);
      }
    }
    assert.equal(pushOutOfDoors(registry, x, z, radius, bottom, 1.7, body)?.depth ?? 0, deepest);
    assert.equal(blockedByDoors(registry, x, bottom, z, 0.35, 1.7) !== null, inside);
    if (deepest > 0) pushes++;
    if (inside) blocks++;
  }
  assert.ok(pushes > 1000 && blocks > 200, `${pushes} pushes and ${blocks} blocked points`);
});
