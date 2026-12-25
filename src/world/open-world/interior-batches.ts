import * as THREE from 'three';
import { bowUnder, type Standing } from '../../render/contour.ts';
import { fittingGeometry, fittingMaterial } from './fitting-shapes.ts';
import { furnitureGeometry, furnitureMaterial } from './furniture-form.ts';
import { interiorGlass, interiorLamp, interiorSurface } from './interior-materials.ts';
import type { FittingBucket } from './interior-put.ts';
import { furnishedFixture } from './instance-views.ts';

export interface RoomBox {
  readonly bucket: FittingBucket;
  readonly matrix: THREE.Matrix4;
  readonly color: number;
}

export interface BatchedRoom {
  readonly cx: number;
  readonly cz: number;
  build(): readonly RoomBox[];
}

export interface RoomBatches {
  readonly meshes: readonly THREE.InstancedMesh[];
  readonly builtRooms: () => number;
  fill(x: number, z: number, reach: number): void;
  dispose(): void;
}

export function makeDynamicBatch(name: string, geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number): THREE.InstancedMesh {
  const size = Math.max(1, capacity), mesh = new THREE.InstancedMesh(geometry, material, size);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.visible = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(size * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
  return furnishedFixture(mesh);
}

export function uploadBatch(mesh: THREE.InstancedMesh, count: number): void {
  mesh.count = count;
  mesh.visible = count > 0;
  if (count <= 0) return;
  mesh.instanceMatrix.clearUpdateRanges();
  mesh.instanceMatrix.addUpdateRange(0, count * 16);
  mesh.instanceMatrix.needsUpdate = true;
  if (!mesh.instanceColor) return;
  mesh.instanceColor.clearUpdateRanges();
  mesh.instanceColor.addUpdateRange(0, count * 3);
  mesh.instanceColor.needsUpdate = true;
}

function bucketSurface(bucket: FittingBucket): { readonly geometry: THREE.BufferGeometry; readonly material: THREE.Material } {
  switch (bucket) {
    case 'matte': return { geometry: new THREE.BoxGeometry(1, 1, 1), material: interiorSurface(0xffffff, 0.84, 0.04, undefined, undefined, 'wall') };
    case 'tile': return { geometry: new THREE.BoxGeometry(1, 1, 1), material: interiorSurface(0xffffff, 0.82, 0.04, undefined, undefined, 'cool-wall') };
    case 'metal': return { geometry: new THREE.BoxGeometry(1, 1, 1), material: interiorSurface(0xffffff, 0.36, 0.65, undefined, undefined, 'metal') };
    case 'glass': return { geometry: new THREE.BoxGeometry(1, 1, 1), material: interiorGlass(0xb8d4da, 0.15) };
    case 'lamps': return { geometry: new THREE.BoxGeometry(1, 1, 1), material: interiorLamp(0xffffff, 1.1) };
    case 'fabric':
    case 'joinery': return { geometry: furnitureGeometry(bucket), material: furnitureMaterial(bucket) };
    case 'round':
    case 'cone':
    case 'ring':
    case 'ball':
    case 'spines':
    case 'goods': return { geometry: fittingGeometry(bucket), material: fittingMaterial(bucket) };
  }
}

const BUCKETS: readonly FittingBucket[] = ['matte', 'tile', 'metal', 'glass', 'lamps', 'fabric', 'joinery', 'round', 'cone', 'ring', 'ball', 'spines', 'goods'];

export const ROOM_SPLIT = {
  settled: 0.003,
  longest: 5,
  upright: 1e-6,
  buckets: new Set<FittingBucket>(['matte', 'tile', 'metal', 'fabric', 'joinery']),
} as const;

export function standingOf({ elements }: THREE.Matrix4): Standing {
  const [ux = 0, , uz = 0] = elements, vx = elements[8] ?? 0, vz = elements[10] ?? 0;
  return { x: elements[12] ?? 0, z: elements[14] ?? 0, yaw: Math.atan2(vx, vz), width: Math.hypot(ux, uz), depth: Math.hypot(vx, vz) };
}

export function followGround(boxes: readonly RoomBox[]): RoomBox[] {
  const shift = new THREE.Matrix4();
  return boxes.flatMap((box) => {
    const { bucket, matrix, color } = box, tilt = Math.hypot(matrix.elements[4] ?? 0, matrix.elements[6] ?? 0), standing = standingOf(matrix);
    if (!ROOM_SPLIT.buckets.has(bucket) || tilt > ROOM_SPLIT.upright || bowUnder(standing) <= ROOM_SPLIT.settled) return [box];
    const across = Math.ceil(standing.width / ROOM_SPLIT.longest), deep = Math.ceil(standing.depth / ROOM_SPLIT.longest);
    return Array.from({ length: across * deep }, (_, i): RoomBox => {
      shift.makeScale(1 / across, 1, 1 / deep).setPosition((i % across + 0.5) / across - 0.5, 0, (Math.floor(i / across) + 0.5) / deep - 0.5);
      return { bucket, matrix: matrix.clone().multiply(shift), color };
    });
  });
}

export function nearestRooms(rooms: readonly BatchedRoom[], x: number, z: number, reach: number): readonly BatchedRoom[] {
  return rooms.map((room) => ({ room, d2: (room.cx - x) ** 2 + (room.cz - z) ** 2 }))
    .filter(({ d2 }) => d2 < reach * reach).sort((a, b) => a.d2 - b.d2).map(({ room }) => room);
}

export function buildRoomBatches(name: string, rooms: readonly BatchedRoom[], capacity: Readonly<Record<FittingBucket, number>>): RoomBatches {
  const surfaces = BUCKETS.map((bucket) => ({ bucket, ...bucketSurface(bucket) }));
  const batches = new Map(surfaces.map(({ bucket, geometry, material }) => [bucket, makeDynamicBatch(`${name} ${bucket}`, geometry, material, capacity[bucket])]));
  const built = new Map<BatchedRoom, readonly RoomBox[]>(), tint = new THREE.Color();
  return {
    meshes: [...batches.values()],
    builtRooms: () => built.size,
    fill(x, z, reach) {
      const near = nearestRooms(rooms, x, z, reach), kept = new Set(near), counts = new Map<FittingBucket, number>();
      for (const room of built.keys()) if (!kept.has(room)) built.delete(room);
      for (const room of near) {
        const boxes = built.get(room) ?? followGround(room.build());
        built.set(room, boxes);
        for (const { bucket, matrix, color } of boxes) {
          const mesh = batches.get(bucket), index = counts.get(bucket) ?? 0;
          if (!mesh || index >= mesh.instanceMatrix.count) continue;
          mesh.setMatrixAt(index, matrix);
          mesh.setColorAt(index, tint.setHex(color));
          counts.set(bucket, index + 1);
        }
      }
      for (const [bucket, mesh] of batches) uploadBatch(mesh, counts.get(bucket) ?? 0);
    },
    dispose() {
      for (const { geometry, material } of surfaces) {
        geometry.dispose();
        material.dispose();
      }
      for (const mesh of batches.values()) mesh.dispose();
      built.clear();
    },
  };
}
