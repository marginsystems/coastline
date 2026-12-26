import type { HomePiece, HomePieceKind } from '../../../sim/world/home-rooms.ts';
import { armchair, bed, bedside, bench, cabinet, chair, desk, drawers, floorLamp, fridge, kitchen, PIECE, plant, sofa, table, television, type Spot } from './furniture-pieces.ts';
import { turned, type FittingBucket, type FittingPut } from './interior-put.ts';
import { washer } from './shop-goods.ts';

export interface HomeStyle {
  readonly textile: number;
  readonly accent: number;
  readonly wood: number;
  readonly cabinet: number;
  readonly bedding: number;
  readonly pick: number;
}

type Tone = number | 'textile' | 'accent' | 'wood' | 'cabinet' | 'bedding';
type Part = readonly [bucket: FittingBucket, u: number, y: number, w: number, width: number, height: number, depth: number, tone: Tone, yaw?: number, pitch?: number];

const QUARTER = Math.PI / 2;

export const HOME_TINTS = {
  white: 0xece8de, glass: 0xcfe0e4, clay: 0xb5654a, claySoil: 0x8e4a35, leaf: 0x4c7f4f, paleLeaf: 0x6b8c5d, sand: 0xd9c7a3, sea: 0x2f6f78, water: 0xb7cfd3, seat: 0xdedad0,
  iron: 0x33383d, shoe: 0x4a3a30, orange: 0xd48a2f, lemon: 0xc7a13a, apple: 0xb5482f, pear: 0x7d9b4a, ball: 0xc8573b, block: 0xe2b04a,
} as const;

const T = HOME_TINTS;

