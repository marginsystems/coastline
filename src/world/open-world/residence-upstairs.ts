import type { HouseStyle } from '../../../sim/world/neighborhoods.ts';
import { armchair, bed, bedside, bench, bookcase, cabinet, desk, drawers, floorLamp, PIECE, plant, sofa, table, television } from './furniture-pieces.ts';
import { turned } from './interior-put.ts';
import type { ResPut } from './residence-interior-kits.ts';

export const UPSTAIRS = {
  floorTop: 0.05,
  timber: [0x7d593d, 0x4b3526, 0xba956b],
  wardrobes: [0xe6dfd1, 0x7d593d, 0x5f7268, 0xba956b],
  art: [0xc95a42, 0x2e6d88, 0xdba948, 0x4c735a, 0x8a5b72],
  frame: 0x4b3526,
  rug: { lift: 0.012, thick: 0.026 },
  rail: { height: 0.96, foot: 0.09, spacing: 0.15, bar: 0.022, cap: 0.055, post: 0.085, tint: 0x7d593d, metal: 0x33383d },
} as const;

export type UpstairsStyle = 'stucco' | 'modern' | 'duplex' | 'colonial';
export type UpstairsPiece = 'bed' | 'bedside' | 'bench' | 'wardrobe' | 'drawers' | 'desk' | 'bookcase' | 'sofa' | 'armchair' | 'table' | 'television' | 'lamp' | 'plant' | 'rug' | 'art';

export interface UpstairsPlace {
  readonly piece: UpstairsPiece;
  readonly u: number;
  readonly w: number;
  readonly quarters: 0 | 1 | 2 | 3;
  readonly width: number;
  readonly height: number;
}

export interface UpstairsTints {
  readonly bed: number;
  readonly rug: number;
  readonly sofa: number;
}

const at = (piece: UpstairsPiece, u: number, w: number, quarters: UpstairsPlace['quarters'] = 0, width = 1, height = 1): UpstairsPlace => ({ piece, u, w, quarters, width, height });

export const UPSTAIRS_ROOMS: Readonly<Record<UpstairsStyle, readonly UpstairsPlace[]>> = {
  stucco: [
    at('rug', -1, -7.75, 0, 3.4, 2.4), at('bed', -1, -8.3), at('bedside', -2.32, -9.24), at('bedside', 0.32, -9.24), at('bench', -1, -6.9, 0, 1.4),
    at('wardrobe', -1, -5.35, 2, 2.4, 2.1), at('television', -1, -4.75, 0, 1.4),
    at('rug', -1, -2.9, 0, 3.2, 2.4), at('sofa', -1, -1.55, 2, 2.2), at('table', -1, -2.75, 0, 1.1), at('armchair', 1.2, -3.3, 3), at('lamp', 0.55, -1.3), at('plant', 1.62, -0.78),
    at('desk', -5.3, -0.82, 2, 1.4), at('bookcase', -7.49, -3.95, 1, 1.2, 2), at('bookcase', -5.46, -6.7, 1, 2, 1.1),
    at('drawers', 1.78, -6.5, 3, 0.84, 0.8), at('art', 2.1, -6.5, 3, 0.6, 0.8),
  ],
  modern: [
    at('rug', -3.3, -7.3, 3, 3.2, 2.4), at('bed', -2.74, -7.3, 3), at('bedside', -1.8, -8.62, 3), at('bedside', -1.8, -5.98, 3), at('bench', -4.15, -7.3, 3, 1.4), at('art', -1.5, -7.3, 3, 1.1, 0.7),
    at('wardrobe', -1.85, -4.55, 3, 1.8, 1.75), at('desk', -1.93, -2.4, 3, 1.5), at('bookcase', -5.56, -6.5, 1, 2, 1.1),
    at('rug', -5.5, -2.6, 0, 2.8, 2.4), at('sofa', -5.6, -4.2, 0, 2), at('table', -5.6, -2.85, 0, 1.1), at('armchair', -7.05, -2.5, 1), at('lamp', -7.2, -3.6), at('plant', -7.15, -0.85), at('plant', -2, -0.8),
  ],
  duplex: [
    at('rug', -2.5, -8.2, 3, 3.2, 2.4), at('bed', -1.94, -8.2, 3), at('bedside', -1, -9.52, 3), at('bedside', -1, -6.88, 3), at('bench', -3.35, -8.2, 3, 1.4),
    at('wardrobe', -1.05, -5.4, 3, 1.8, 2.1), at('desk', -1.13, -2.6, 3, 1.4), at('bookcase', -5.06, -7.3, 1, 2, 1.1),
    at('rug', -4.9, -2.9, 0, 2.8, 2.4), at('sofa', -4.9, -4.55, 0, 2), at('table', -4.9, -3.2, 0, 1.1), at('armchair', -6.6, -2.7, 1), at('lamp', -6.75, -3.8), at('art', -7.3, -3.62, 1, 0.9, 0.7), at('plant', -6.75, -0.85),
  ],
  colonial: [
    at('rug', 0.07, -6.75, 0, 3.4, 2.4), at('bed', 0.07, -7.3), at('bedside', -1.25, -8.24), at('bedside', 1.39, -8.24), at('bench', 0.07, -5.9, 0, 1.4),
    at('wardrobe', 0.07, -4.6, 2, 2.4, 2.1), at('television', 0.07, -4, 0, 1.4),
    at('rug', 0.07, -2.5, 0, 3.2, 2.2), at('sofa', 0.07, -1.35, 2, 2.2), at('table', 0.07, -2.5, 0, 1.1), at('armchair', 2, -2.9, 3), at('lamp', 1.6, -1.25), at('plant', 2.22, -0.8),
    at('desk', -4.8, -0.82, 2, 1.4), at('bookcase', -7.69, -3.56, 1, 0.7, 2), at('bookcase', -5.66, -5.9, 1, 2, 1.1),
    at('drawers', 2.38, -5.8, 3, 0.66, 0.8), at('art', 2.7, -5.8, 3, 0.5, 0.7),
  ],
};

