import { porchObstacles } from './porches.ts';
import { WARD } from './hospital.ts';
import { M } from '../dmath.ts';
import { lerp } from '../math.ts';
import { mulberry32 } from '../rng.ts';
import { nearestRoad, roadSample } from './roads.ts';
import type { Block, BlockKind, WorldLayout } from './world.ts';

export const TOWER_FACADES = [
  { module: [2.8, 3.6], opening: [0.23, 0.27, 0.79, 0], podiumBay: 4.5, podiumWidth: 0.49, podiumHeight: 0.48, upperFootprint: 0.91, setbackOffset: 0 },
  { module: [3.7, 3.1], opening: [0.046, 0.35, 0.76, 0.42], podiumBay: 7.15, podiumWidth: 0.9, podiumHeight: 0.37, upperFootprint: 0.97, setbackOffset: -0.14 },
  { module: [2, 4.14], opening: [0.21, 0.15, 0.94, 0], podiumBay: 3.75, podiumWidth: 0.47, podiumHeight: 0.71, upperFootprint: 0.85, setbackOffset: 0.28 },
  { module: [4.45, 3.78], opening: [0.08, 0.11, 0.92, 0.92], podiumBay: 6.25, podiumWidth: 0.81, podiumHeight: 0.74, upperFootprint: 0.89, setbackOffset: -0.31 },
] as const;

export const FACADE = {
  podium: 14,
  roadReach: 180,
  bayWidth: 5.2,
  bayRange: [0.82, 0.14],
  maxBays: 10,
  punchedBay: 3.5,
  maxPunchedBays: 14,
  punchedOfficeShare: 0.55,
  pier: { spacing: 3, width: 0.54, reach: 0.31, baseHeight: 0.88, plinthWidth: 0.77, plinthReach: 0.43, corniceClearance: 0.24 },
  skirting: [0.32, 0.09, 0.64, 0.24],
  floorBand: [0.36, 0.19, 0.17, 0.39],
  doorMargin: 0.06,
  warehousePier: { interval: 7.5, width: 0.34, reach: 0.21, clearTop: 0.3, minimumSpan: 9 },
  dock: { approach: 14, laneHalf: 1.74, laneShare: 0.44, maxBays: 5, targetWidth: [6.4, 1.4], widthShare: 0.74, padHeight: 0.4, padDepth: 1.7, padExtraWidth: 0.72 },
} as const;

export const DISPLAY_GLASS = {
  depth: 0.73, thickness: 0.028, frame: 0.092,
  mullion: { heightShare: 0.32, frameShare: 0.63, outset: 0.03, depth: 0.088 },
} as const;

export function displayCaseFrame(u: number, y: number, width: number, height: number): Trim[] {
  const { depth, frame, mullion } = DISPLAY_GLASS;
  const parts: Trim[] = [];
  for (const side of [-1, 1]) {
    parts.push({ u: u + side * width / 2, y, outset: depth, size: [frame, height + 2 * frame, frame], finish: 'fascia' });
    parts.push({ u, y: y + side * height / 2, outset: depth, size: [width, frame, frame], finish: 'fascia' });
  }
  parts.push({
    u, y: y + height * mullion.heightShare, outset: depth + mullion.outset,
    size: [width, frame * mullion.frameShare, mullion.depth], finish: 'fascia',
  });
  return parts;
}
const WINDOW_SPACING = {
  maxFloors: 5, studioHeight: 3.25,
  paneWidthRange: [0.93, 1.05], paneHeightRange: [0.9, 1.06], verticalVariation: 0.19,
  retailWidth: 0.86, retailHeight: 0.7,
} as const;

export const facadeRandom = (tone: number, yaw: number): (() => number) =>
  mulberry32(Math.round(tone * 0x7fffffff) ^ Math.round(yaw * 524287));

export function facadeWindowVariation(random: () => number) {
  return { variant: Math.floor(random() * 10_000), occupancy: random(), heightVariation: random(), widthVariation: random() };
}

export function facadeWindowGrid(span: number, height: number, character: FacadeCharacter, form: number) {
  const bays = facadeBayCount(character, span, form);
  const floors = Math.max(1, Math.min(WINDOW_SPACING.maxFloors, Math.floor(height / WINDOW_SPACING.studioHeight)));
  const bay = span / bays;
  return { bays, floors, bay, floorHeight: height / floors, bayCentre: (column: number) => -span / 2 + bay * (column + 0.5) };
}

