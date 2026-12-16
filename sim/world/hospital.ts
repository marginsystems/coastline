import type { BuildingSolid } from './storefront.ts';
import type { Block } from './world.ts';

export const WARD = {
  sites: [
    { name: 'Point Dume', x: -247, z: 75 },
    { name: 'Pacific Heights', x: -42, z: -121 },
    { name: 'Malibu Beach', x: 46, z: 275 },
  ],
  width: 14, depth: 12.5, height: 3.6, floor: 0.1, opening: 1.48,
  bedZ: -8.65, standZ: -7.78, seconds: 2.65, mattress: 0.445,
  bedWidth: 2.32, bedDepth: 0.99, counter: 3.87, stationZ: -2.55,
  canopyY: 3.64, canopyThickness: 0.25, canopyFront: 2.06, canopyRear: -0.04,
} as const;

export interface Hospital {
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly wall: readonly BuildingSolid[];
  readonly solids: readonly BuildingSolid[];
}

export function planHospitals(blocks: readonly Block[]): ReadonlyMap<Block, Hospital> {
  const result = new Map<Block, Hospital>();
  const { width, depth, height, opening, floor, bedWidth, bedDepth, bedZ, mattress, counter, stationZ } = WARD;
  const half = width / 2;
  for (const site of WARD.sites) {
    const lot = blocks.find((b) => b.kind === 'office' && site.x > b.minX && site.x < b.maxX && site.z > b.minZ && site.z < b.maxZ);
    if (!lot || lot.maxX - lot.minX <= width || lot.maxZ - lot.minZ <= depth || lot.height <= height) continue;
    const x = (lot.maxX + lot.minX) / 2, z = lot.maxZ;
    const box = (left: number, right: number, rear: number, front: number, top: number, bottom = 0): BuildingSolid => ({
      minX: x + left, maxX: x + right, minZ: z + rear, maxZ: z + front, minY: bottom, maxY: top,
    });
    const wall = [
      box(lot.minX - x, -half, lot.minZ - z, 0, lot.height),
      box(half, lot.maxX - x, lot.minZ - z, 0, lot.height),
      box(-half, half, lot.minZ - z, -depth, lot.height),
      box(-half, half, -depth, 0, lot.height, height),
    ];
    const solids = [...wall,
      box(-half, half, -depth, 0, floor),
      box(-bedWidth / 2, bedWidth / 2, bedZ - bedDepth / 2, bedZ + bedDepth / 2, mattress + floor),
      box(-half, half, -0.16, 0, height, 2.69),
      box(counter - 1.75, counter + 1.75, stationZ - 0.38, stationZ + 0.38, 1.13),
      box(-5.8, -2.4, -2.18, -1.42, 1.02),
      box(-2.35, -1.59, bedZ - 0.29, bedZ + 0.29, 1.33),
      box(-half, half, WARD.canopyRear, WARD.canopyFront, floor + WARD.canopyY + WARD.canopyThickness * 0.5, floor + WARD.canopyY - WARD.canopyThickness * 0.5),
    ];
    for (const sign of [-1, 1]) {
      solids.push(box(Math.min(sign * half, sign * opening), Math.max(sign * half, sign * opening), -0.16, 0, 2.69));
      solids.push(box(Math.min(sign * half, sign * 1.62), Math.max(sign * half, sign * 1.62), -5.1, -4.9, height));
    }
    result.set(lot, { x, z, name: site.name, wall, solids });
  }
  return result;
}

export function nearestHospital(hospitals: ReadonlyMap<Block, Hospital>, x: number, z: number): Hospital | null {
  let closest: Hospital | null = null, distance = Infinity;
  for (const ward of hospitals.values()) {
    const d = (ward.x - x) ** 2 + (ward.z - z) ** 2;
    if (d < distance) { distance = d; closest = ward; }
  }
  return closest;
}
