import type { Block } from './world.ts';

const MALIBU_STOREFRONTS = [
  { id: 'civic-showroom', label: 'Civic Showroom', lotX: 245, lotZ: 160, yaw: -Math.PI / 2, nx: -1, nz: 0, width: 6.2 },
  { id: 'main-street-market', label: 'Main Street Market', lotX: -40, lotZ: 160, yaw: Math.PI, nx: 0, nz: -1, width: 5.6 },
] as const;

export const STOREFRONT = {
  height: 3.05,
  depth: 7.6,
  paneDepth: 0.07,
  approach: 17,
  breakSpeed: 4.8,
  normalSpeedRetained: 0.74,
  shotShardSpeed: 7,
} as const;

export interface BuildingSolid {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly minY: number;
  readonly maxY: number;
}

export interface GlassImpact {
  readonly u: number;
  readonly y?: number;
  readonly inwardSpeed: number;
  readonly lateralSpeed: number;
}

export interface Storefront {
  readonly id: typeof MALIBU_STOREFRONTS[number]['id'];
  readonly label: string;
  readonly x: number;
  readonly z: number;
  readonly nx: number;
  readonly nz: number;
  readonly yaw: number;
  readonly width: number;
  readonly wall: readonly BuildingSolid[];
  readonly pane: BuildingSolid;
  impact: GlassImpact | null;
}

export function planStorefronts(blocks: readonly Block[]): ReadonlyMap<Block, Storefront> {
  const storefronts = new Map<Block, Storefront>();
  for (const { id, label, lotX, lotZ, yaw, nx, nz, width } of MALIBU_STOREFRONTS) {
    const block = blocks.find((lot) => lotX > lot.minX && lotX < lot.maxX && lotZ > lot.minZ && lotZ < lot.maxZ
      && (lot.kind === 'office' || lot.kind === 'tower' || lot.kind === 'shop'));
    if (!block) continue;
    const across = nx === 0 ? block.maxX - block.minX : block.maxZ - block.minZ;
    const depth = nx === 0 ? block.maxZ - block.minZ : block.maxX - block.minX;
    if (across <= width || depth <= STOREFRONT.depth || block.height <= STOREFRONT.height) continue;
    const x = nx < 0 ? block.minX : nx > 0 ? block.maxX : (block.minX + block.maxX) / 2;
    const z = nz < 0 ? block.minZ : nz > 0 ? block.maxZ : (block.minZ + block.maxZ) / 2;
    const solid = (u0: number, u1: number, v0: number, v1: number, minY: number, maxY: number): BuildingSolid => {
      const x0 = x + nz * u0 + nx * v0, x1 = x + nz * u1 + nx * v1;
      const z0 = z - nx * u0 + nz * v0, z1 = z - nx * u1 + nz * v1;
      return { minX: Math.min(x0, x1), maxX: Math.max(x0, x1), minZ: Math.min(z0, z1), maxZ: Math.max(z0, z1), minY, maxY };
    };
    const half = width / 2;
    const wall = [
      solid(-across / 2, -half, -depth, 0, 0, block.height),
      solid(half, across / 2, -depth, 0, 0, block.height),
      solid(-half, half, -depth, -STOREFRONT.depth, 0, block.height),
      solid(-half, half, -STOREFRONT.depth, 0, STOREFRONT.height, block.height),
    ];
    const pane = solid(-half, half, -STOREFRONT.paneDepth, 0, 0, STOREFRONT.height);
    storefronts.set(block, { id, label, x, z, nx, nz, yaw, width, wall, pane, impact: null });
  }
  return storefronts;
}
