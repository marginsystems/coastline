import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { BEACH_CAMP } from '../../../sim/world/beach-camps.ts';
import { knockLoose } from '../../../sim/world/loose-props.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld, sandSurfaceHeight } from '../../../sim/world/world.ts';
import { beachForm, buildBeachCamps, layTowel } from './beach-camps.ts';

const SIZES = {
  'beach-umbrella': BEACH_CAMP.umbrella, 'beach-chair': BEACH_CAMP.chair, 'beach-cooler': BEACH_CAMP.cooler,
  'beach-board': BEACH_CAMP.board, 'beach-net': BEACH_CAMP.net,
} as const;

test('every beach model stands on the ground and matches the height of its solid', () => {
  for (const model of ['beach-umbrella', 'beach-chair', 'beach-cooler', 'beach-board', 'beach-net'] as const) {
    const bounds = new THREE.Box3(), { tinted, plain } = beachForm(model);
    for (const geometry of [tinted, plain]) {
      if (!geometry) continue;
      geometry.computeBoundingBox();
      if (geometry.boundingBox) bounds.union(geometry.boundingBox);
      for (const value of geometry.getAttribute('normal').array) assert.ok(Number.isFinite(value));
    }
    assert.ok(Math.abs(bounds.min.y) < 0.09, `${model} starts at ${bounds.min.y}`);
    assert.ok(Math.abs(bounds.max.y - SIZES[model].height) < 0.12, `${model} is ${bounds.max.y} tall`);
  }
});

test('umbrella cloth faces the sky', () => {
  const { tinted } = beachForm('beach-umbrella');
  assert.ok(tinted);
  const normal = tinted.getAttribute('normal');
  let up = 0;
  for (let i = 0; i < normal.count; i++) up += normal.getY(i);
  assert.ok(up / normal.count > 0.2, `mean normal ${up / normal.count}`);
});

test('all camp items and towels are drawn, and a knocked item moves', () => {
  const world = buildWorld(MALIBU);
  const { items, towels } = world.scenery.camps;
  const view = buildBeachCamps(world, (x, z) => sandSurfaceHeight(world, x, z));
  const meshes = view.group.children.filter((child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh);
  const count = (name: string): number => meshes.filter((mesh) => mesh.name === name).reduce((sum, mesh) => sum + mesh.count, 0);
  assert.equal(count('Beach towels'), towels.length);
  assert.equal(count('Beach umbrella'), items.filter((item) => item.model === 'beach-umbrella').length);
  assert.equal(count('Beach net fittings'), items.filter((item) => item.model === 'beach-net').length);
  const chair = items.find((item) => item.model === 'beach-chair')?.prop;
  assert.ok(chair);
  const before = meshes.map((mesh) => mesh.instanceMatrix.array.slice());
  const motion = knockLoose(chair, 8, 0, -1, 0, 8);
  motion.x += 3;
  world.looseMotions.set(chair, motion);
  view.update();
  const moved = meshes.filter((mesh, index) => mesh.instanceMatrix.array.some((value, at) => value !== before[index]?.[at]));
  assert.deepEqual([...new Set(moved.map((mesh) => mesh.name))].sort(), ['Beach chair', 'Beach chair fittings']);
});

test('towels follow the slope of the sand', () => {
  const lift = new THREE.Vector3(0, 0, 0.8).applyMatrix4(layTowel({ x: 0, y: 0, z: 0, yaw: 0, shade: 0 }, (_x, z) => -z * 0.1));
  assert.ok(Math.abs(lift.y + lift.z * 0.1) < 0.002);
});
