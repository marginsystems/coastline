import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { buildDoorViews } from './door-views.ts';

test('a doorway seen from down the street still has its door, without the small trim', () => {
  const world = buildWorld(MALIBU);
  const door = world.doors.defs.find(({ tag }) => tag === 'warehouse:0:side');
  assert.ok(door);
  const views = buildDoorViews(world.doors, world.storefronts, world.looseMotions);
  const root = views.group.children.find(({ position }) => position.x === door.x && position.z === door.z);
  assert.ok(root);
  const drawn = (): number => {
    let count = 0;
    root.traverseVisible((part) => { if (part instanceof THREE.Mesh) count++; });
    return count;
  };
  views.update(door.x, door.z - 20);
  assert.ok(drawn() > 3);
  views.update(door.x, door.z - 150);
  assert.equal(drawn(), 1);
  views.update(door.x, door.z - 400);
  assert.equal(drawn(), 0);
  views.dispose();
});

test('a glass door far off keeps its framed pane but not its handles', () => {
  const world = buildWorld(MALIBU);
  const door = world.doors.defs.find(({ visual, kind, style }) => visual === 'managed' && kind === 'hinged' && style === 'glass');
  assert.ok(door);
  const views = buildDoorViews(world.doors, world.storefronts, world.looseMotions);
  const root = views.group.children.find(({ position }) => position.x === door.x && position.z === door.z);
  assert.ok(root);
  const depths = (): number[] => {
    const found: number[] = [];
    root.traverseVisible((part) => { if (part instanceof THREE.Mesh) found.push(part.scale.z); });
    return found;
  };
  views.update(door.x, door.z - 20);
  assert.equal(depths().length, 7);
  views.update(door.x, door.z - 150);
  assert.equal(depths().length, 5);
  assert.ok(depths().every((depth) => depth <= door.thickness));
  views.dispose();
});

test('doors in reach anywhere on the map stay cheap to draw', () => {
  const world = buildWorld(MALIBU);
  const views = buildDoorViews(world.doors, world.storefronts, world.looseMotions);
  let most = 0;
  for (let x = -900; x <= 1200; x += 150) for (let z = -700; z <= 700; z += 140) {
    views.update(x, z);
    let count = 0;
    views.group.traverseVisible((part) => { if (part instanceof THREE.Mesh) count++; });
    most = Math.max(most, count);
  }
  assert.ok(most > 0 && most < 90, `${most} door parts`);
});