export function facadeWindowDimensions(
  bay: number, floorHeight: number, widthShare: number, heightShare: number,
  { widthVariation, heightVariation }: ReturnType<typeof facadeWindowVariation>,
  retail: boolean,
) {
  const width = bay * (retail ? WINDOW_SPACING.retailWidth : widthShare) * lerp(...WINDOW_SPACING.paneWidthRange, widthVariation);
  const height = floorHeight * (retail ? WINDOW_SPACING.retailHeight : heightShare) * lerp(...WINDOW_SPACING.paneHeightRange, heightVariation);
  const y = floorHeight * 0.5 + (heightVariation - 0.5) * WINDOW_SPACING.verticalVariation;
  return { width, height, y };
}

export function cutsStorefrontEntry(u: number, bay: number, entryWidth: number): boolean {
  return entryWidth > 0 && Math.abs(u) < (bay + entryWidth) / 2;
}


export type FacadeFace = 'front' | 'rear' | 'side';
export type FacadeCharacter = 'curtain' | 'punched' | 'shopfront' | 'house' | 'plain';

export function facadeCharacter(kind: BlockKind, tone: number): FacadeCharacter {
  if (kind === 'house') return 'house';
  if (kind === 'shop' || kind === 'cafe') return 'shopfront';
  if (kind === 'office') return mulberry32(Math.round(tone * 0x3c6ef372))() < FACADE.punchedOfficeShare ? 'punched' : 'curtain';
  if (kind === 'tower') return 'curtain';
  return 'plain';
}

export function towerFacadeStyle(x: number, z: number): number {
  let hash = Math.imul(Math.round(x * 12), 0x27d4eb2d) ^ Math.imul(Math.round(z * 12), 0x165667b1);
  hash = Math.imul(hash ^ (hash >>> 15), 0x85ebca6b);
  return ((hash ^ (hash >>> 13)) >>> 0) % TOWER_FACADES.length;
}

export function facadeBayCount(character: FacadeCharacter, span: number, form: number): number {
  const profile = character === 'curtain' ? TOWER_FACADES[form] : undefined;
  const punched = character === 'punched';
  const [base, variation] = FACADE.bayRange;
  const target = profile?.podiumBay ?? (punched ? FACADE.punchedBay : FACADE.bayWidth * (base + form * variation));
  return Math.max(2, Math.min(punched ? FACADE.maxPunchedBays : FACADE.maxBays, Math.round(span / target)));
}

export function isProceduralBuilding(block: Block): block is Block & {
  readonly kind: Exclude<BlockKind, 'garage' | 'roadside'>;
  readonly streetBuilding?: undefined;
  readonly residence?: undefined;
} {
  return block.kind !== 'garage' && block.kind !== 'roadside' && !block.streetBuilding && !block.residence;
}

export type FrontageMap = Pick<WorldLayout, 'blocks' | 'index' | 'hospitals' | 'storefronts' | 'homes' | 'facades'>;

export function buildingFrontage(world: FrontageMap, block: Block) {
  const { minX, maxX, minZ, maxZ, kind } = block;
  const x = (minX + maxX) / 2, z = (minZ + maxZ) / 2;
  const width = maxX - minX, depth = maxZ - minZ;
  const height = kind === 'office' || kind === 'tower' ? Math.min(FACADE.podium, block.height) : block.height;
  const form = world.facades.get(block)?.form ?? towerFacadeStyle(x, z);
  const storefront = world.storefronts.get(block);
  const hospital = world.hospitals.has(block);
  const road = hospital ? 0 : storefront?.yaw ?? world.homes.get(block)?.yaw ?? facingRoad(world, x, z);
  const yaw = kind === 'warehouse' && !block.streetBuilding ? dockDirection(world, block, road) : road;
  return { x, z, width, depth, height, form, yaw, entryWidth: hospital ? WARD.width : storefront?.width ?? 0 };
}

type Frontage = ReturnType<typeof buildingFrontage>;

