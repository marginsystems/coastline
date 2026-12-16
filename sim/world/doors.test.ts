import assert from 'node:assert/strict';
import { test } from 'node:test';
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