export const HOME_PARTS = {
  coffee: [
    ['joinery', -0.28, 0.44, 0.06, 0.32, 0.035, 0.24, T.sea, 0.12], ['joinery', -0.27, 0.47, 0.06, 0.28, 0.03, 0.21, T.clay, -0.1],
    ['cone', 0.26, 0.455, -0.04, 0.3, 0.07, 0.3, T.white, 0, Math.PI], ['ball', 0.22, 0.49, -0.02, 0.09, 0.09, 0.09, T.orange], ['ball', 0.31, 0.49, -0.07, 0.09, 0.09, 0.09, T.lemon], ['ball', 0.28, 0.49, 0.03, 0.09, 0.09, 0.09, T.apple],
  ],
  vase: [
    ['round', 0, 0.09, 0, 0.13, 0.18, 0.13, T.clay], ['round', 0, 0.2, 0, 0.08, 0.05, 0.08, T.clay],
    ['fabric', 0, 0.36, 0, 0.05, 0.34, 0.012, T.leaf], ['fabric', 0.05, 0.34, 0.02, 0.05, 0.32, 0.012, T.paleLeaf, 1.2, 0.3], ['fabric', -0.05, 0.34, 0.02, 0.05, 0.32, 0.012, T.leaf, -1.2, 0.34], ['fabric', 0, 0.33, -0.05, 0.05, 0.3, 0.012, T.paleLeaf, 2.8, 0.32],
  ],
  bowl: [['cone', 0, 0.05, 0, 0.32, 0.09, 0.32, T.sand, 0, Math.PI], ['ball', -0.06, 0.11, 0.02, 0.1, 0.1, 0.1, T.apple], ['ball', 0.05, 0.11, 0.05, 0.1, 0.1, 0.1, T.lemon], ['ball', 0.02, 0.12, -0.06, 0.1, 0.1, 0.1, T.pear]],
  mirror: [['joinery', 0, 1.62, 0.02, 0.78, 0.98, 0.035, 'wood'], ['joinery', 0, 1.62, 0.041, 0.7, 0.9, 0.008, T.glass]],
  coats: [
    ['joinery', 0, 1.68, 0.02, 1.2, 0.12, 0.03, 'wood'],
    ['fabric', -0.42, 1.24, 0.1, 0.34, 0.84, 0.13, T.sea], ['fabric', 0, 1.3, 0.09, 0.3, 0.72, 0.11, 'accent'], ['fabric', 0.4, 1.4, 0.07, 0.24, 0.5, 0.08, T.sand],
    ['joinery', -0.36, 0.05, 0.1, 0.11, 0.09, 0.28, T.shoe], ['joinery', -0.22, 0.05, 0.1, 0.11, 0.09, 0.28, T.shoe], ['joinery', 0.2, 0.05, 0.1, 0.1, 0.08, 0.26, T.white], ['joinery', 0.33, 0.05, 0.1, 0.1, 0.08, 0.26, T.white],
  ],
  worktop: [
    ['round', -0.1, 0.08, -0.18, 0.12, 0.2, 0.12, T.white], ['round', -0.1, 0.19, -0.18, 0.125, 0.025, 0.125, 'wood'], ['round', 0.06, 0.06, -0.18, 0.1, 0.15, 0.1, T.white], ['round', 0.06, 0.145, -0.18, 0.105, 0.02, 0.105, 'wood'],
    ['joinery', -0.42, 0.17, -0.24, 0.24, 0.34, 0.03, 'wood', 0, -0.12],
  ],
  pot: [['round', 0, 0.09, 0, 0.24, 0.15, 0.24, T.clay], ['round', 0, 0.17, 0, 0.25, 0.018, 0.25, T.claySoil], ['ball', 0, 0.19, 0, 0.04, 0.04, 0.04, T.iron]],
  stool: [['round', 0, 0.68, 0, 0.36, 0.06, 0.36, 'accent'], ['round', 0, 0.36, 0, 0.045, 0.62, 0.045, T.iron], ['round', 0, 0.018, 0, 0.36, 0.03, 0.36, T.iron], ['ring', 0, 0.24, 0, 0.3, 0.3, 0.6, T.iron, 0, QUARTER]],
  roundTable: [['round', 0, 0.725, 0, 1.1, 0.04, 1.1, 'wood'], ['round', 0, 0.37, 0, 0.1, 0.68, 0.1, T.white], ['round', 0, 0.025, 0, 0.56, 0.04, 0.56, T.white]],
  setting: [['round', 0, 0.006, 0, 0.27, 0.012, 0.27, T.white], ['round', 0, 0.014, 0, 0.17, 0.008, 0.17, T.sand], ['round', 0.2, 0.05, -0.12, 0.07, 0.1, 0.07, T.glass]],
  tub: [
    ['joinery', 0, 0.29, 0, 1.76, 0.58, 0.8, T.white], ['joinery', 0, 0.578, 0, 1.52, 0.012, 0.58, T.water],
    ['round', -0.7, 0.68, -0.28, 0.035, 0.2, 0.035, PIECE.steel], ['round', -0.63, 0.77, -0.28, 0.03, 0.17, 0.03, PIECE.steel, QUARTER, QUARTER],
    ['fabric', 0.55, 0.585, 0.36, 0.42, 0.05, 0.12, 'accent'], ['fabric', 0.55, 0.43, 0.41, 0.42, 0.3, 0.025, 'accent'],
    ['round', 0.72, 0.65, -0.3, 0.07, 0.14, 0.07, T.clay], ['round', 0.61, 0.64, -0.3, 0.06, 0.12, 0.06, T.sea],
  ],
  basin: [
    ['round', 0, 0.94, 0.02, 0.44, 0.13, 0.36, T.white], ['round', 0, 1.004, 0.02, 0.37, 0.006, 0.29, T.water],
    ['round', 0, 1.02, -0.17, 0.03, 0.24, 0.03, PIECE.steel], ['round', 0, 1.13, -0.11, 0.026, 0.14, 0.026, PIECE.steel, 0, QUARTER],
    ['round', 0.4, 0.95, -0.08, 0.07, 0.15, 0.07, T.sea], ['fabric', -0.42, 0.91, 0, 0.26, 0.08, 0.2, 'accent'],
  ],
  toilet: [
    ['joinery', 0, 0.58, -0.24, 0.38, 0.38, 0.17, T.white], ['joinery', 0, 0.775, -0.24, 0.4, 0.03, 0.19, T.white], ['joinery', 0.1, 0.795, -0.24, 0.05, 0.012, 0.05, PIECE.steel],
    ['round', 0, 0.19, 0.03, 0.25, 0.38, 0.38, T.white], ['round', 0, 0.38, 0.07, 0.38, 0.05, 0.5, T.white], ['round', 0, 0.415, 0.07, 0.36, 0.025, 0.48, T.seat],
  ],
  roll: [['round', 0.42, 0.7, -0.27, 0.11, 0.1, 0.11, T.white, QUARTER, QUARTER]],
  toys: [
    ['ball', -0.28, 0.58, 0, 0.24, 0.24, 0.24, T.ball], ['joinery', 0.06, 0.53, 0.02, 0.13, 0.13, 0.13, T.block, 0.3], ['joinery', 0.22, 0.53, -0.02, 0.13, 0.13, 0.13, T.sea, -0.2], ['joinery', 0.14, 0.66, 0, 0.13, 0.13, 0.13, T.pear, 0.5],
  ],
  basket: [['round', 0, 0.12, 0, 0.36, 0.24, 0.3, T.sand], ['fabric', 0, 0.25, 0, 0.3, 0.07, 0.24, T.white]],
  linen: [['fabric', -0.42, 0.07, 0, 0.42, 0.13, 0.3, T.white], ['fabric', -0.42, 0.19, 0, 0.4, 0.1, 0.29, 'accent'], ['fabric', 0.4, 0.07, 0, 0.42, 0.13, 0.3, T.sand]],
} as const satisfies Readonly<Record<string, readonly Part[]>>;