export function buildingFaces(frontage: Frontage) {
  const { yaw, width, depth, entryWidth } = frontage;
  return (['front', 'side', 'rear', 'side'] as const).map((face, quarter) => {
    const angle = yaw + quarter * M.PI / 2;
    const side = Math.abs(M.sin(angle)) > 0.5;
    return { face, yaw: angle, span: side ? depth : width, depth: side ? width : depth, entryWidth: quarter === 0 ? entryWidth : 0 };
  });
}

function facingRoad(world: FrontageMap, x: number, z: number): number {
  const hit = nearestRoad(world.index, x, z, FACADE.roadReach);
  if (!hit) return 0;
  const target = roadSample(hit.road, hit.index);
  const dx = target.x - x, dz = target.z - z;
  return Math.abs(dx) > Math.abs(dz) ? Math.sign(dx) * M.PI / 2 : (dz < 0 ? M.PI : 0);
}

export function loadingBays(span: number, form: number) {
  const [base, variation] = FACADE.dock.targetWidth;
  const count = Math.min(FACADE.dock.maxBays, Math.max(2, Math.round(span / (base + form * variation))));
  const gap = span / (count + 1);
  return Array.from({ length: count }, (_, i) => ({ u: -span / 2 + (i + 1) * gap, width: gap * FACADE.dock.widthShare }));
}

export function loadingHalfWidth(width: number) {
  return Math.min(FACADE.dock.laneHalf, width * FACADE.dock.laneShare);
}

function dockDirection(world: FrontageMap, block: Block, road: number) {
  for (const turn of [0, 1, -1, 2]) {
    const yaw = road + turn * M.PI / 2;
    const dx = Math.round(M.sin(yaw)) * FACADE.dock.approach, dz = Math.round(M.cos(yaw)) * FACADE.dock.approach;
    if (!world.blocks.some(other => other !== block && other.minX < block.maxX + dx && other.maxX > block.minX + dx &&
      other.minZ < block.maxZ + dz && other.maxZ > block.minZ + dz)) return yaw;
  }
  return road;
}

export function loadingAccess(world: FrontageMap) {
  return world.blocks.flatMap((block) => {
    if (block.kind !== 'warehouse' || !isProceduralBuilding(block)) return [];
    const front = buildingFrontage(world, block);
    const face = buildingFaces(front)[0];
    if (!face) return [];
    const nx = M.sin(face.yaw), nz = M.cos(face.yaw);
    const lateral = Math.abs(nx) > 0.5;
    const reach = FACADE.dock.approach / 2;
    const v = face.depth / 2 + reach;
    return loadingBays(face.span, front.form).map(({ u, width }) => {
      const x = front.x + nx * v + nz * u, z = front.z + nz * v - nx * u;
      const half = loadingHalfWidth(width);
      return { x, z, nx, nz, yaw: 0, halfWidth: lateral ? reach : half, halfLength: lateral ? half : reach };
    });
  });
}

export function inLoadingLane(lanes: ReturnType<typeof loadingAccess>, at: { x: number; z: number }, margin: number) {
  return lanes.some(lane => Math.abs(at.x - lane.x) < lane.halfWidth + margin && Math.abs(at.z - lane.z) < lane.halfLength + margin);
}

type Face = ReturnType<typeof buildingFaces>[number];

interface Trim {
  readonly u: number;
  readonly y: number;
  readonly outset: number;
  readonly size: readonly [number, number, number];
  readonly finish: 'stone' | 'fascia';
}

