import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { reliefAt } from '../../../sim/world/relief.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { bowUnder } from '../../render/contour.ts';
import { FITTING } from './fitting-shapes.ts';
import { followGround, nearestRooms, standingOf, type BatchedRoom } from './interior-batches.ts';
import { INDUSTRIAL } from './industrial-furniture.ts';
import type { FittingBucket } from './interior-put.ts';
import { cafeTables } from './standalone-furniture.ts';
import { standaloneRooms, STANDALONE_VIEW, standaloneStructures, structureMeshes } from './standalone-interior-views.ts';

const world = buildWorld(MALIBU);

interface Part { readonly bucket: FittingBucket; readonly box: THREE.Box3 }

const unit = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));
const thin = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -FITTING.ring.tube), new THREE.Vector3(0.5, 0.5, FITTING.ring.tube));

const places = standaloneRooms(world).map(({ name, plan, room }) => ({
  name, plan, room,
  parts: followGround(room.build()).map(({ bucket, matrix }): Part => ({ bucket, box: (bucket === 'ring' ? thin : unit).clone().applyMatrix4(matrix) })),
}));

const where = (name: string, { bucket, box }: Part, x: number, z: number): string => {
  const middle = box.getCenter(new THREE.Vector3());
  return `${name} ${bucket} at ${(middle.x - x).toFixed(2)}, ${middle.y.toFixed(2)}, ${(middle.z - z).toFixed(2)}`;
};

test('furniture in garages, warehouses and cafes stays inside the building', () => {
  for (const { name, plan, parts } of places) {
    const { shell } = plan, minX = Math.min(...shell.map((s) => s.minX)), maxX = Math.max(...shell.map((s) => s.maxX)), minZ = Math.min(...shell.map((s) => s.minZ)), maxZ = Math.max(...shell.map((s) => s.maxZ));
    for (const part of parts) {
      const { box } = part;
      assert.ok(box.min.x > minX + 0.2 && box.max.x < maxX - 0.2 && box.min.z > minZ + 0.2 && box.max.z < maxZ - 0.2 && box.min.y > -0.01 && box.max.y < plan.height, where(name, part, plan.x, plan.z));
    }
  }
});

test('everything that blocks the player is drawn, right to its edges', () => {
  for (const { name, plan, parts } of places) {
    for (const solid of plan.solids.slice(plan.shell.length)) {
      if (name === 'abandoned') continue;
      const inside = parts.filter(({ box }) => box.max.x > solid.minX && box.min.x < solid.maxX && box.max.z > solid.minZ && box.min.z < solid.maxZ && box.min.y < solid.maxY);
      const drawn = inside.reduce((all, { box }) => all.union(box), new THREE.Box3());
      const label = `${name} solid at ${((solid.minX + solid.maxX) / 2 - plan.x).toFixed(2)}, ${((solid.minZ + solid.maxZ) / 2 - plan.z).toFixed(2)}`;
      assert.ok(drawn.min.x < solid.minX + 0.12 && drawn.max.x > solid.maxX - 0.12 && drawn.min.z < solid.minZ + 0.12 && drawn.max.z > solid.maxZ - 0.12 && drawn.max.y > solid.maxY - 0.2, label);
    }
  }
});

test('doors open onto clear floor and movable things start clear of the furniture', () => {
  for (const { name, plan, parts } of places) {
    const near = (x: number, z: number, y: number, tall: number, reach: number): Part | undefined => parts.find(({ box }) =>
      box.max.y > y + 0.16 && box.min.y < y + tall && box.max.x > x - reach && box.min.x < x + reach && box.max.z > z - reach && box.min.z < z + reach);
    for (const door of plan.doors) {
      for (const step of [0.9, -0.9]) {
        const hit = near(door.x + Math.sin(door.yaw) * step, door.z + Math.cos(door.yaw) * step, door.y, 2, 0.42);
        assert.ok(!hit, `${door.tag}: ${hit ? where(name, hit, door.x, door.z) : ''}`);
      }
    }
    for (const [id, def] of world.interiorProps.defs.entries()) {
      const spot = world.interiorProps.states[id];
      if (!spot || Math.abs(spot.x - plan.x) > 32 || Math.abs(spot.z - plan.z) > 32) continue;
      const hit = near(spot.x, spot.z, def.floorY, def.halfY * 1.4, def.radius * 0.6);
      assert.ok(!hit, `${def.kind}: ${hit ? where(name, hit, plan.x, plan.z) : ''} prop ${(spot.x - plan.x).toFixed(2)}, ${(spot.z - plan.z).toFixed(2)}`);
    }
  }
});

test('big cafes get more tables, and every building fits the drawing limits', () => {
  assert.ok(cafeTables(20, 11.6).length > cafeTables(9.4, 16).length);
  assert.ok(cafeTables(9.4, 16).length >= 3);
  assert.equal(places.length, 11);
  const counted = places.map(({ room: { cx, cz }, parts }) => ({ cx, cz, build: () => [], parts })), byRoom = new Map<BatchedRoom, readonly Part[]>(counted.map((entry) => [entry, entry.parts])), peak = new Map<FittingBucket, number>();
  for (const { cx, cz } of counted) for (const [dx, dz] of [[0, 0], [50, 0], [-50, 0], [0, 50], [0, -50]] as const) {
    const total = new Map<FittingBucket, number>();
    for (const entry of nearestRooms(counted, cx + dx, cz + dz, STANDALONE_VIEW.roomReach)) for (const { bucket } of byRoom.get(entry) ?? []) total.set(bucket, (total.get(bucket) ?? 0) + 1);
    for (const [bucket, count] of total) peak.set(bucket, Math.max(peak.get(bucket) ?? 0, count));
  }
  if (process.env.SHOW_PEAK) console.log(JSON.stringify([...peak]));
  for (const [bucket, count] of peak) assert.ok(count < STANDALONE_VIEW.capacity[bucket], `${bucket} ${count}`);
});

function lift(mesh: THREE.InstancedMesh, i: number): number {
  const matrix = new THREE.Matrix4(), corners = mesh.geometry.getAttribute('position'), index = mesh.geometry.getIndex(), points: THREE.Vector3[] = [];
  mesh.getMatrixAt(i, matrix);
  for (let k = 0; k < corners.count; k++) points.push(new THREE.Vector3().fromBufferAttribute(corners, k).applyMatrix4(matrix));
  let worst = 0;
  for (let k = 0; index && k < index.count; k += 3) for (const [from, to] of [[0, 1], [1, 2], [2, 0]] as const) {
    const a = points[index.getX(k + from)], b = points[index.getX(k + to)];
    if (a && b) worst = Math.max(worst, Math.abs(reliefAt((a.x + b.x) / 2, (a.z + b.z) / 2) - (reliefAt(a.x, a.z) + reliefAt(b.x, b.z)) / 2));
  }
  return worst;
}

test('floors and furniture follow the hill together, so nothing sinks into the ground', () => {
  const { matte, industrial } = standaloneStructures(world), plain = new THREE.MeshBasicMaterial();
  let floors = 0;
  for (const mesh of structureMeshes([...matte, ...industrial], plain, 'structure')) for (let i = 0; i < mesh.count; i++) floors = Math.max(floors, lift(mesh, i));
  const furniture = Math.max(...places.flatMap(({ room }) => followGround(room.build()).map(({ matrix }) => bowUnder(standingOf(matrix)))));
  assert.ok(floors + furniture < INDUSTRIAL.paint, `floors ${floors.toFixed(4)} furniture ${furniture.toFixed(4)}`);
});
