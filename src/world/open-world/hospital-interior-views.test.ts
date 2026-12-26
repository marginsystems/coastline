import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { planHospitals, WARD } from '../../../sim/world/hospital.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { HOSPITAL_ART, hospitalCells, hospitalPrints } from './hospital-art.ts';
import { buildHospitalInteriorViews, HOSPITAL_ROOM } from './hospital-interior-views.ts';
import { furnishHospital } from './hospital-pieces.ts';
import { buildHospitals } from './hospitals.ts';
import type { FittingBucket } from './interior-put.ts';

interface Placed { readonly bucket: FittingBucket; readonly box: THREE.Box3 }

const world = buildWorld(MALIBU);
const UNIT = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));

function furniture(): Placed[] {
  const placed: Placed[] = [];
  furnishHospital((bucket, u, y, v, w, h, d, _tint, extra) => {
    const { yaw = 0, pitch = 0 } = typeof extra === 'object' ? extra : {};
    const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
    placed.push({ bucket, box: UNIT.clone().applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(u, y, v), turn, new THREE.Vector3(w, h, d))) });
  });
  return placed;
}

const room = furniture();

test('everything solid in a ward can be seen', () => {
  const [ward] = planHospitals(world.blocks).values();
  assert.ok(ward);
  const walls = new Set(ward.wall);
  const low = ward.solids.filter((solid) => !walls.has(solid) && solid.maxY > 0.2 && solid.maxY < 2 && solid.maxX - solid.minX < 6);
  assert.equal(low.length, 4);
  for (const { minX, maxX, minZ, maxZ, maxY } of low) {
    const solid = new THREE.Box3(new THREE.Vector3(minX - ward.x, WARD.floor, minZ - ward.z), new THREE.Vector3(maxX - ward.x, maxY, maxZ - ward.z));
    const inside = room.filter(({ box }) => box.intersectsBox(solid) && box.getCenter(new THREE.Vector3()).distanceTo(solid.clampPoint(box.getCenter(new THREE.Vector3()), new THREE.Vector3())) < 0.2);
    const seen = inside.reduce((all, { box }) => all.union(box), new THREE.Box3());
    assert.ok(seen.min.x < solid.min.x + 0.1 && seen.max.x > solid.max.x - 0.1, `${minX - ward.x}: the solid is wider than what stands there`);
    assert.ok(seen.min.z < solid.min.z + 0.1 && seen.max.z > solid.max.z - 0.1, `${minX - ward.x}: the solid is deeper than what stands there`);
    assert.ok(seen.max.y > solid.max.y - 0.1, `${minX - ward.x}: the solid is taller than what stands there`);
  }
});

test('the way from the bed to the street and the staff posts stay clear', () => {
  const lane = new THREE.Box3(new THREE.Vector3(-1.3, 0.2, WARD.standZ - 0.3), new THREE.Vector3(1.3, 2.4, 0));
  const posts = [[-2.09, -7.12], [-2.19, -10.21], [3.8, -3.54], [-4.8, -3.4]] as const;
  for (const { bucket, box } of room) {
    const at = JSON.stringify(box.getCenter(new THREE.Vector3()).toArray().map((n) => Math.round(n * 100) / 100));
    if (box.min.z > WARD.bedZ + 0.6) assert.ok(!box.intersectsBox(lane), `${bucket} at ${at} blocks the way out`);
    for (const [u, v] of posts) assert.ok(!box.intersectsBox(new THREE.Box3(new THREE.Vector3(u - 0.28, 0.2, v - 0.28), new THREE.Vector3(u + 0.28, 1.9, v + 0.28))), `${bucket} at ${at} stands on a staff post`);
  }
});

test('the bed keeps the surface people lie on', () => {
  const on = room.filter(({ bucket, box }) => bucket === 'fabric' && Math.abs(box.getCenter(new THREE.Vector3()).z - WARD.bedZ) < 0.1);
  const top = (u: number): number => Math.max(...on.filter(({ box }) => box.min.x <= u && box.max.x >= u).map(({ box }) => box.max.y)) - WARD.floor - WARD.mattress;
  assert.ok(Math.abs(top(0)) < 1e-6);
  assert.ok(Math.abs(top(-0.79) - 0.042) < 1e-6);
  assert.ok(Math.abs(top(0.95) - 0.05) < 1e-6);
});

test('the batches hold a whole ward', () => {
  const counts = new Map<FittingBucket, number>();
  for (const { bucket } of room) counts.set(bucket, (counts.get(bucket) ?? 0) + 1);
  for (const [bucket, count] of counts) assert.ok(count * 1.2 <= HOSPITAL_ROOM.capacity[bucket], `${bucket} needs ${count}`);
});

test('every print has its own place on the sheet, and every hospital its name', () => {
  const cells = hospitalCells();
  for (const cell of cells) {
    const [x, y, w, h] = HOSPITAL_ART.cells[cell];
    assert.ok(x >= 0 && y >= 0 && x + w <= HOSPITAL_ART.size && y + h <= HOSPITAL_ART.size, `${cell} leaves the sheet`);
    for (const other of cells) {
      if (other === cell) continue;
      const [ox, oy, ow, oh] = HOSPITAL_ART.cells[other];
      assert.ok(x + w <= ox || ox + ow <= x || y + h <= oy || oy + oh <= y, `${cell} overlaps ${other}`);
    }
  }
  for (const { name } of world.hospitals.values()) assert.ok(cells.some((cell) => cell === name), `${name} has no sign`);
});

test('prints stay clear of their neighbours on the sheet', () => {
  for (const cell of hospitalCells()) {
    const [x, y, w, h] = HOSPITAL_ART.cells[cell], uv = hospitalPrints([{ cell, at: [0, 0, 0], width: 1 }]).getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      const across = uv.getX(i) * HOSPITAL_ART.size - x, down = (1 - uv.getY(i)) * HOSPITAL_ART.size - y, gap = HOSPITAL_ART.inset - 0.01;
      assert.ok(across > gap && across < w - gap && down > gap && down < h - gap, `${cell} reaches the edge`);
    }
  }
});

test('the front and the rooms share one sheet', () => {
  const [ward] = world.hospitals.values();
  assert.ok(ward);
  const sheet = (group: THREE.Object3D, name: string): THREE.Texture => {
    const mesh = group.getObjectByName(`${ward.name} Hospital ${name}`);
    assert.ok(mesh instanceof THREE.Mesh && mesh.material instanceof THREE.MeshStandardMaterial && mesh.material.map);
    return mesh.material.map;
  };
  assert.equal(sheet(buildHospitals(world).group, 'lettering'), sheet(buildHospitalInteriorViews(world).group, 'signs'));
});