export function facadeTrim(
  block: Block,
  { face, span, entryWidth }: Face,
  height: number,
  form: number,
  openings?: readonly { readonly lo: number; readonly hi: number }[],
): Trim[] {
  const parts: Trim[] = [];
  const front = face === 'front';
  const { kind } = block;
  const cuts: { readonly lo: number; readonly hi: number }[] = [];
  if (entryWidth > 0) cuts.push({ lo: -entryWidth / 2, hi: entryWidth / 2 });
  if (openings) {
    for (const op of openings) cuts.push(op);
  }
  cuts.sort((a, b) => a.lo - b.lo);
  const addBand = ([y, outset, h, d]: readonly [number, number, number, number], finish: Trim['finish']): void => {
    if (cuts.length === 0) {
      parts.push({ u: 0, y, outset, size: [span, h, d], finish });
      return;
    }
    let cursor = -span / 2;
    for (const cut of cuts) {
      const lo = Math.max(cursor, cut.lo);
      if (lo - cursor > 0.08) {
        parts.push({ u: (cursor + lo) / 2, y, outset, size: [lo - cursor, h, d], finish });
      }
      if (cut.hi > cursor) cursor = Math.min(span / 2, cut.hi);
    }
    if (span / 2 - cursor > 0.08) {
      parts.push({ u: (cursor + span / 2) / 2, y, outset, size: [span / 2 - cursor, h, d], finish });
    }
  };
  if (kind !== 'house' || !front) addBand(FACADE.skirting, 'fascia');
  if (kind === 'warehouse' && front) {
    const { padHeight, padDepth, padExtraWidth } = FACADE.dock;
    for (const { u, width } of loadingBays(span, form)) {
      parts.push({ u, y: padHeight / 2, outset: padDepth / 2, size: [width + padExtraWidth, padHeight, padDepth], finish: 'stone' });
    }
  } else if (kind !== 'house' && front) {
    addBand(FACADE.floorBand, 'stone');
  }
  if (kind === 'warehouse' && !front && span >= FACADE.warehousePier.minimumSpan) {
    const { interval, width, reach, clearTop } = FACADE.warehousePier;
    const panels = Math.max(2, Math.round(span / interval));
    const top = height - clearTop;
    const bottom = FACADE.skirting[0] + FACADE.skirting[2] / 2;
    for (let joint = 1; joint < panels; joint++) {
      const u = (joint / panels - 0.5) * span;
      parts.push({ u, y: (bottom + top) / 2, outset: reach / 2, size: [width, top - bottom, reach], finish: 'fascia' });
    }
  }
  if (kind === 'office' || kind === 'tower') {
    const pier = FACADE.pier, pierHeight = height - pier.corniceClearance;
    const bays = facadeBayCount(facadeCharacter(kind, block.tone), span, form);
    for (let joint = 0; joint <= bays; joint++) {
      if (joint !== 0 && joint !== bays && (joint + form) % pier.spacing !== 0) continue;
      const u = (joint / bays - 0.5) * (span - pier.plinthWidth);
      if (cuts.some((cut) => u + pier.plinthWidth * 0.5 > cut.lo && u - pier.plinthWidth * 0.5 < cut.hi)) continue;
      parts.push({ u, y: pierHeight / 2, outset: pier.reach / 2, size: [pier.width, pierHeight, pier.reach], finish: 'stone' });
      parts.push({ u, y: pier.baseHeight / 2, outset: pier.plinthReach / 2, size: [pier.plinthWidth, pier.baseHeight, pier.plinthReach], finish: 'fascia' });
    }
  }
  return parts;
}

export function warehouseOpenings(world: Pick<WorldLayout, 'standaloneInteriors'>, block: Block, quarter: number): readonly { readonly lo: number; readonly hi: number }[] | undefined {
  const plan = world.standaloneInteriors.get(block);
  if (plan?.kind !== 'warehouse' || quarter !== 0) return undefined;
  const cosine = M.cos(plan.yaw), sine = M.sin(plan.yaw);
  return plan.doors.map((door) => {
    const u = (door.x - plan.x) * cosine - (door.z - plan.z) * sine, half = door.width / 2 + FACADE.doorMargin;
    return { lo: u - half, hi: u + half };
  });
}

export function buildingTrimObstacles(world: WorldLayout) {
  return world.blocks.filter(isProceduralBuilding).flatMap((block) => {
    const frontage = buildingFrontage(world, block);
    const commercial = world.commercialInteriors.blocks.get(block);
    const trim = buildingFaces(frontage).flatMap((face, quarter) => {
      const { yaw, depth } = face;
      const sine = M.sin(yaw), cosine = M.cos(yaw);
      const openings = commercial?.openingsByQuarter.get(quarter) ?? warehouseOpenings(world, block, quarter);
      return facadeTrim(block, face, frontage.height, frontage.form, openings).map(({ u, y, outset, size: [width, height, length] }) => {
        const v = depth / 2 + outset;
        return {
          kind: 'building-trim' as const,
          x: frontage.x + u * cosine + v * sine,
          y: y - height / 2,
          z: frontage.z - u * sine + v * cosine,
          yaw, height, halfWidth: width / 2, halfLength: length / 2,
        };
      });
    });
    const home = world.homes.get(block);
    return home ? [...trim, ...porchObstacles(home, frontage.form)] : trim;
  });
}
