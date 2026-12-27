import type RapierModule from '@dimforge/rapier3d-deterministic-compat';
import type { World as RapierWorld } from '@dimforge/rapier3d-deterministic-compat';
import { M } from './dmath.ts';

const CHUNK_METRES = 120;
const CHUNK_OFFSET = 2048;
const CHUNK_STRIDE = 4096;

const BOX_INDICES: readonly number[] = [
  4, 7, 6, 4, 6, 5,
  0, 1, 2, 0, 2, 3,
  3, 2, 6, 3, 6, 7,
  1, 0, 4, 1, 4, 5,
  2, 1, 5, 2, 5, 6,
  0, 3, 7, 0, 7, 4,
];

const RAMP_INDICES: readonly number[] = [
  0, 1, 5, 0, 5, 4,
  3, 4, 5, 3, 5, 2,
  0, 4, 3,
  1, 2, 5,
  0, 2, 1, 0, 3, 2,
];

interface ChunkMeshData {
  readonly verts: number[];
  readonly idx: number[];
}

export interface StaticMeshBatch {
  addAabb(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): void;
  addObb(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, yaw: number): void;
  addCylinder(cx: number, minY: number, maxY: number, cz: number, radius: number, segments?: number): void;
  addRamp(x: number, z: number, yaw: number, width: number, length: number, height: number, baseY?: number): void;
  addTrimesh(cx: number, cz: number, vertices: Float32Array, indices: Uint32Array): void;
  build(RAPIER: typeof RapierModule, world: RapierWorld, collisionGroups: number): number;
  buildChunks(RAPIER: typeof RapierModule, world: RapierWorld, collisionGroups: number): Generator<void, number>;
}

export function createStaticMeshBatch(): StaticMeshBatch {
  const chunks = new Map<number, ChunkMeshData>();

  const chunkAt = (cx: number, cz: number): ChunkMeshData => {
    const key = (Math.floor(cx / CHUNK_METRES) + CHUNK_OFFSET) * CHUNK_STRIDE + (Math.floor(cz / CHUNK_METRES) + CHUNK_OFFSET);
    let data = chunks.get(key);
    if (!data) {
      data = { verts: [], idx: [] };
      chunks.set(key, data);
    }
    return data;
  };

  const pushBox = (
    cx: number,
    cy: number,
    cz: number,
    hx: number,
    hy: number,
    hz: number,
    cos: number,
    sin: number,
    minHalf: number,
  ): void => {
    const ehx = Math.max(minHalf, hx);
    const ehy = Math.max(minHalf, hy);
    const ehz = Math.max(minHalf, hz);
    const chunk = chunkAt(cx, cz);
    const base = chunk.verts.length / 3;
    const y0 = cy - ehy;
    const y1 = cy + ehy;
    const xCos = ehx * cos;
    const xSin = ehx * sin;
    const zSin = ehz * sin;
    const zCos = ehz * cos;
    const x0 = cx - xCos - zSin;
    const z0 = cz + xSin - zCos;
    const x1 = cx + xCos - zSin;
    const z1 = cz - xSin - zCos;
    const x2 = cx + xCos + zSin;
    const z2 = cz - xSin + zCos;
    const x3 = cx - xCos + zSin;
    const z3 = cz + xSin + zCos;
    chunk.verts.push(
      x0, y0, z0,
      x1, y0, z1,
      x2, y0, z2,
      x3, y0, z3,
      x0, y1, z0,
      x1, y1, z1,
      x2, y1, z2,
      x3, y1, z3,
    );
    for (let i = 0; i < BOX_INDICES.length; i++) {
      chunk.idx.push(base + (BOX_INDICES[i] ?? 0));
    }
  };

  return {
    addAabb(minX, minY, minZ, maxX, maxY, maxZ) {
      pushBox(
        (minX + maxX) * 0.5,
        (minY + maxY) * 0.5,
        (minZ + maxZ) * 0.5,
        (maxX - minX) * 0.5,
        (maxY - minY) * 0.5,
        (maxZ - minZ) * 0.5,
        1,
        0,
        0.05,
      );
    },
    addObb(cx, cy, cz, hx, hy, hz, yaw) {
      pushBox(cx, cy, cz, hx, hy, hz, M.cos(yaw), M.sin(yaw), 0.01);
    },
    addCylinder(cx, minY, maxY, cz, radius, segments = 10) {
      const r = Math.max(0.04, radius);
      const y0 = minY;
      const y1 = Math.max(minY + 0.08, maxY);
      const chunk = chunkAt(cx, cz);
      const base = chunk.verts.length / 3;
      const step = (M.PI * 2) / segments;
      for (let i = 0; i < segments; i++) {
        const a = i * step;
        const px = cx + M.cos(a) * r;
        const pz = cz - M.sin(a) * r;
        chunk.verts.push(px, y0, pz);
      }
      for (let i = 0; i < segments; i++) {
        const a = i * step;
        const px = cx + M.cos(a) * r;
        const pz = cz - M.sin(a) * r;
        chunk.verts.push(px, y1, pz);
      }
      for (let i = 0; i < segments; i++) {
        const next = (i + 1) % segments;
        const b0 = base + i;
        const b1 = base + next;
        const t0 = base + segments + i;
        const t1 = base + segments + next;
        chunk.idx.push(b0, b1, t1, b0, t1, t0);
      }
      for (let i = 1; i < segments - 1; i++) {
        chunk.idx.push(base + segments, base + segments + i, base + segments + i + 1);
        chunk.idx.push(base, base + i + 1, base + i);
      }
    },
    addRamp(x, z, yaw, width, length, height, baseY = 0) {
      const hw = width * 0.5;
      const hl = length * 0.5;
      const s = M.sin(yaw);
      const c = M.cos(yaw);
      const chunk = chunkAt(x, z);
      const base = chunk.verts.length / 3;
      const local: readonly (readonly [number, number, number])[] = [
        [-hw, baseY, -hl],
        [hw, baseY, -hl],
        [hw, baseY, hl],
        [-hw, baseY, hl],
        [-hw, baseY + height, hl],
        [hw, baseY + height, hl],
      ];
      for (let i = 0; i < local.length; i++) {
        const pt = local[i];
        if (!pt) continue;
        chunk.verts.push(x + pt[0] * c + pt[2] * s, pt[1], z - pt[0] * s + pt[2] * c);
      }
      for (let i = 0; i < RAMP_INDICES.length; i++) {
        chunk.idx.push(base + (RAMP_INDICES[i] ?? 0));
      }
    },
    addTrimesh(cx, cz, vertices, indices) {
      const chunk = chunkAt(cx, cz);
      const base = chunk.verts.length / 3;
      for (let i = 0; i < vertices.length; i++) chunk.verts.push(vertices[i] ?? 0);
      for (let i = 0; i < indices.length; i++) chunk.idx.push(base + (indices[i] ?? 0));
    },
    build(RAPIER, world, collisionGroups) {
      const steps = this.buildChunks(RAPIER, world, collisionGroups);
      let step = steps.next();
      while (!step.done) step = steps.next();
      return step.value;
    },
    *buildChunks(RAPIER, world, collisionGroups) {
      let count = 0;
      for (const chunk of chunks.values()) {
        if (chunk.idx.length === 0) continue;
        const verts = new Float32Array(chunk.verts);
        const idx = new Uint32Array(chunk.idx);
        world.createCollider(RAPIER.ColliderDesc.trimesh(verts, idx).setCollisionGroups(collisionGroups));
        count++;
        yield;
      }
      chunks.clear();
      return count;
    },
  };
}