export function upstairsStyle(style: HouseStyle): UpstairsStyle | null {
  return style === 'stucco' || style === 'modern' || style === 'duplex' || style === 'colonial' ? style : null;
}

export function placeUpstairs(put: ResPut, { piece, u, w, quarters, width, height }: UpstairsPlace, storey: number, tints: UpstairsTints, pick: number): void {
  const turnedPut = turned(put, u, w, quarters * Math.PI / 2), cos = Math.cos(quarters * Math.PI / 2), sin = Math.sin(quarters * Math.PI / 2);
  const local: ResPut = (bucket, x, y, z, sx, sy, sz, color, extra) => {
    if (bucket === 'lamps') put(bucket, u + x * cos + z * sin, y, w - x * sin + z * cos, sx, sy, sz, color, storey);
    else turnedPut(bucket, x, y, z, sx, sy, sz, color, extra);
  };
  const spot = { u: 0, w: 0, floor: storey + UPSTAIRS.floorTop, facing: 1 } as const, { floor } = spot;
  const timber = UPSTAIRS.timber[pick % UPSTAIRS.timber.length] ?? UPSTAIRS.timber[0];
  if (piece === 'bed') bed(local, spot, 2, 2.2, tints.bed, tints.rug);
  else if (piece === 'bedside') bedside(local, spot, timber);
  else if (piece === 'bench') bench(local, spot, width, tints.sofa);
  else if (piece === 'wardrobe') cabinet(local, spot, width, 0.6, height, UPSTAIRS.wardrobes[pick % UPSTAIRS.wardrobes.length] ?? UPSTAIRS.wardrobes[0]);
  else if (piece === 'drawers') drawers(local, spot, width, 0.48, height, 3, timber);
  else if (piece === 'desk') desk(local, spot, width, timber, tints.rug);
  else if (piece === 'bookcase') bookcase(local, spot, width, height, timber, pick);
  else if (piece === 'sofa') sofa(local, spot, width, 0.84, tints.sofa, tints.rug);
  else if (piece === 'armchair') armchair(local, spot, tints.rug, PIECE.linen);
  else if (piece === 'table') table(local, spot, width, 0.6, 0.41, timber);
  else if (piece === 'television') television(local, spot, 1.3, 1.7, timber);
  else if (piece === 'lamp') floorLamp(local, spot);
  else if (piece === 'plant') plant(local, spot);
  else if (piece === 'rug') local('fabric', 0, floor + UPSTAIRS.rug.lift, 0, width, UPSTAIRS.rug.thick, height, tints.rug);
  else {
    local('matte', 0, floor + 1.55, 0.03, width, height, 0.04, UPSTAIRS.frame);
    local('matte', 0, floor + 1.55, 0.055, width - 0.12, height - 0.12, 0.03, UPSTAIRS.art[pick % UPSTAIRS.art.length] ?? UPSTAIRS.art[0]);
  }
}

export function stairBanister(put: ResPut, storey: number, u0: number, u1: number, back: number, front: number): void {
  const { height, foot, spacing, bar, cap, post, tint, metal } = UPSTAIRS.rail, floor = storey + UPSTAIRS.floorTop, side = u1 + 0.04, end = front + 0.04;
  const runs = [{ along: false, plane: side, from: back, to: end }, { along: true, plane: end, from: u0, to: side }] as const;
  for (const { along, plane, from, to } of runs) {
    const span = to - from, bars = Math.max(1, Math.round(span / spacing)), middle = (from + to) / 2;
    const piece = (bucket: 'joinery' | 'metal', at: number, y: number, run: number, tall: number, deep: number, color: number): void => {
      if (along) put(bucket, at, y, plane, run, tall, deep, color);
      else put(bucket, plane, y, at, deep, tall, run, color);
    };
    piece('joinery', middle, floor + height, span, cap, cap, tint);
    piece('joinery', middle, floor + foot, span, cap * 0.7, cap * 0.7, tint);
    for (let i = 1; i < bars; i++) piece('metal', from + span * i / bars, floor + (height + foot) / 2, bar, height - foot, bar, metal);
  }
  for (const [u, w] of [[side, back], [side, end], [u0, end]] as const) put('joinery', u, floor + (height + 0.08) / 2, w, post, height + 0.08, post, tint);
}

export function furnishUpstairs(put: ResPut, style: UpstairsStyle, storey: number, tints: UpstairsTints, pick: number): void {
  for (const place of UPSTAIRS_ROOMS[style]) placeUpstairs(put, place, storey, tints, pick);
}
