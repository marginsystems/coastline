import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import type { StandaloneInterior } from '../../../sim/world/standalone-interiors.ts';
import type { BuildingSolid } from '../../../sim/world/storefront.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { carveBoxes } from './carve-boxes.ts';
import { streetShell } from './street-building-shells.ts';

interface Accessor { readonly bufferView: number; readonly byteOffset?: number; readonly componentType: number; readonly count: number }
interface Model {
  readonly accessors: readonly Accessor[];
  readonly bufferViews: readonly { readonly byteOffset?: number; readonly byteStride?: number }[];
  readonly meshes: readonly { readonly primitives: readonly { readonly attributes: { readonly POSITION: number; readonly TEXCOORD_0: number }; readonly indices: number }[] }[];
}

const ROOF_EDGE: Partial<Record<string, 'top' | 'bottom'>> = { 'abandoned-building': 'top', 'brick-shop': 'bottom' };

function modelParts(name: string): THREE.BufferGeometry[] {
  const file = readFileSync(`public/models/scenery/${name}.glb`), length = file.readUInt32LE(12), body = 28 + length;
  const model = JSON.parse(file.subarray(20, 20 + length).toString()) as Model;
  const start = (accessor: Accessor): number => body + (model.bufferViews[accessor.bufferView]?.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  return model.meshes.flatMap(({ primitives }) => primitives.map(({ attributes, indices }) => {
    const place = model.accessors[attributes.POSITION], order = model.accessors[indices];
    assert.ok(place && order && place.componentType === 5126 && (order.componentType === 5123 || order.componentType === 5125));
    const stride = model.bufferViews[place.bufferView]?.byteStride ?? 12, size = order.componentType === 5125 ? 4 : 2;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: place.count * 3 }, (_, i) => file.readFloatLE(start(place) + Math.floor(i / 3) * stride + (i % 3) * 4)), 3));
    const picture = model.accessors[attributes.TEXCOORD_0];
    assert.ok(picture && picture.componentType === 5126);
    const step = model.bufferViews[picture.bufferView]?.byteStride ?? 8;
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: picture.count * 2 }, (_, i) => file.readFloatLE(start(picture) + Math.floor(i / 2) * step + (i % 2) * 4)), 2));
    geometry.setIndex(Array.from({ length: order.count }, (_, i) => size === 4 ? file.readUInt32LE(start(order) + i * 4) : file.readUInt16LE(start(order) + i * 2)));
    return geometry;
  }));
}

function triangles(geometry: THREE.BufferGeometry): THREE.Triangle[] {
  const at = geometry.getAttribute('position'), index = geometry.getIndex(), corner = (i: number): THREE.Vector3 => new THREE.Vector3().fromBufferAttribute(at, index ? index.getX(i) : i);
  return Array.from({ length: (index?.count ?? at.count) / 3 }, (_, i) => new THREE.Triangle(corner(i * 3), corner(i * 3 + 1), corner(i * 3 + 2)));
}

const buildings = [...buildWorld(MALIBU).standaloneInteriors.values()].flatMap((st) => {
  const shell = streetShell(st), model = st.block.streetBuilding?.model;
  return shell && model ? [{ st, shell, model, parts: modelParts(model) }] : [];
});

test('both street buildings keep their fronts while the rooms and doorways are cut free', () => {
  assert.deepEqual(buildings.map(({ model }) => model).sort(), ['abandoned-building', 'brick-shop']);
  for (const { shell, parts, model } of buildings) {
    const [room, door] = shell.cuts, middle = new THREE.Vector3(), normal = new THREE.Vector3();
    assert.ok(room && door);
    for (const part of parts) {
      for (const triangle of triangles(carveBoxes(part, shell.cuts))) {
        triangle.getMidpoint(middle);
        assert.ok(!room.containsPoint(middle) && !door.containsPoint(middle), `${model} still blocks its room`);
      }
      for (const triangle of triangles(part)) {
        triangle.getMidpoint(middle);
        triangle.getNormal(normal);
        const outward = Math.max(Math.abs(middle.x) - 0.42 > 0 ? normal.x * Math.sign(middle.x) : 0, middle.z < -0.36 ? -normal.z : 0);
        if (outward > 0.9 && triangle.getArea() > 1e-5) assert.ok(!room.containsPoint(middle), `${model} loses part of an outside wall at ${middle.toArray().map((n) => n.toFixed(3))}`);
      }
    }
  }
});

