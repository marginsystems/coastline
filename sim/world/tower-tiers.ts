import { FACADE, TOWER_FACADES, towerFacadeStyle } from './building-facade.ts';
import { M } from '../dmath.ts';
import { mulberry32 } from '../rng.ts';
import type { BuildingSolid } from './storefront.ts';
import type { Block, WorldLayout } from './world.ts';

export const TOWER_GEOMETRY = {
  podium: FACADE.podium,
  widths: [[1, 0.92, 0.82], [1, 0.86, 0.54], [1, 0.76, 0.64], [1, 0.92, 0.71]],
  depths: [[1, 0.80, 0.64], [1, 0.94, 0.78], [1, 0.83, 0.51], [1, 0.66, 0.55]],
  construction: [[-245, -138], [145, 48]],
  deck: {
    width: 0.84,
    depth: 0.79,
    thickness: 0.65,
    storey: 4.6,
    pillar: 1.22,
    edge: 0.86,
    minFloors: 2,
    coreWidth: 0.22,
    coreDepth: 0.38,
    coreOffset: -0.27,
    screenLift: 0.62,
    screenHeight: 1.24,
    screenThickness: 0.39,
  },
  setbackShare: 0.72,
  topShare: 0.5,
  firstRange: [0.5, 0.74],
  secondRange: [0.82, 0.93],
  secondWidthScale: 0.78,
  topWidthScale: 0.5,
  secondSeedOffset: 0.37,
  topSeedOffset: 0.71,
  seedOffset: 7,
  crownColours: [[0.5, 0.45, 0.36], [0.32, 0.36, 0.44], [0.6, 0.42, 0.22], [0.14, 0.14, 0.15], [0.14, 0.14, 0.15]],
  podiumEquipment: { widthShare: 0.22, maxWidth: 9, depthShare: 0.3, maxDepth: 10, offsetX: 0.29, height: 2.6 },
} as const;

export interface TowerTier {
  readonly x: number;
  readonly z: number;
  readonly base: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly yaw: number;
  readonly seed: number;
  readonly crown: readonly [number, number, number];
  readonly facadeForm: number;
  readonly finish: number;
  readonly occupied: boolean;
}

export interface TowerGeometryPlan {
  readonly sections: ReadonlyMap<Block, readonly TowerTier[]>;
  readonly sites: ReadonlySet<Block>;
  readonly upperSolids: ReadonlyMap<Block, readonly BuildingSolid[]>;
}

const isTowerBlock = (block: Block): boolean => block.kind === 'tower' || block.kind === 'office';
const blockCentre = (block: Block): readonly [number, number] => [(block.minX + block.maxX) * 0.5, (block.minZ + block.maxZ) * 0.5];

function closestBlocks(blocks: readonly Block[], markers: readonly (readonly [number, number])[]): Set<Block> {
  const chosen = new Set<Block>();
  for (const [x, z] of markers) {
    let best: Block | undefined;
    let closest = Infinity;
    for (const block of blocks) {
      if (chosen.has(block)) continue;
      const [cx, cz] = blockCentre(block);
      const distance = M.hypot(x - cx, z - cz);
      if (distance < closest) {
        best = block;
        closest = distance;
      }
    }
    if (best) chosen.add(best);
  }
  return chosen;
}

function stackUpper(
  random: () => number,
  x: number,
  z: number,
  height: number,
  width: number,
  depth: number,
): readonly {
  readonly x: number;
  readonly z: number;
  readonly base: number;
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  readonly yaw: number;
  readonly seed: number;
  readonly crown: readonly [number, number, number];
}[] {
  const seed = random();
  const crown = TOWER_GEOMETRY.crownColours[Math.floor(random() * TOWER_GEOMETRY.crownColours.length)] ?? TOWER_GEOMETRY.crownColours[0];
  const dark: readonly [number, number, number] = [0, 0, 0];
  const setback = random() < TOWER_GEOMETRY.setbackShare;
  const top = setback && random() < TOWER_GEOMETRY.topShare;
  const [f0, f1] = TOWER_GEOMETRY.firstRange;
  const [s0, s1] = TOWER_GEOMETRY.secondRange;
  const first = setback ? height * (f0 + (f1 - f0) * random()) : height;
  const second = top ? height * (s0 + (s1 - s0) * random()) : height;
  const boxes: {
    readonly x: number;
    readonly z: number;
    readonly base: number;
    readonly width: number;
    readonly depth: number;
    readonly height: number;
    readonly yaw: number;
    readonly seed: number;
    readonly crown: readonly [number, number, number];
  }[] = [{ x, z, base: 0, width, depth, height: first, yaw: 0, seed, crown: setback ? crown : dark }];
  if (setback) {
    boxes.push({
      x,
      z,
      base: first,
      width: width * TOWER_GEOMETRY.secondWidthScale,
      depth: depth * TOWER_GEOMETRY.secondWidthScale,
      height: second - first,
      yaw: 0,
      seed: seed + TOWER_GEOMETRY.secondSeedOffset,
      crown: top ? dark : crown,
    });
  }
  if (top) {
    boxes.push({
      x,
      z,
      base: second,
      width: width * TOWER_GEOMETRY.topWidthScale,
      depth: depth * TOWER_GEOMETRY.topWidthScale,
      height: height - second,
      yaw: 0,
      seed: seed + TOWER_GEOMETRY.topSeedOffset,
      crown,
    });
  }
  return boxes;
}

