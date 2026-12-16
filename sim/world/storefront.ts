import type { Block } from './world.ts';

const MALIBU_STOREFRONTS = [
  { id: 'civic-showroom', label: 'Civic Showroom', lotX: 245, lotZ: 160, yaw: -Math.PI / 2, nx: -1, nz: 0, width: 6.2 },
  { id: 'main-street-market', label: 'Main Street Market', lotX: -40, lotZ: 160, yaw: Math.PI, nx: 0, nz: -1, width: 5.6 },
] as const;

export const STOREFRONT = {
  height: 3.05,
  depth: 7.6,
  paneDepth: 0.07,
  doorWidth: 1.4,
  doorHeight: 2.45,
  balconyY: 3.55,
  balconyThickness: 0.24,
  balconyDrop: 0.09,
  balconyOverhang: 0.38,
  balconyDepth: 1.45,
  marketBalconyExtra: 0.39,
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

type StorefrontId = typeof MALIBU_STOREFRONTS[number]['id'];

interface FixtureBox {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: 0;
  readonly size: readonly [number, number, number];
}

function storefrontFixtures(id: StorefrontId, width: number) {
  const market = id === 'main-street-market';
  const side = width / 2 - 0.41;
  const box = (x: number, y: number, z: number, w: number, h: number, d: number): FixtureBox =>
    ({ x, y, z, yaw: 0, size: [w, h, d] });
  const wood = market ? [
    box(-side, 0.52, -3.32, 0.76, 1.04, 2.48),
    box(-side, 1.08, -3.32, 0.87, 0.08, 2.62),
    box(side, 0.84, -4.68, 0.58, 1.68, 3.05),
    ...[0.46, 0.95, 1.48].map((y) => box(side - 0.095, y, -4.68, 0.76, 0.08, 3.1)),
  ] : [
    box(-side, 0.41, -3.72, 0.72, 0.82, 2.68),
    box(-side, 0.87, -3.72, 0.81, 0.11, 2.61),
    box(side, 0.22, -4.38, 0.63, 0.43, 2.44),
  ];
  const upholstery = market ? [] : [
    box(side, 0.46, -4.38, 0.65, 0.16, 2.49),
    box(side + 0.22, 0.72, -4.38, 0.2, 0.57, 2.49),
  ];
  const planter = box(market ? -side : side, 0.34, -1.5, 0.36, 0.68, 0.36);
  return { wood, upholstery, planter };
}

export interface Storefront {
  readonly id: StorefrontId;
  readonly label: string;
  readonly x: number;
  readonly z: number;
  readonly nx: number;
  readonly nz: number;
  readonly yaw: number;
  readonly width: number;
  readonly wall: readonly BuildingSolid[];
  readonly solids: readonly BuildingSolid[];
  readonly fixtures: ReturnType<typeof storefrontFixtures>;
  readonly pane: BuildingSolid;
  readonly panes: readonly BuildingSolid[];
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
    const doorHalf = STOREFRONT.doorWidth * 0.5;
    const panes: readonly BuildingSolid[] = [
      solid(-half, -doorHalf, -STOREFRONT.paneDepth, 0, 0, STOREFRONT.height),
      solid(doorHalf, half, -STOREFRONT.paneDepth, 0, 0, STOREFRONT.height),
      solid(-doorHalf, doorHalf, -STOREFRONT.paneDepth, 0, STOREFRONT.doorHeight, STOREFRONT.height),
    ];
    const fixtures = storefrontFixtures(id, width);
    const fixturesInWorld = [...fixtures.wood, ...fixtures.upholstery, fixtures.planter].map((box) => {
      const [w, h, d] = box.size;
      return solid(box.x - w / 2, box.x + w / 2, box.z - d / 2, box.z + d / 2, box.y - h / 2, box.y + h / 2);
    });
    const balconyDepth = id === 'main-street-market' ? STOREFRONT.balconyDepth + STOREFRONT.marketBalconyExtra : STOREFRONT.balconyDepth;
    const balconyHalf = half + STOREFRONT.balconyOverhang;
    const balconyDeck = solid(
      -balconyHalf,
      balconyHalf,
      0,
      balconyDepth,
      STOREFRONT.balconyY - STOREFRONT.balconyDrop - STOREFRONT.balconyThickness * 0.5,
      STOREFRONT.balconyY - STOREFRONT.balconyDrop + STOREFRONT.balconyThickness * 0.5,
    );
    storefronts.set(block, { id, label, x, z, nx, nz, yaw, width, wall, solids: [...wall, ...fixturesInWorld, balconyDeck], fixtures, pane, panes, impact: null });
  }
  return storefronts;
}
