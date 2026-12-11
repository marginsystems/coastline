import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';

const canvas = new Proxy({}, {
  get: (_target, key) => {
    if (key === 'canvas') return {};
    if (key === 'measureText') return () => ({ width: 10 });
    return () => undefined;
  },
  set: () => true,
});
const element = (): object => ({
  width: 1, height: 1, style: {}, getContext: () => canvas, toDataURL: () => '',
  addEventListener: () => undefined, removeEventListener: () => undefined, setAttribute: () => undefined,
});
Object.assign(globalThis, { document: { createElement: element, createElementNS: element }, self: globalThis, window: globalThis });
process.on('unhandledRejection', () => undefined);
Object.assign(console, { warn: () => undefined, error: () => undefined });

async function site(): Promise<{ group: THREE.Group; ground: THREE.Group }> {
  const { buildWorld } = await import('../../../sim/world/world.ts');
  const { MALIBU } = await import('../../../sim/world/malibu.ts');
  const { townCrossings } = await import('../../../sim/world/town.ts');
  const { PlanarReflection } = await import('../../render/reflection.ts');
  const { buildGrocery } = await import('./grocery-view.ts');
  const world = buildWorld(MALIBU);
  const grocery = buildGrocery(world);
  const ground = new THREE.Group();
  ground.add(grocery.group, (await import('./road-surfaces.ts')).buildRoads(world, new PlanarReflection(1), townCrossings(world)).group);
  return { group: grocery.group, ground };
}

test('every grocery surface near the ground carries a depth layer and none fights the streets', async () => {
  const { groundOverlaps, layerMismatches, scanGround, summarizeOverlaps, GROUND_OVERLAP } = await import('../ground-overlap.ts');
  const { group, ground } = await site();
  const own = scanGround(group);
  const names = new Set(own.surfaces.map((surface) => surface.name.split(' < ')[0]));
  for (const name of ['Saltgrass lot asphalt', 'Saltgrass lot stall lines', 'Saltgrass accessible bays', 'Saltgrass lot arrows', 'Saltgrass lot kerbs', 'Saltgrass island mulch', 'Saltgrass entry walk', 'Saltgrass sales floor']) {
    assert.ok(names.has(name), `the scan never saw ${name}`);
  }
  const [low, high] = GROUND_OVERLAP.band;
  const unlayered = own.triangles.filter((triangle) => triangle.minY >= low && triangle.maxY <= high).map((triangle) => own.surfaces[triangle.surface]).filter((surface) => surface && !surface.layer);
  assert.deepEqual([...new Set(unlayered.map((surface) => surface?.name))], []);
  assert.deepEqual(layerMismatches(group), []);
  const scan = scanGround(ground);
  const near = groundOverlaps(scan).filter((overlap) => overlap.x > 0 && overlap.x < 100 && overlap.z > 10 && overlap.z < 125);
  assert.deepEqual(summarizeOverlaps(near), []);
});

test('the doors slide open as the focus walks up and the site hides when far away', async () => {
  const { buildWorld } = await import('../../../sim/world/world.ts');
  const { MALIBU } = await import('../../../sim/world/malibu.ts');
  const { buildGrocery } = await import('./grocery-view.ts');
  const world = buildWorld(MALIBU);
  const plan = world.grocery;
  assert.ok(plan);
  const grocery = buildGrocery(world);
  const leaves: THREE.Object3D[] = [];
  grocery.group.traverse((object) => {
    if (object.name === 'Saltgrass sliding door') leaves.push(object);
  });
  assert.equal(leaves.length, 2);
  const gap = (): number => Math.abs((leaves[0]?.position.x ?? 0) - (leaves[1]?.position.x ?? 0));
  const { door } = plan.store;
  grocery.update(door.x, door.z + 20, 0, 1);
  const closed = gap();
  for (let t = 1; t <= 90; t++) grocery.update(door.x, door.z + 2, t / 60, 1);
  assert.ok(gap() > closed + 2 * door.halfWidth - 0.01, 'both leaves clear the doorway');
  grocery.update(door.x, door.z + 5000, 2, 1);
  assert.equal(grocery.group.children.every((child) => !child.visible), true);
});

test('the sidewalk drops to a curb cut at both grocery entries and stays raised past the taper', async () => {
  const { roadPointAt } = await import('../../../sim/world/roads.ts');
  const { TOWN } = await import('../../../sim/world/town.ts');
  const { buildWorld } = await import('../../../sim/world/world.ts');
  const { MALIBU } = await import('../../../sim/world/malibu.ts');
  const { ground } = await site();
  const world = buildWorld(MALIBU);
  const walks: THREE.Object3D[] = [];
  ground.traverse((object) => {
    if (object.name === 'Malibu sidewalks and garage aprons') walks.push(object);
  });
  assert.ok(walks.length > 0);
  ground.updateMatrixWorld(true);
  const ray = new THREE.Raycaster();
  const top = (x: number, z: number): number => {
    ray.set(new THREE.Vector3(x, 5, z), new THREE.Vector3(0, -1, 0));
    const hit = ray.intersectObjects(walks, true)[0];
    return hit ? hit.point.y : Number.NaN;
  };
  const drives = world.grocery?.drives ?? [];
  assert.equal(drives.length, 2);
  for (const drive of drives) {
    const road = world.roads.find((candidate) => candidate.id === drive.road);
    assert.ok(road);
    const at = (s: number): number => {
      const point = roadPointAt(road, s);
      const out = drive.side * (road.halfWidth + TOWN.sidewalkWidth / 2);
      return top(point.x + point.nx * out, point.z + point.nz * out);
    };
    assert.ok(at(drive.s) < 0.06, `${drive.road} cut at ${drive.s} is ${at(drive.s)}`);
    assert.ok(at(drive.s + drive.halfWidth + 6) > 0.1, `${drive.road} raised past the cut`);
    assert.ok(at(drive.s - drive.halfWidth - 6) > 0.1, `${drive.road} raised before the cut`);
  }
});