function constructionSolids(block: Block): readonly BuildingSolid[] {
  const [x, z] = blockCentre(block);
  const { deck, podium } = TOWER_GEOMETRY;
  const width = (block.maxX - block.minX) * deck.width;
  const depth = (block.maxZ - block.minZ) * deck.depth;
  const floors = Math.max(deck.minFloors, Math.floor((block.height - podium) / deck.storey));
  const roof = podium + floors * deck.storey;
  const solids: BuildingSolid[] = [];
  const coreX = x + width * deck.coreOffset;
  const coreHw = width * deck.coreWidth * 0.5;
  const coreHd = depth * deck.coreDepth * 0.5;
  solids.push({ minX: coreX - coreHw, maxX: coreX + coreHw, minZ: z - coreHd, maxZ: z + coreHd, minY: podium, maxY: roof });
  for (let floor = 1; floor <= floors; floor++) {
    const top = podium + floor * deck.storey;
    solids.push({
      minX: x - width * 0.5,
      maxX: x + width * 0.5,
      minZ: z - depth * 0.5,
      maxZ: z + depth * 0.5,
      minY: top - deck.thickness,
      maxY: top,
    });
  }
  const halfPillar = deck.pillar * 0.5;
  for (const u of [-1, 0, 1]) {
    for (const v of [-1, 0, 1]) {
      const px = x + u * width * deck.edge * 0.5;
      const pz = z + v * depth * deck.edge * 0.5;
      solids.push({ minX: px - halfPillar, maxX: px + halfPillar, minZ: pz - halfPillar, maxZ: pz + halfPillar, minY: podium, maxY: roof });
    }
  }
  solids.push({
    minX: x - width * 0.5,
    maxX: x + width * 0.5,
    minZ: z + depth * 0.5 - deck.screenThickness * 0.5,
    maxZ: z + depth * 0.5 + deck.screenThickness * 0.5,
    minY: roof + deck.screenLift - deck.screenHeight * 0.5,
    maxY: roof + deck.screenLift + deck.screenHeight * 0.5,
  });
  return solids;
}

export function planTowerGeometry(world: Pick<WorldLayout, 'blocks' | 'facades' | 'map'>): TowerGeometryPlan {
  const towers = world.blocks.filter((block) => isTowerBlock(block) && !block.streetBuilding && block.height > TOWER_GEOMETRY.podium);
  const sites = closestBlocks(towers.filter((block) => block.kind === 'tower'), TOWER_GEOMETRY.construction);
  const sections = new Map<Block, readonly TowerTier[]>();
  const upperSolids = new Map<Block, readonly BuildingSolid[]>();
  const random = mulberry32(world.map.seed + TOWER_GEOMETRY.seedOffset);
  for (const block of towers) {
    const [x, z] = blockCentre(block);
    const w = block.maxX - block.minX;
    const d = block.maxZ - block.minZ;
    const form = world.facades.get(block)?.form ?? towerFacadeStyle(x, z);
    const profile = TOWER_FACADES[form] ?? TOWER_FACADES[0];
    const footprint = profile.upperFootprint;
    const upper = stackUpper(random, x, z, block.height - TOWER_GEOMETRY.podium, w * footprint, d * footprint);
    if (sites.has(block)) {
      upperSolids.set(block, constructionSolids(block));
      continue;
    }
    const widths = TOWER_GEOMETRY.widths[form] ?? TOWER_GEOMETRY.widths[0];
    const depths = TOWER_GEOMETRY.depths[form] ?? TOWER_GEOMETRY.depths[0];
    const placed = upper.map((tier, index): TowerTier => {
      const width = w * footprint * (widths[index] ?? widths[0]);
      const depth = d * footprint * (depths[index] ?? depths[0]);
      return {
        ...tier,
        width,
        depth,
        x: x + (w - width) * profile.setbackOffset,
        z: z - (d - depth) * profile.setbackOffset,
        base: tier.base + TOWER_GEOMETRY.podium,
        facadeForm: form,
        finish: upper[0]?.seed ?? block.tone,
        occupied: index === 0,
      };
    });
    sections.set(block, placed);
    const solids: BuildingSolid[] = placed.map((tier) => ({
      minX: tier.x - tier.width * 0.5,
      maxX: tier.x + tier.width * 0.5,
      minZ: tier.z - tier.depth * 0.5,
      maxZ: tier.z + tier.depth * 0.5,
      minY: tier.base,
      maxY: tier.base + tier.height,
    }));
    const eq = TOWER_GEOMETRY.podiumEquipment;
    const eqW = Math.min(w * eq.widthShare, eq.maxWidth);
    const eqD = Math.min(d * eq.depthShare, eq.maxDepth);
    const eqX = x + w * eq.offsetX;
    solids.push({
      minX: eqX - eqW * 0.5,
      maxX: eqX + eqW * 0.5,
      minZ: z - eqD * 0.5,
      maxZ: z + eqD * 0.5,
      minY: TOWER_GEOMETRY.podium,
      maxY: TOWER_GEOMETRY.podium + eq.height,
    });
    upperSolids.set(block, solids);
  }
  return { sections, sites, upperSolids };
}
