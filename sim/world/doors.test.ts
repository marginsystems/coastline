import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  blockedByDoors,
  createDoorRegistry,
  doorPromptLabel,
  doorSolids,
  nearestDoor,
  pushOutOfDoors,
  rayHitsDoors,
  stepDoors,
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