export const HOME_FIT = {
  shade: { turns: [0, Math.PI / 3, -Math.PI / 3], across: 0.577, least: 0.1 },
  bookcase: { board: 0.03, shelves: 5, plinth: 0.08, side: 0.012, back: { inset: 0.04, drop: 0.03, thick: 0.02 }, shelf: { inset: 0.05, back: 0.02 }, stock: { inset: 0.12, share: 0.62 }, jar: { along: 0.33, y: 0.08, size: 0.12, height: 0.16 }, orb: { along: 0.34, y: 0.07, size: 0.14 }, rows: [[-0.2, 0.52, 0.26], [0.18, 0.56, 0.22], [-0.24, 0.42, 0.24], [0.1, 0.7, 0.25], [-0.1, 0.6, 0.23]] },
  pantry: { shelves: 4, tins: 0.26, forward: 0.02, inset: 0.14, share: 0.6 },
  splash: { y: 1.255, height: 0.62, thick: 0.02, over: 0.04, tint: 0xd9e0da },
  counter: { y: 0.94, pot: 0.64, potTurn: 0.12 },
  island: { overhang: 0.08, knees: 0.3, bowl: -0.5, top: 0.05, seat: 0.24, stools: [-0.72, 0, 0.72], pendants: [-0.6, 0.6] },
  dining: { seats: [-0.72, 0, 0.72], tuck: 0.24, heads: 0.26, setting: 0.2 },
  breakfast: { tuck: 0.2, chairs: 4 },
  television: { screen: 1.5, vase: 0.16 },
  sideboard: { vase: -0.32, bowl: 0.26 },
  console: { vase: 0.34, lamp: -0.34, base: [0.13, 0.024], stem: [0.022, 0.24], stemY: 0.13, shade: [0.22, 0.17], shadeY: 0.32 },
  bed: { w: 0.05, side: 0.06, end: 0.12 },
  dresser: { drawers: 4, mirror: 0.06, vase: -0.36 },
  vanity: { drop: 0.03, top: 0.04, topY: 0.01, over: 0.02, mirror: 0.08, light: { u: 0.5, y: 1.76, out: 0.08, size: 0.1, height: 0.22 } },
  basket: 1.03,
  pendant: { bottom: 1.95, size: 0.36, height: 0.24, cord: 0.018, ceiling: 3.04, glow: 0.62, glowThick: 0.02 },
  lampTint: 0xffe4b8,
  stand: 0.88,
} as const;

