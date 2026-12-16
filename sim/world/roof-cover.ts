import { GROCERY_STORE } from './grocery-store.ts';
import { roofSurfaceY, solidSurfaceY } from './roof-geometry.ts';
import { structureIndicesNear } from './building-colliders.ts';
import type { WorldLayout } from './world.ts';

export const ROOF_COVER = {
  gridSize: 512,
  maxEncodedHeight: 160,
  probeHeadroom: 0.25,
  blockMargin: 0.15,
} as const;

export interface RoofHeightGrid {
  readonly size: number;
  readonly minX: number;
  readonly minZ: number;
  readonly spanX: number;
  readonly spanZ: number;
  readonly maxHeight: number;
  readonly data: Uint8Array;
}

export function roofOverheadAt(
  world: Pick<WorldLayout, 'blocks' | 'blockCells' | 'structures' | 'grocery' | 'map'>,
  x: number,
  y: number,
  z: number,
): number | null {
  let lowestOverhead: number | null = null;
  const offer = (topY: number | null, bottomY: number): void => {
    if (topY === null || bottomY <= y + ROOF_COVER.probeHeadroom) return;
    if (lowestOverhead === null || topY < lowestOverhead) lowestOverhead = topY;
  };

  for (const idx of structureIndicesNear(world.structures.solidCells, x, z, 1)) {
    const solid = world.structures.solids[idx];
    if (!solid) continue;
    const top = solidSurfaceY(solid, x, z);
    if (top !== null) offer(top, solid.minY);
  }
  for (const idx of structureIndicesNear(world.structures.roofCells, x, z, 1)) {
    const roof = world.structures.roofs[idx];
    if (!roof) continue;
    const top = roofSurfaceY(roof, x, z);
    if (top !== null) offer(top, roof.baseY);
  }

  const cx = Math.floor(x / 40);
  const cz = Math.floor(z / 40);
  const key = (cx + 2048) * 4096 + (cz + 2048);
  const blockIndices = world.blockCells.get(key);
  if (blockIndices) {
    for (const idx of blockIndices) {
      const block = world.blocks[idx];
      if (!block) continue;
      if (x >= block.minX - ROOF_COVER.blockMargin && x <= block.maxX + ROOF_COVER.blockMargin
        && z >= block.minZ - ROOF_COVER.blockMargin && z <= block.maxZ + ROOF_COVER.blockMargin) {
        if (block.height > y + ROOF_COVER.probeHeadroom) offer(block.height, Math.min(block.height, y + 1.5));
      }
    }
  }

  if (world.grocery) {
    const fp = world.grocery.store.footprint;
    if (x >= fp.minX && x <= fp.maxX && z >= fp.minZ && z <= fp.maxZ) {
      offer(GROCERY_STORE.height, GROCERY_STORE.height - 0.25);
    }
  }

  return lowestOverhead;
}

export function isUnderRoof(
  world: Pick<WorldLayout, 'blocks' | 'blockCells' | 'structures' | 'grocery' | 'map'>,
  x: number,
  y: number,
  z: number,
): boolean {
  return roofOverheadAt(world, x, y, z) !== null;
}

export function bakeRoofHeightGrid(
  world: Pick<WorldLayout, 'blocks' | 'structures' | 'grocery' | 'map'>,
  size: number = ROOF_COVER.gridSize,
): RoofHeightGrid {
  const { minX, maxX, minZ, maxZ } = world.map.bounds;
  const spanX = Math.max(1, maxX - minX);
  const spanZ = Math.max(1, maxZ - minZ);
  const maxHeight = ROOF_COVER.maxEncodedHeight;
  const heights = new Float32Array(size * size);

  const stampRect = (x0: number, x1: number, z0: number, z1: number, h: number): void => {
    if (h <= 0.2) return;
    const gx0 = Math.max(0, Math.floor(((x0 - minX) / spanX) * size));
    const gx1 = Math.min(size - 1, Math.floor(((x1 - minX) / spanX) * size));
    const gz0 = Math.max(0, Math.floor(((z0 - minZ) / spanZ) * size));
    const gz1 = Math.min(size - 1, Math.floor(((z1 - minZ) / spanZ) * size));
    for (let gz = gz0; gz <= gz1; gz++) {
      const row = gz * size;
      for (let gx = gx0; gx <= gx1; gx++) {
        const prev = heights[row + gx] ?? 0;
        if (h > prev) heights[row + gx] = h;
      }
    }
  };

  for (const block of world.blocks) {
    stampRect(block.minX, block.maxX, block.minZ, block.maxZ, block.height);
  }
  for (const solid of world.structures.solids) {
    if (solid.minY >= 2.2) {
      stampRect(solid.minX, solid.maxX, solid.minZ, solid.maxZ, solid.maxY);
    }
  }
  for (const roof of world.structures.roofs) {
    stampRect(roof.minX, roof.maxX, roof.minZ, roof.maxZ, roof.maxY);
  }
  if (world.grocery) {
    const fp = world.grocery.store.footprint;
    stampRect(fp.minX, fp.maxX, fp.minZ, fp.maxZ, GROCERY_STORE.height + 0.1);
  }

  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < heights.length; i++) {
    const h = Math.max(0, Math.min(maxHeight, heights[i] ?? 0));
    const encoded = Math.round((h / maxHeight) * 65535);
    const o = i * 4;
    data[o] = (encoded >> 8) & 255;
    data[o + 1] = encoded & 255;
    data[o + 2] = 0;
    data[o + 3] = 255;
  }

  return { size, minX, minZ, spanX, spanZ, maxHeight, data };
}
