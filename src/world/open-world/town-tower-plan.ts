import { facadeCharacter, TOWER_FACADES } from '../../../sim/world/building-facade.ts';
import { planTowerGeometry, TOWER_GEOMETRY, type TowerTier } from '../../../sim/world/tower-tiers.ts';
import type { Block, World } from '../../../sim/world/world.ts';
import { PUNCHED_FACADE } from '../skyline.ts';
import { TOWER_BALCONY, towerBalconyFloors } from './tower-balconies.ts';

export const TOWN_TOWERS = {
  podium: TOWER_GEOMETRY.podium,
  widths: TOWER_GEOMETRY.widths,
  depths: TOWER_GEOMETRY.depths,
  construction: TOWER_GEOMETRY.construction,
  deck: { ...TOWER_GEOMETRY.deck, colour: 0x9b978a, screen: 0x4e6461 },
  frame: {
    colours: [0xc2b5a3, 0x667077, 0xb8b5a6, 0x909c9e],
    rail: [0x5d6059, 0x424d53, 0x48636b, 0x4d5e61],
    rim: 0.85, rimSeat: 0.07, edge: 0.34, roof: 1.55, spandrel: 0.48,
    verticalBays: [-0.35, -0.12, 0.13, 0.36],
    fins: { thickness: 1.1, reach: 1.02, cornerBays: [-0.35, 0.36] },
  },
  lift: {
    sites: [[-152, -225], [55, -105], [-349, 66]], offset: 0.34, depth: 2.4, width: 4.1,
    cheek: 0.64, top: 2.46, guide: 0.28, cabin: [2.71, 2.8, 1.02],
    dark: 0x3d4549, glass: 0x9a9890, period: 37, dwell: 0.19,
  },
  crane: {
    mastWidth: 2.65, mastBay: 4.4, boomBay: 5.1, member: 0.29, chord: 0.39, jibRise: 1.86,
    inverted: 3, length: 9, y: 1.4, mastExtra: 14, deckInset: 0.78, rotate: 0.96, period: 155, dwell: 0.11,
    paint: 0xb28034, drum: 0x666467, cab: 0x4f666a, wire: 0x3f4547,
    hook: [1.12, 1.04, 0.65], cable: 0.22, hang: 8.9,
    turnEven: 0.46, turnOdd: -0.88, phaseStep: 0.37,
    cabSize: [2.28, 2.32, 2.07], cabDrop: 0.7,
    drumLength: 4.3, drumHeight: 2.03, drumOffset: 2.6, drumDrop: 0.53,
    trolleyShare: 0.68, trolleyLength: 1.76, trolleyHeight: 0.76, trolleyDrop: 0.37,
  },
  bake: { tile: 56, guard: 4, filename: 'models/scenery/malibu-tower-light.png' },
} as const;

export type Triplet = readonly [number, number, number];

export interface TowerPart {
  readonly at: Triplet;
  readonly size: Triplet;
  readonly tint: number;
  readonly axis?: Triplet;
  readonly panelRun?: number;
  readonly finish?: 'roof' | 'poured';
}

export interface TowerLift {
  readonly cabin: TowerPart;
  readonly bottom: number;
  readonly travel: number;
  readonly phase: number;
}

export interface TownCrane {
  readonly pivot: Triplet;
  readonly turn: number;
  readonly phase: number;
  readonly jib: readonly TowerPart[];
}

export type TownTowerSection = TowerTier;

export interface TownTowerLayout {
  readonly sections: ReadonlyMap<Block, readonly TownTowerSection[]>;
  readonly sites: ReadonlySet<Block>;
  readonly parts: readonly TowerPart[];
  readonly lifts: readonly TowerLift[];
  readonly cranes: readonly TownCrane[];
}

const centre = (block: Block): readonly [number, number] => [(block.minX + block.maxX) / 2, (block.minZ + block.maxZ) / 2];
const isTower = (block: Block): boolean => block.kind === 'tower' || block.kind === 'office';
const box = (parts: TowerPart[], at: Triplet, size: Triplet, tint: number, panelRun?: number): void => {
  parts.push({ at, size, tint, panelRun });
};

function closestTowers(blocks: readonly Block[], markers: readonly (readonly [number, number])[]): Set<Block> {
  const chosen = new Set<Block>();
  for (const [x, z] of markers) {
    let best: Block | undefined;
    let closest = Infinity;
    for (const block of blocks) {
      if (chosen.has(block)) continue;
      const [cx, cz] = centre(block), distance = Math.hypot(x - cx, z - cz);
      if (distance < closest) { best = block; closest = distance; }
    }
    if (best) chosen.add(best);
  }
  return chosen;
}