const F = HOME_FIT;
const tint = (tone: Tone, style: HomeStyle): number => typeof tone === 'number' ? tone : style[tone];

export function layParts(put: FittingPut, parts: readonly Part[], y: number, style: HomeStyle): void {
  for (const [bucket, u, up, w, width, height, depth, tone, yaw = 0, pitch = 0] of parts) put(bucket, u, y + up, w, width, height, depth, tint(tone, style), { yaw, pitch });
}

export function roundShade(put: FittingPut, u: number, y: number, w: number, size: number, height: number, colour: number = F.lampTint): void {
  for (const yaw of F.shade.turns) put('lamps', u, y, w, size, height, size * F.shade.across, colour, { yaw });
}

export function withRoundShades(put: FittingPut): FittingPut {
  return (bucket, u, y, w, width, height, depth, colour, extra) => {
    if (bucket === 'lamps' && depth > F.shade.least) roundShade(put, u, y, w, width, height, colour);
    else put(bucket, u, y, w, width, height, depth, colour, extra);
  };
}

export function pendant(put: FittingPut, u: number, w: number, floor: number, colour: number): void {
  const { bottom, size, height, cord, ceiling, glow, glowThick } = F.pendant, top = floor + bottom + height;
  put('cone', u, floor + bottom + height / 2, w, size, height, size, colour);
  put('round', u, (top + ceiling) / 2, w, cord, ceiling - top, cord, PIECE.iron);
  roundShade(put, u, floor + bottom, w, size * glow, glowThick);
}

function shelves(put: FittingPut, spot: Spot, width: number, depth: number, height: number, style: HomeStyle, stock: 'spines' | 'goods'): void {
  const { board, plinth, rows, side: rear, back, shelf, stock: books, jar, orb } = F.bookcase, count = stock === 'spines' ? F.bookcase.shelves : F.pantry.shelves, gap = (height - plinth - board) / count, floor = spot.floor;
  for (const side of [-1, 1]) put('joinery', side * (width - board) / 2, floor + height / 2, 0, board, height, depth, style.wood);
  put('joinery', 0, floor + height / 2, -depth / 2 + rear, width - back.inset, height - back.drop, back.thick, style.wood);
  for (let i = 0; i <= count; i++) put('joinery', 0, floor + plinth + gap * i, 0, width - shelf.inset, board, depth - shelf.back, style.wood);
  for (let i = 0; i < count; i++) {
    const base = floor + plinth + board / 2 + gap * i, [at, share, tall] = rows[(i + style.pick) % rows.length] ?? rows[0], run = (width - books.inset) * share, side = i % 2 ? -1 : 1;
    if (stock === 'goods') {
      put('goods', 0, base + F.pantry.tins / 2, F.pantry.forward, width - F.pantry.inset, F.pantry.tins, depth * F.pantry.share, i % 2 ? style.accent : style.cabinet);
      continue;
    }
    put('spines', side * at * width, base + tall / 2, 0, run, tall, depth * books.share, i % 2 ? style.accent : style.textile);
    if (i % 2) put('round', -side * width * jar.along, base + jar.y, F.pantry.forward, jar.size, jar.height, jar.size, T.clay);
    else put('ball', -side * width * orb.along, base + orb.y, F.pantry.forward, orb.size, orb.size, orb.size, T.sand);
  }
}

type Draw = (put: FittingPut, spot: Spot, piece: HomePiece, style: HomeStyle) => void;

