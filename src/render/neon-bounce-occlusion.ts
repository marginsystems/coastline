import type { Block } from '../../sim/world/world.ts';

export const NEON_OCCLUSION = { blockCell: 32, blockInset: 0.05, rayMargin: 0.002 } as const;

export type Mass = Pick<Block, 'minX' | 'maxX' | 'minZ' | 'maxZ' | 'height'>;

export const cellHash = (x: number, z: number): number => (x + 32768) * 65536 + (z + 32768);

export function buildBlockGrid(blocks: readonly Mass[]): Map<number, Float32Array> {
  const lists = new Map<number, number[]>();
  const size = NEON_OCCLUSION.blockCell;
  for (const b of blocks) {
    const x0 = Math.floor(b.minX / size), x1 = Math.floor(b.maxX / size);
    const z0 = Math.floor(b.minZ / size), z1 = Math.floor(b.maxZ / size);
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const key = cellHash(x, z);
        const list = lists.get(key);
        if (list) list.push(b.minX, b.maxX, b.minZ, b.maxZ, b.height);
        else lists.set(key, [b.minX, b.maxX, b.minZ, b.maxZ, b.height]);
      }
    }
  }
  const packed = new Map<number, Float32Array>();
  for (const [key, values] of lists) packed.set(key, Float32Array.from(values));
  return packed;
}

export function isInsideBlock(grid: ReadonlyMap<number, Float32Array>, x: number, y: number, z: number): boolean {
  const arr = grid.get(cellHash(Math.floor(x / NEON_OCCLUSION.blockCell), Math.floor(z / NEON_OCCLUSION.blockCell)));
  if (!arr) return false;
  const inset = NEON_OCCLUSION.blockInset;
  for (let i = 0; i < arr.length; i += 5) {
    const minX = arr[i] ?? 0, maxX = arr[i + 1] ?? 0, minZ = arr[i + 2] ?? 0, maxZ = arr[i + 3] ?? 0, h = arr[i + 4] ?? 0;
    if (x > minX + inset && x < maxX - inset && z > minZ + inset && z < maxZ - inset && y < h - inset) return true;
  }
  return false;
}

function segmentHitsSlab(
  ax: number, ay: number, az: number, bx: number, by: number, bz: number,
  minX: number, maxX: number, minZ: number, maxZ: number, height: number,
): boolean {
  if (ay >= height && by >= height) return false;
  if ((ax <= minX && bx <= minX) || (ax >= maxX && bx >= maxX)) return false;
  if ((az <= minZ && bz <= minZ) || (az >= maxZ && bz >= maxZ)) return false;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  let t0: number = NEON_OCCLUSION.rayMargin;
  let t1: number = 1 - NEON_OCCLUSION.rayMargin;
  if (Math.abs(dx) < 1e-8) { if (ax <= minX || ax >= maxX) return false; }
  else {
    let s0 = (minX - ax) / dx, s1 = (maxX - ax) / dx;
    if (s0 > s1) { const s = s0; s0 = s1; s1 = s; }
    if (s0 > t0) t0 = s0;
    if (s1 < t1) t1 = s1;
    if (t0 >= t1) return false;
  }
  if (Math.abs(dz) < 1e-8) { if (az <= minZ || az >= maxZ) return false; }
  else {
    let s0 = (minZ - az) / dz, s1 = (maxZ - az) / dz;
    if (s0 > s1) { const s = s0; s0 = s1; s1 = s; }
    if (s0 > t0) t0 = s0;
    if (s1 < t1) t1 = s1;
    if (t0 >= t1) return false;
  }
  if (Math.abs(dy) < 1e-8) { if (ay <= 0 || ay >= height) return false; }
  else {
    let s0 = -ay / dy, s1 = (height - ay) / dy;
    if (s0 > s1) { const s = s0; s0 = s1; s1 = s; }
    if (s0 > t0) t0 = s0;
    if (s1 < t1) t1 = s1;
    if (t0 >= t1) return false;
  }
  return true;
}

export function segmentVisible(grid: ReadonlyMap<number, Float32Array>, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const size = NEON_OCCLUSION.blockCell;
  const x0 = Math.floor(Math.min(ax, bx) / size), x1 = Math.floor(Math.max(ax, bx) / size);
  const z0 = Math.floor(Math.min(az, bz) / size), z1 = Math.floor(Math.max(az, bz) / size);
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      const arr = grid.get(cellHash(x, z));
      if (!arr) continue;
      for (let i = 0; i < arr.length; i += 5) {
        if (segmentHitsSlab(ax, ay, az, bx, by, bz, arr[i] ?? 0, arr[i + 1] ?? 0, arr[i + 2] ?? 0, arr[i + 3] ?? 0, arr[i + 4] ?? 0)) return false;
      }
    }
  }
  return true;
}

export function raycastOppositeBlock(
  grid: ReadonlyMap<number, Float32Array>,
  ox: number, oy: number, oz: number, dx: number, dz: number, maxDist: number, minDist: number,
): { readonly dist: number; readonly nx: number; readonly nz: number; readonly height: number } | null {
  const ex = ox + dx * maxDist, ez = oz + dz * maxDist, size = NEON_OCCLUSION.blockCell;
  const x0 = Math.floor(Math.min(ox, ex) / size), x1 = Math.floor(Math.max(ox, ex) / size);
  const z0 = Math.floor(Math.min(oz, ez) / size), z1 = Math.floor(Math.max(oz, ez) / size);
  let bestDist = maxDist, bestNx = -dx, bestNz = -dz, bestHeight = 0, found = false;
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      const arr = grid.get(cellHash(x, z));
      if (!arr) continue;
      for (let i = 0; i < arr.length; i += 5) {
        const minX = arr[i] ?? 0, maxX = arr[i + 1] ?? 0, minZ = arr[i + 2] ?? 0, maxZ = arr[i + 3] ?? 0, height = arr[i + 4] ?? 0;
        if (oy >= height) continue;
        let tMin = minDist;
        let tMax = bestDist, hitAxis = 0;
        if (Math.abs(dx) < 1e-8) { if (ox <= minX || ox >= maxX) continue; }
        else {
          let s0 = (minX - ox) / dx, s1 = (maxX - ox) / dx;
          if (s0 > s1) { const s = s0; s0 = s1; s1 = s; }
          if (s0 > tMin) { tMin = s0; hitAxis = 1; }
          if (s1 < tMax) tMax = s1;
          if (tMin >= tMax) continue;
        }
        if (Math.abs(dz) < 1e-8) { if (oz <= minZ || oz >= maxZ) continue; }
        else {
          let s0 = (minZ - oz) / dz, s1 = (maxZ - oz) / dz;
          if (s0 > s1) { const s = s0; s0 = s1; s1 = s; }
          if (s0 > tMin) { tMin = s0; hitAxis = 2; }
          if (s1 < tMax) tMax = s1;
          if (tMin >= tMax) continue;
        }
        if (hitAxis > 0 && tMin < bestDist) {
          bestDist = tMin;
          bestNx = hitAxis === 1 ? (dx > 0 ? -1 : 1) : 0;
          bestNz = hitAxis === 2 ? (dz > 0 ? -1 : 1) : 0;
          bestHeight = height;
          found = true;
        }
      }
    }
  }
  return found ? { dist: bestDist, nx: bestNx, nz: bestNz, height: bestHeight } : null;
}