function frameSection(parts: TowerPart[], section: TownTowerSection, moduleHeight: number, hasLift: boolean): void {
  const { x, z, base, width, depth, height, facadeForm } = section;
  const frame = TOWN_TOWERS.frame;
  const tint = frame.colours[facadeForm] ?? frame.colours[0];
  const rail = frame.rail[facadeForm] ?? frame.rail[0];
  const residential = facadeForm === 0 || facadeForm === 2;
  parts.push({ at: [x, base + height + frame.rim / 2 - frame.rimSeat, z], size: [width + frame.rim, frame.rim, depth + frame.rim], tint, finish: 'roof' });
  if (facadeForm === 3) {
    box(parts, [x + width / 2, base + height / 2 + frame.roof / 2, z], [frame.fins.reach, height + frame.roof, depth * frame.edge], tint);
  }
  const bays = residential ? frame.fins.cornerBays : frame.verticalBays;
  for (const side of [-1, 1]) {
    for (const bay of bays) {
      box(parts, [x + side * width / 2, base + height / 2, z + depth * bay], [frame.fins.reach, height, frame.fins.thickness], tint);
      if (hasLift && side === 1 && bay === frame.verticalBays[3]) continue;
      box(parts, [x + width * bay, base + height / 2, z + side * depth / 2], [frame.fins.thickness, height, frame.fins.reach], tint);
    }
  }
  const balcony = TOWER_BALCONY;
  if (residential && height >= balcony.minHeight) {
    const { storeys, spacing } = towerBalconyFloors(height, moduleHeight);
    for (let floor = spacing; floor < storeys; floor += spacing) {
      const y = base + floor * height / storeys;
      const offset = facadeForm === 0 ? -balcony.offset : balcony.offset;
      const reach = balcony.depth;
      const span = width * balcony.widthShare;
      box(parts, [x + width * offset, y - balcony.slab / 2, z + depth / 2 + reach / 2], [span, balcony.slab, reach], tint);
      box(parts, [x + width * offset, y + balcony.rail / 2, z + depth / 2 + reach], [span, balcony.rail, frame.spandrel], rail, span);
      box(parts, [x + width / 2 + reach / 2, y - balcony.slab / 2, z - depth * offset], [reach, balcony.slab, depth * balcony.widthShare], tint);
      box(parts, [x + width / 2 + reach, y + balcony.rail / 2, z - depth * offset], [frame.spandrel, balcony.rail, depth * balcony.widthShare], rail, depth * balcony.widthShare);
    }
  }
}

function liftFor(parts: TowerPart[], section: TownTowerSection): TowerLift {
  const { x, z, width, depth, base, height, seed } = section;
  const lift = TOWN_TOWERS.lift;
  const cx = x + width * lift.offset;
  const face = z + depth / 2;
  const y = base + height / 2;
  box(parts, [cx, y, face + lift.guide], [lift.width, height, lift.guide * 2], lift.dark);
  box(parts, [cx, base + height, face + lift.depth / 2], [lift.width, lift.top, lift.depth], lift.dark);
  for (const side of [-1, 1]) {
    box(parts, [cx + side * (lift.width - lift.cheek) / 2, y, face + lift.depth / 2], [lift.cheek, height, lift.depth], lift.dark);
  }
  const bottom = base + lift.cabin[1];
  return {
    cabin: { at: [cx, bottom, face + lift.depth - lift.cabin[2] / 2], size: lift.cabin, tint: lift.glass },
    bottom, travel: Math.max(0, height - lift.cabin[1] * 2 - lift.top), phase: seed,
  };
}

function member(out: TowerPart[], a: Triplet, b: Triplet, width: number, tint: number): void {
  const delta: Triplet = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  out.push({
    at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
    size: [width, Math.hypot(...delta), width], tint, axis: delta,
  });
}

