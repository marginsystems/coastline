import * as THREE from 'three';
import type { GardenStrip, HouseLot } from '../../../sim/world/neighborhoods.ts';
import { createDraft, FACES, type Face, type Footprint, type Skin } from './residence-draft.ts';

export const GARDEN_WALL = {
  district: 260,
  foundation: -0.4,
  hedgeStep: 12,
  hedge: 0x5d7a3a,
  capStone: 0xb9ad99,
  cornerDrop: 0.02,
  shortest: 0.4,
  besideGap: 0.2,
  shades: { rail: 0.9, plinth: 0.78, timberPost: 0.8, pier: 0.96 },
  timber: {
    bay: 3, post: 0.13, postRise: 0.07, rail: 0.05, railOver: 0.035, boardInset: 0.05, shade: [0.84, 1.12],
    tints: [0x9a6f4a, 0x84715e, 0x7d5a40, 0xa88a68],
  },
  stucco: { bay: 5, post: 0.36, postRise: 0.12, rail: 0.08, railOver: 0.05, plinth: 0.3, plinthOver: 0.025, shade: [0.94, 1.04], tints: [0xc8a884, 0xb58f70, 0xcdb796, 0xa68a72] },
  brick: { bay: 4.2, post: 0.36, postRise: 0.12, rail: 0.08, railOver: 0.05, plinth: 0.22, plinthOver: 0.025, shade: [0.92, 1.06], tints: [0xa8705a, 0x96604c, 0xb07f63] },
  shares: { timber: 0.46, stucco: 0.76 },
} as const;

export type BoundaryKind = 'timber' | 'stucco' | 'brick';

const scatter = (a: number, b: number): number => {
  const wave = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return wave - Math.floor(wave);
};

export function boundaryKind({ x, z }: Pick<HouseLot, 'x' | 'z'>): BoundaryKind {
  const pick = scatter(x, z);
  return pick < GARDEN_WALL.shares.timber ? 'timber' : pick < GARDEN_WALL.shares.stucco ? 'stucco' : 'brick';
}

type Draft = ReturnType<typeof createDraft>;

interface Run {
  readonly alongX: boolean;
  readonly length: number;
  readonly thickness: number;
  readonly long: readonly Face[];
  readonly ends: readonly Face[];
  part(from: number, to: number, grow?: number): Footprint;
}

const runsAlongX = ({ minX, maxX, minZ, maxZ }: GardenStrip): boolean => maxX - minX > maxZ - minZ;

function runOf(strip: GardenStrip): Run {
  const { minX, maxX, minZ, maxZ } = strip, alongX = runsAlongX(strip);
  return alongX ? {
    alongX, length: maxX - minX, thickness: maxZ - minZ, long: ['front', 'back'], ends: ['left', 'right'],
    part: (from, to, grow = 0) => ({ u0: minX + from, u1: minX + to, back: minZ - grow, front: maxZ + grow }),
  } : {
    alongX, length: maxZ - minZ, thickness: maxX - minX, long: ['left', 'right'], ends: ['back', 'front'],
    part: (from, to, grow = 0) => ({ u0: minX - grow, u1: maxX + grow, back: minZ + from, front: minZ + to }),
  };
}

function plantHedge(draft: Draft, strip: GardenStrip): void {
  const run = runOf(strip), pieces = Math.max(1, Math.ceil(run.length / GARDEN_WALL.hedgeStep)), leaf: Skin = { skin: 'leaf', tint: GARDEN_WALL.hedge };
  for (let i = 0; i < pieces; i++) {
    const faces = [...run.long, ...run.ends.filter((_, k) => i === (k === 0 ? 0 : pieces - 1))];
    draft.box(run.part(run.length * i / pieces, run.length * (i + 1) / pieces), GARDEN_WALL.foundation, strip.height, leaf, leaf, faces);
  }
}