test('the lining stays behind the outside walls and leaves the way in open', () => {
  for (const { st, shell, model } of buildings) {
    const [room, door] = shell.cuts, cos = Math.cos(st.yaw), sin = Math.sin(st.yaw);
    assert.ok(room && door && shell.lining.length >= 7);
    const across = (door.min.x + door.max.x) / 2 * st.width;
    for (const solid of shell.lining) for (const [x, z] of [[solid.minX, solid.minZ], [solid.maxX, solid.maxZ]] as const) {
      const u = ((x - st.x) * cos - (z - st.z) * sin) / st.width, v = ((x - st.x) * sin + (z - st.z) * cos) / st.width;
      assert.ok(u >= room.min.x - 1e-6 && u <= room.max.x + 1e-6 && v >= room.min.z - 1e-6 && v <= room.max.z + 1e-6, `${model} lining pokes out`);
    }
    const { floor } = shell, from = (floor.v - floor.depth / 2) / st.width, to = (floor.v + floor.depth / 2) / st.width;
    assert.ok(floor.width / 2 / st.width <= room.max.x + 1e-6 && from >= room.min.z - 1e-6 && to <= room.max.z + 1e-6, `${model} floor pokes out`);
    for (let v = 0; v < st.depth / 2 + 0.5; v += 0.1) for (const y of [0.4, 1.2, 2.2]) {
      const x = st.x + across * cos + v * sin, z = st.z - across * sin + v * cos;
      assert.ok(!shell.lining.some((solid) => x > solid.minX && x < solid.maxX && z > solid.minZ && z < solid.maxZ && y > solid.minY && y < solid.maxY), `${model} way in blocked ${v.toFixed(1)} m from the middle`);
    }
  }
});

test('both street buildings wear the roof edge of their wall pictures at the roof', () => {
  for (const { model, parts } of buildings) {
    let top = 0, bottom = 0;
    for (const part of parts) {
      const at = part.getAttribute('position'), uv = part.getAttribute('uv'), index = part.getIndex();
      assert.ok(index);
      for (const [i, triangle] of triangles(part).entries()) {
        const spots = [0, 1, 2].map((k) => index.getX(i * 3 + k)), lift = spots.map((k) => at.getY(k)), drop = spots.map((k) => uv.getY(k));
        const height = lift.reduce((a, b) => a + b) / 3, middle = drop.reduce((a, b) => a + b) / 3;
        const agree = lift.reduce((sum, y, k) => sum + (y - height) * ((drop[k] ?? 0) - middle), 0);
        if (agree < 0) top += triangle.getArea();
        else if (agree > 0) bottom += triangle.getArea();
      }
    }
    assert.equal(top > bottom ? 'top' : 'bottom', ROOF_EDGE[model], `${model} wears its wall picture upside down`);
  }
});

test('the lining follows a building that faces any side of the block', () => {
  for (const { st, model } of buildings) {
    const quarter = (solids: readonly BuildingSolid[]): BuildingSolid[] => solids.map((solid) => ({
      ...solid, minX: st.x + solid.minZ - st.z, maxX: st.x + solid.maxZ - st.z, minZ: st.z + st.x - solid.maxX, maxZ: st.z + st.x - solid.minX,
    }));
    let facing: StandaloneInterior = st, expected: readonly BuildingSolid[] = streetShell(st)?.lining ?? [];
    for (let turn = 0; turn < 4; turn++) {
      facing = { ...facing, yaw: facing.yaw + Math.PI / 2, shell: quarter(facing.shell) };
      expected = quarter(expected);
      const lining = streetShell(facing)?.lining ?? [];
      assert.equal(lining.length, expected.length, `${model} loses walls after ${turn + 1} quarter turns`);
      lining.forEach((solid, i) => {
        const want = expected[i];
        assert.ok(want);
        for (const key of ['minX', 'maxX', 'minY', 'maxY', 'minZ', 'maxZ'] as const) assert.ok(Math.abs(solid[key] - want[key]) < 1e-6, `${model} ${key} after ${turn + 1} quarter turns`);
      });
    }
  }
});