const DRAW: Readonly<Record<HomePieceKind, Draw>> = {
  sofa: (put, spot, { width, depth }, { textile, accent }) => sofa(put, spot, width, depth, textile, accent),
  armchair: (put, spot, _, { bedding, accent }) => armchair(put, spot, bedding, accent),
  coffee(put, spot, { width, depth, height }, style) {
    table(put, spot, width, depth, height, style.wood);
    layParts(put, HOME_PARTS.coffee, spot.floor, style);
  },
  television(put, spot, { width, height }, style) {
    television(put, spot, F.television.screen, width, style.wood);
    layParts(turned(put, -width / 2 + F.television.vase, 0), HOME_PARTS.vase, spot.floor + height, style);
  },
  bookcase: (put, spot, { width, depth, height }, style) => shelves(put, spot, width, depth, height, style, 'spines'),
  pantry: (put, spot, { width, depth, height }, style) => shelves(put, spot, width, depth, height, style, 'goods'),
  sideboard(put, spot, { width, depth, height }, style) {
    cabinet(put, spot, width, depth, height, style.wood);
    layParts(turned(put, width * F.sideboard.vase, 0), HOME_PARTS.vase, spot.floor + height, style);
    layParts(turned(put, width * F.sideboard.bowl, 0), HOME_PARTS.bowl, spot.floor + height, style);
  },
  console(put, spot, { width, depth, height }, style) {
    table(put, spot, width, depth, height, style.wood);
    layParts(turned(put, 0, -depth / 2), HOME_PARTS.mirror, spot.floor, style);
    layParts(turned(put, width * F.console.vase, 0), HOME_PARTS.vase, spot.floor + height, style);
    const { lamp, base, stem, stemY, shade, shadeY } = F.console, top = spot.floor + height;
    put('round', width * lamp, top + base[1] / 2, 0, base[0], base[1], base[0], PIECE.brass);
    put('round', width * lamp, top + stemY, 0, stem[0], stem[1], stem[0], PIECE.brass);
    roundShade(put, width * lamp, top + shadeY, 0, shade[0], shade[1]);
  },
  closet: (put, spot, { width, depth, height }, { cabinet: paint }) => cabinet(put, spot, width, depth, height, paint),
  bench(put, spot, { width, depth, room }, style) {
    bench(put, spot, width, style.textile);
    if (room === 'foyer') layParts(turned(put, 0, -depth / 2), HOME_PARTS.coats, spot.floor, style);
  },
  desk: (put, spot, { width }, { wood, accent }) => desk(withRoundShades(put), spot, width, wood, accent),
  kitchen(put, spot, { width, depth }, style) {
    const { y, height, thick, over, tint: tile } = F.splash, { y: counter, pot, potTurn } = F.counter;
    kitchen(put, spot, width, style.cabinet, true);
    put('tile', 0, spot.floor + y, -depth / 2 + thick / 2, width + over, height, thick, tile);
    layParts(put, HOME_PARTS.worktop, spot.floor + counter, style);
    layParts(turned(put, width / 2 - pot, potTurn), HOME_PARTS.pot, spot.floor + counter, style);
  },
  fridge: (put, spot, { width, depth, height }) => fridge(put, spot, width, depth, height),
  island(put, spot, { width, depth, height }, style) {
    const { overhang, knees, bowl, top, seat, stools, pendants } = F.island;
    cabinet(put, { ...spot, facing: -1 }, width - overhang, depth - knees, height - top, style.cabinet);
    put('joinery', 0, spot.floor + height - top / 2, 0, width, top, depth, PIECE.marble);
    for (const u of stools) layParts(turned(put, u, depth / 2 + seat), HOME_PARTS.stool, spot.floor, style);
    for (const u of pendants) pendant(put, u, 0, spot.floor, style.accent);
    layParts(turned(put, bowl, 0), HOME_PARTS.bowl, spot.floor + height, style);
  },
  breakfast(put, spot, { width, height }, style) {
    layParts(put, HOME_PARTS.roundTable, spot.floor, style);
    for (let i = 0; i < F.breakfast.chairs; i++) {
      const seat = turned(put, 0, 0, i * QUARTER + QUARTER / 2);
      chair(seat, { u: 0, w: width / 2 + F.breakfast.tuck, floor: spot.floor, facing: -1 }, style.wood, style.accent);
    }
    layParts(put, HOME_PARTS.vase, spot.floor + height, style);
    pendant(put, 0, 0, spot.floor, style.cabinet);
  },
  dining(put, spot, { width, depth, height }, style) {
    const { seats, tuck, heads, setting } = F.dining;
    table(put, spot, width, depth, height, style.wood);
    for (const facing of [-1, 1] as const) for (const u of seats) {
      chair(put, { u, w: -facing * (depth / 2 + tuck), floor: spot.floor, facing }, style.wood, style.accent);
      layParts(turned(put, u, -facing * (depth / 2 - setting), facing > 0 ? 0 : Math.PI), HOME_PARTS.setting, spot.floor + height, style);
    }
    for (const side of [-1, 1]) chair(turned(put, side * (width / 2 + heads), 0, -side * QUARTER), { u: 0, w: 0, floor: spot.floor, facing: 1 }, style.wood, style.accent);
    layParts(put, HOME_PARTS.vase, spot.floor + height, style);
    for (const u of F.island.pendants) pendant(put, u, 0, spot.floor, style.cabinet);
  },
  bed: (put, spot, { width, depth }, { bedding, accent }) => bed(put, { ...spot, w: F.bed.w }, width - F.bed.side, depth - F.bed.end, bedding, accent),
  single: (put, spot, { width, depth, x }, { textile, accent, bedding }) => bed(put, { ...spot, w: F.bed.w }, width - F.bed.side, depth - F.bed.end, x > 0 ? textile : bedding, accent),
  bedside: (put, spot, _, { wood }) => bedside(withRoundShades(put), spot, wood),
  dresser(put, spot, { width, depth, height }, style) {
    drawers(put, spot, width, depth, height, F.dresser.drawers, style.wood);
    layParts(turned(put, 0, -depth / 2), HOME_PARTS.mirror, spot.floor + F.dresser.mirror, style);
    layParts(turned(put, width * F.dresser.vase, 0), HOME_PARTS.vase, spot.floor + height, style);
  },
  toybox(put, spot, { width, depth, height }, style) {
    put('joinery', 0, spot.floor + height / 2, 0, width, height, depth, style.cabinet);
    layParts(put, HOME_PARTS.toys, spot.floor, style);
  },
  tub: (put, spot, _, style) => layParts(put, HOME_PARTS.tub, spot.floor, style),
  vanity(put, spot, { width, depth, height }, style) {
    const { drop, top, topY, over, mirror, light } = F.vanity;
    cabinet(put, spot, width, depth, height - drop, style.wood);
    put('joinery', 0, spot.floor + height - topY, 0, width + over, top, depth + over, PIECE.marble);
    layParts(put, HOME_PARTS.basin, spot.floor, style);
    layParts(turned(put, 0, -depth / 2), HOME_PARTS.mirror, spot.floor + mirror, style);
    for (const side of [-1, 1]) roundShade(put, side * light.u, spot.floor + light.y, -depth / 2 + light.out, light.size, light.height);
  },
  toilet(put, spot, _, style) {
    layParts(put, HOME_PARTS.toilet, spot.floor, style);
    layParts(put, HOME_PARTS.roll, spot.floor, style);
  },
  washer(put, spot, _, style) {
    washer(put, spot.floor, PIECE.lampWarm);
    layParts(put, HOME_PARTS.basket, spot.floor + F.basket, style);
  },
  plant: (put, spot) => plant(put, spot),
  lamp: (put, spot) => floorLamp(withRoundShades(put), spot),
};

export function drawPiece(put: FittingPut, piece: HomePiece, floor: number, style: HomeStyle): void {
  DRAW[piece.kind](turned(put, piece.x, piece.z, piece.facing * QUARTER), { u: 0, w: 0, floor, facing: 1 }, piece, style);
}