export function buildBoundary(draft: Draft, strip: GardenStrip, kind: BoundaryKind, tone: number): void {
  const look = GARDEN_WALL[kind], run = runOf(strip), { foundation, shades } = GARDEN_WALL, drop = run.alongX ? 0 : GARDEN_WALL.cornerDrop, top = strip.height - drop;
  const bays = Math.max(1, Math.round(run.length / look.bay)), tint = look.tints[Math.floor(tone * look.tints.length) % look.tints.length] ?? look.tints[0];
  const color = new THREE.Color();
  const shaded = (gain: number): number => color.setHex(tint).multiplyScalar(gain).getHex();
  const skin = kind === 'timber' ? 'plank' : kind, stone: Skin = kind === 'timber' ? { skin: 'plain', tint: shaded(shades.rail) } : { skin: 'gravel', tint: GARDEN_WALL.capStone };
  const inset = 'boardInset' in look ? -look.boardInset : 0;
  for (let i = 0; i < bays; i++) {
    const from = run.length * i / bays, to = run.length * (i + 1) / bays;
    const gain = look.shade[0] + (look.shade[1] - look.shade[0]) * scatter(strip.minX + i * 3.7, strip.minZ + tone);
    draft.box(run.part(from, to, inset), foundation, top - look.rail, { skin, tint: shaded(gain) }, null, run.long);
    draft.box(run.part(from, to, inset + look.railOver), top - look.rail, top, stone, stone, run.long, false);
    if ('plinth' in look) draft.box(run.part(from, to, look.plinthOver), foundation, look.plinth - drop, { skin, tint: shaded(shades.plinth) }, { skin: 'plain', tint: shaded(shades.plinth) }, run.long);
  }
  const wide = look.post / 2, grow = (look.post - run.thickness) / 2, post: Skin = kind === 'timber' ? { skin: 'plain', tint: shaded(shades.timberPost) } : { skin, tint: shaded(shades.pier) };
  for (let i = 0; i <= bays; i++) {
    const at = Math.min(run.length - wide, Math.max(wide, run.length * i / bays)), head = top + look.postRise;
    draft.box(run.part(at - wide, at + wide, grow), foundation, head, post, kind === 'timber' ? post : null);
    if (kind !== 'timber') draft.box(run.part(at - wide - look.railOver, at + wide + look.railOver, grow + look.railOver), head, head + look.rail, stone, stone, FACES, false);
  }
}

export function separateWalls(lots: readonly HouseLot[]): { readonly lot: HouseLot; readonly wall: GardenStrip }[] {
  const kept: { readonly lot: HouseLot; readonly wall: GardenStrip }[] = [];
  for (const lot of lots) for (const wall of lot.walls) {
    const alongX = runsAlongX(wall);
    let pieces: GardenStrip[] = [wall];
    for (const { wall: other } of kept) {
      const gapX = alongX ? 0 : GARDEN_WALL.besideGap, gapZ = alongX ? GARDEN_WALL.besideGap : 0;
      if (runsAlongX(other) !== alongX || other.minX >= wall.maxX + gapX || other.maxX <= wall.minX - gapX || other.minZ >= wall.maxZ + gapZ || other.maxZ <= wall.minZ - gapZ) continue;
      pieces = pieces.flatMap((piece) => alongX
        ? [{ ...piece, maxX: Math.min(piece.maxX, other.minX) }, { ...piece, minX: Math.max(piece.minX, other.maxX) }]
        : [{ ...piece, maxZ: Math.min(piece.maxZ, other.minZ) }, { ...piece, minZ: Math.max(piece.minZ, other.maxZ) }]);
      pieces = pieces.filter(({ minX, maxX, minZ, maxZ }) => (alongX ? maxX - minX : maxZ - minZ) > GARDEN_WALL.shortest);
    }
    kept.push(...pieces.map((piece) => ({ lot, wall: piece })));
  }
  return kept;
}

export function buildBoundaries(lots: readonly HouseLot[], material: THREE.Material): THREE.Group {
  const group = new THREE.Group(), districts = new Map<string, Draft>();
  group.name = 'Garden walls and hedges';
  const draftAt = ({ minX, maxX, minZ, maxZ }: GardenStrip): Draft => {
    const key = `${Math.floor((minX + maxX) / 2 / GARDEN_WALL.district)},${Math.floor((minZ + maxZ) / 2 / GARDEN_WALL.district)}`;
    const draft = districts.get(key) ?? createDraft();
    districts.set(key, draft);
    return draft;
  };
  for (const lot of lots) for (const hedge of lot.hedges) plantHedge(draftAt(hedge), hedge);
  for (const { lot, wall } of separateWalls(lots)) buildBoundary(draftAt(wall), wall, boundaryKind(lot), lot.tone);
  for (const draft of districts.values()) {
    const mesh = new THREE.Mesh(draft.geometry(), material);
    mesh.name = 'Garden walls and hedges';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}