function erectCrane(parts: TowerPart[], x: number, z: number, from: number, roof: number, index: number): TownCrane {
  const crane = TOWN_TOWERS.crane;
  const mastTop = roof + crane.mastExtra;
  const half = crane.mastWidth / 2;
  const corners = [[-half, -half], [half, -half], [half, half], [-half, half]] as const;
  const bays = Math.ceil((mastTop - from) / crane.mastBay);
  const pitch = (mastTop - from) / bays;
  corners.forEach(([dx, dz], i) => {
    const [ex, ez] = corners[(i + 1) % corners.length] ?? corners[0];
    const at = (y: number): Triplet => [x + dx, y, z + dz];
    const next = (y: number): Triplet => [x + ex, y, z + ez];
    member(parts, at(from), at(mastTop), crane.chord, crane.paint);
    for (let bay = 0; bay < bays; bay++) {
      const bottom = from + bay * pitch;
      member(parts, at(bottom), next(bottom), crane.member, crane.paint);
      member(parts, bay % 2 === 0 ? at(bottom) : next(bottom), bay % 2 === 0 ? next(bottom + pitch) : at(bottom + pitch), crane.member, crane.paint);
    }
  });
  const jib: TowerPart[] = [];
  const first = -crane.inverted * crane.boomBay, last = crane.length * crane.boomBay;
  const apex = (u: number): Triplet => [u, crane.y + crane.jibRise, 0];
  for (const side of [-1, 1]) {
    const lower = (u: number): Triplet => [u, crane.y, side * half];
    member(jib, lower(first), lower(last), crane.chord, crane.paint);
    for (let bay = -crane.inverted; bay < crane.length; bay++) {
      const u = bay * crane.boomBay;
      member(jib, lower(u), apex(u), crane.member, crane.paint);
      member(jib, lower(u + crane.boomBay), apex(u), crane.member, crane.paint);
    }
    member(jib, lower(last), apex(last), crane.member, crane.paint);
  }
  member(jib, apex(first), apex(last), crane.chord, crane.paint);
  box(jib, [0, crane.y - crane.cabDrop, half], crane.cabSize, crane.cab);
  box(jib, [first + crane.drumOffset, crane.y - crane.drumDrop, 0], [crane.drumLength, crane.drumHeight, crane.mastWidth], crane.drum);
  const trolley = last * crane.trolleyShare;
  box(jib, [trolley, crane.y - crane.trolleyDrop, 0], [crane.trolleyLength, crane.trolleyHeight, crane.mastWidth], crane.drum);
  box(jib, [trolley, crane.y - crane.hang / 2, 0], [crane.cable, crane.hang, crane.cable], crane.wire);
  box(jib, [trolley, crane.y - crane.hang, 0], crane.hook, crane.paint);
  return { pivot: [x, mastTop, z], turn: index % 2 === 0 ? crane.turnEven : crane.turnOdd, phase: index * crane.phaseStep, jib };
}

function construction(finished: TowerPart[], block: Block, index: number): TownCrane {
  const parts: TowerPart[] = [];
  const [x, z] = centre(block);
  const { deck, podium, crane } = TOWN_TOWERS;
  const width = (block.maxX - block.minX) * deck.width;
  const depth = (block.maxZ - block.minZ) * deck.depth;
  const floors = Math.max(deck.minFloors, Math.floor((block.height - podium) / deck.storey));
  const roof = podium + floors * deck.storey;
  const full = roof - podium;
  const coreX = x + width * deck.coreOffset;
  box(parts, [coreX, podium + full / 2, z], [width * deck.coreWidth, full, depth * deck.coreDepth], deck.colour);
  for (let floor = 1; floor <= floors; floor++) {
    const y = podium + floor * deck.storey;
    box(parts, [x, y - deck.thickness / 2, z], [width, deck.thickness, depth], deck.colour);
  }
  for (const u of [-1, 0, 1]) {
    for (const v of [-1, 0, 1]) {
      box(parts, [x + u * width * deck.edge / 2, podium + full / 2, z + v * depth * deck.edge / 2], [deck.pillar, full, deck.pillar], deck.colour);
    }
  }
  box(parts, [x, roof + deck.screenLift, z + depth / 2], [width, deck.screenHeight, deck.screenThickness], deck.screen);
  const cx = x - width * crane.deckInset / 2;
  const cz = z - depth * crane.deckInset / 2;
  const tower = erectCrane(parts, cx, cz, podium, roof, index);
  finished.push(...parts.map((part) => ({ ...part, finish: 'poured' as const })));
  return tower;
}

export function planTownTowers(world: World): TownTowerLayout {
  const geometry = planTowerGeometry(world);
  const { sections, sites } = geometry;
  const towers = world.blocks.filter((block) => isTower(block) && !block.streetBuilding && block.height > TOWN_TOWERS.podium);
  const liftSites = closestTowers(towers.filter((block) => block.kind === 'tower' && !sites.has(block)), TOWN_TOWERS.lift.sites);
  const parts: TowerPart[] = [], cranes: TownCrane[] = [], lifts: TowerLift[] = [];
  for (const block of towers) {
    if (sites.has(block)) {
      cranes.push(construction(parts, block, cranes.length));
      continue;
    }
    const placed = sections.get(block);
    if (!placed) continue;
    const form = placed[0]?.facadeForm ?? 0;
    const profile = TOWER_FACADES[form] ?? TOWER_FACADES[0];
    const moduleHeight = facadeCharacter(block.kind, block.tone) === 'punched' ? PUNCHED_FACADE.module[1] : profile.module[1];
    placed.forEach((section, index) => frameSection(parts, section, moduleHeight, index === 0 && liftSites.has(block)));
    const base = placed[0];
    if (base && liftSites.has(block)) lifts.push(liftFor(parts, base));
  }
  return { sections, sites, parts, lifts, cranes };
}

export function bakeGrid(sectionCount: number): { readonly columns: number; readonly size: number } {
  const size = 2 ** Math.ceil(Math.log2(Math.max(1, Math.ceil(Math.sqrt(sectionCount * 6))) * TOWN_TOWERS.bake.tile));
  return { size, columns: Math.floor(size / TOWN_TOWERS.bake.tile) };
}
