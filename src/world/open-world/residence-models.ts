import type * as THREE from 'three';
import { HOUSE_PLANS, type HouseMass, type HouseStyle } from '../../../sim/world/neighborhoods.ts';
import { createDraft, type Draft, type DraftWindow, type Face, type Footprint, type Skin, type WallCutout } from './residence-draft.ts';
import type { ResidencePalette } from './residence-material.ts';

export interface ResidenceLook extends ResidencePalette {
  readonly walls: readonly number[];
}

export const RESIDENCE_LOOKS: Record<HouseStyle, ResidenceLook> = {
  stucco: { walls: [0xe9d9bf, 0xdcc3a1, 0xf0e6d4, 0xd9b795, 0xcfc4ae, 0xe6cbb4], roofs: [0x9a5a41, 0x8a6a55, 0x7c5545, 0xa8694a], accents: [0x4a372b, 0x2f4a4d, 0x5e3a2a, 0x3c4636] },
  craftsman: { walls: [0x7f8f7a, 0x8b7a62, 0x5f6f78, 0xa39472, 0x6d5f55, 0x92a09a], roofs: [0x4b4743, 0x5a4a3f, 0x3f4547, 0x615548], accents: [0x7c3c2a, 0x2f4536, 0x8a5a2c, 0x3a3f52] },
  modern: { walls: [0xeeece6, 0xd9d7d0, 0x565a5d, 0xc9c1b3, 0x3f4346, 0xe5e0d5], roofs: [0x8d8b85, 0x9b978e, 0x77777a, 0xa39d92], accents: [0x8a5d3b, 0x6f4a31, 0xa27347, 0x59402f] },
  cottage: { walls: [0xbfd3d6, 0xf0dfb8, 0xdfb9ae, 0xc8d7b9, 0xe9e4da, 0xa9bfd0], roofs: [0x5c5a57, 0x6b5d52, 0x4f565b, 0x73685f], accents: [0x2f5f73, 0xa2463a, 0x45624a, 0xd0a03c] },
  spanish: { walls: [0xf4ede0, 0xefe2cc, 0xf6f1e8, 0xe8d3b6, 0xf1dcc4, 0xe9e2d2], roofs: [0xb0623f, 0xa4573a, 0xbb724a, 0x964e35], accents: [0x54361f, 0x24525a, 0x6b2f22, 0x3e2c20] },
  ranch: { walls: [0xc9b793, 0xd8d2c3, 0x9aa48f, 0xb98f73, 0xe1d6bf, 0x8e9ba3], roofs: [0x6a5f55, 0x57524d, 0x7a6a58, 0x4d5254], accents: [0xf0ece2, 0x6b3a2b, 0xe9e1d0, 0x41514a] },
  duplex: { walls: [0xdfe5e4, 0x9fb7bd, 0xe9dcc2, 0x6e8a92, 0xcbd2c0, 0xb8a78f], roofs: [0x5d666a, 0x737a7a, 0x4a5357, 0x84827a], accents: [0x9b6a42, 0x84583a, 0xb07f52, 0x6d4c36] },
  colonial: { walls: [0xf2efe7, 0xe7e2d3, 0xb9c5cc, 0xe9dcae, 0xcdd2c4, 0x8d3f35], roofs: [0x45484b, 0x555049, 0x3b4146, 0x605a52], accents: [0x24303d, 0x2c4433, 0x1f1f21, 0x6a2a26] },
  apartments: { walls: [0xe8d5b5, 0xd9b48f, 0xcfd6cf, 0xe6c3ae, 0xf0e7d6, 0xb9c8cc], roofs: [0x8f8a80, 0x9c9488, 0x7f7d78, 0xa69d8d], accents: [0x2c5e66, 0x9c4b33, 0x41553f, 0x6d4a63] },
};

const PAINT = { white: 0xf1ede2, cream: 0xe6dcc7, dark: 0x35332f, iron: 0x2a2927, bronze: 0x3b322a, timber: 0x6a4a31, stone: 0xa89c8a, brick: 0x9c5a44, deck: 0x9a9388, concrete: 0xb9b3a7 } as const;

export const SERVICE = {
  pipe: { width: 0.09, depth: 0.08, foot: 0.12, corner: 0.2 },
  meter: { from: 0.95, to: 0.6, bottom: 1.1, top: 1.65, depth: 0.14, conduit: 0.045, tint: 0x9a9d9a },
  vent: { width: 0.6, height: 0.36, depth: 0.05 },
  windowInset: 1.95,
} as const;

interface GarageGlass {
  readonly count: number;
  readonly y: number;
  readonly size: readonly [width: number, height: number];
  readonly rear: number;
  readonly grid: readonly [number, number];
}

const GARAGE_GLASS: Record<Exclude<HouseStyle, 'apartments'>, GarageGlass> = {
  stucco: { count: 2, y: 1.7, size: [1.1, 1], rear: 1.6, grid: [2, 2] },
  craftsman: { count: 2, y: 1.7, size: [0.85, 1.05], rear: 1.4, grid: [1, 2] },
  modern: { count: 2, y: 2.1, size: [1.5, 0.6], rear: 3.2, grid: [2, 1] },
  cottage: { count: 2, y: 1.65, size: [0.9, 1.05], rear: 1.3, grid: [2, 3] },
  spanish: { count: 2, y: 1.65, size: [0.9, 1.2], rear: 1.5, grid: [2, 3] },
  ranch: { count: 3, y: 1.7, size: [1.1, 0.95], rear: 2.2, grid: [2, 1] },
  duplex: { count: 2, y: 1.75, size: [1.4, 0.8], rear: 1.9, grid: [2, 1] },
  colonial: { count: 2, y: 1.6, size: [0.9, 1.25], rear: 1.4, grid: [3, 4] },
};

const wall = (skin: Skin['skin']): Skin => ({ skin, coat: 'wall' });
const roof = (skin: Skin['skin']): Skin => ({ skin, coat: 'roof' });
const accent = (skin: Skin['skin'] = 'plain'): Skin => ({ skin, coat: 'accent' });
const paint = (tint: number, skin: Skin['skin'] = 'plain'): Skin => ({ skin, tint });

type Part = (name: HouseMass['part']) => HouseMass;
const at = (on: Footprint, u: number): number => u - (on.u0 + on.u1) / 2;

function rows(draft: Draft, on: Footprint, face: Face, count: number, y: number, width: number, height: number, trim: Skin, grid: readonly [number, number], shutters: Skin | null = null, inset = 1.6): void {
  const span = (face === 'front' || face === 'back' ? on.u1 - on.u0 : on.front - on.back) - inset * 2;
  for (let i = 0; i < count; i++) draft.pane(on, face, count === 1 ? 0 : span * (i / (count - 1) - 0.5), y, width, height, trim, grid, shutters);
}

function vent(draft: Draft, on: Footprint, face: Face, y: number, trim: Skin): void {
  const { width, height, depth } = SERVICE.vent;
  draft.plate(on, face, -width / 2, width / 2, y - height / 2, y + height / 2, 0, depth, { ...trim, skin: 'lap' });
}

function downpipe(draft: Draft, on: Footprint, face: Face, h: number, top: number, trim: Skin): void {
  const { width, depth, foot } = SERVICE.pipe;
  draft.plate(on, face, h - width / 2, h + width / 2, foot, top, 0, depth, trim);
}

function garageSides(draft: Draft, garage: HouseMass, trim: Skin, { count, y, size: [width, height], rear, grid }: GarageGlass): void {
  const half = (garage.front - garage.back) / 2, { from, to, bottom, top, depth, conduit, tint } = SERVICE.meter;
  rows(draft, garage, 'right', count, y, width, height, trim, grid, null, SERVICE.windowInset);
  draft.pane(garage, 'back', 0, y, rear, height, trim, grid);
  downpipe(draft, garage, 'right', SERVICE.pipe.corner - half, garage.height, trim);
  draft.plate(garage, 'right', half - from, half - to, bottom, top, 0, depth, paint(tint));
  draft.plate(garage, 'right', half - (from + to) / 2 - conduit / 2, half - (from + to) / 2 + conduit / 2, top, garage.height, 0, conduit, paint(tint));
}

function chimney(draft: Draft, u: number, w: number, top: number, style: Skin): void {
  draft.post(u, w, 0, top, 1, style);
  draft.post(u, w, top, top + 0.16, 1.22, paint(PAINT.concrete, 'gravel'));
  draft.post(u, w, top + 0.16, top + 0.5, 0.42, paint(PAINT.dark));
}

const doorCut = (on: Footprint, u: number, step = 0.16): WallCutout => {
  const h = at(on, u);
  return { face: 'front', h0: h - 0.52, h1: h + 0.52, y0: step, y1: step + 2.12 };
};
const garageCut = (width = 4.4, height = 2.25): WallCutout => ({ face: 'front', h0: -width / 2, h1: width / 2, y0: 0, y1: height });

function stucco(draft: Draft, part: Part, door: number): void {
  const main = part('main'), garage = part('garage'), skin = wall('stucco'), trim = paint(PAINT.cream), tile = roof('barrel');
  draft.walls(main, main.height, skin, [doorCut(main, door)]);
  draft.walls(garage, garage.height, skin, [garageCut()]);
  draft.hip(main, main.height, 1.75, 0.62, tile, trim);
  draft.hip({ ...garage, u0: garage.u0 + 0.45 }, garage.height, 1.05, 0.45, tile, trim);
  draft.plate(main, 'front', -5.2, 5.2, 2.96, 3.1, 0, 0.07, trim);
  draft.door(main, 'front', at(main, door), trim, accent('panel'));
  draft.pane(main, 'front', at(main, -5.3), 1.5, 2.5, 1.5, trim, [3, 2]);
  draft.pane(main, 'front', at(main, -5.3), 4.5, 1.7, 1.35, trim, [2, 2], accent('batten'));
  draft.pane(main, 'front', at(main, -1.4), 4.55, 1.15, 1.35, trim, [2, 2]);
  draft.pane(main, 'front', at(main, 1.1), 4.5, 1.3, 1.35, trim, [2, 2], accent('batten'));
  const porch = { u0: door - 1.7, u1: door + 1.7, back: 0, front: 1.7 };
  draft.post(porch.u0 + 0.25, 1.42, 0, 2.6, 0.42, skin);
  draft.post(porch.u1 - 0.25, 1.42, 0, 2.6, 0.42, skin);
  draft.box(porch, 2.55, 2.9, skin);
  draft.hip(porch, 2.9, 0.55, 0.2, tile, trim);
  draft.garageDoor(garage, trim, accent('panel'));
  rows(draft, main, 'back', 3, 4.5, 1.5, 1.35, trim, [2, 2]);
  rows(draft, main, 'back', 3, 1.4, 2, 2, trim, [2, 1]);
  rows(draft, main, 'left', 2, 4.5, 1.2, 1.3, trim, [2, 2], null, 2.2);
  draft.pane(main, 'left', 0, 1.6, 1.2, 1.2, trim, [2, 2]);
  rows(draft, main, 'right', 3, 4.6, 1.2, 1.2, trim, [2, 2], null, 2);
  garageSides(draft, garage, trim, GARAGE_GLASS.stucco);
}

function craftsman(draft: Draft, part: Part, door: number): void {
  const main = part('main'), garage = part('garage'), skin = wall('lap'), trim = paint(PAINT.cream), tile = roof('shingle');
  draft.walls(main, main.height, skin, [doorCut(main, door, 0.34)]);
  draft.walls(garage, garage.height, skin, [garageCut(3.5, 2.15)]);
  draft.gable(main, main.height, 2.9, 'deep', 0.75, accent('shingle'), tile, trim);
  draft.gable(garage, garage.height, 1.25, 'deep', 0.4, skin, tile, trim);
  const porch = { u0: main.u0 + 0.5, u1: main.u1 - 0.5, back: 0, front: 2.3 };
  draft.box({ ...porch }, -0.4, 0.34, paint(PAINT.stone, 'brick'), paint(PAINT.timber, 'plank'));
  draft.slab([porch.u0 - 0.3, 2.7, 2.75], [porch.u1 + 0.3, 2.7, 2.75], [porch.u1 + 0.3, 3.5, -0.1], [porch.u0 - 0.3, 3.5, -0.1], tile, trim);
  for (const u of [porch.u0 + 0.45, door - 1.3, door + 1.5, porch.u1 - 0.45]) {
    draft.post(u, 2, 0.3, 1.2, 0.66, paint(PAINT.stone, 'brick'));
    draft.post(u, 2, 1.2, 2.72, 0.32, trim);
  }
  draft.plate({ ...porch, front: 2 }, 'front', -4.4, door + 2.7 - 1.3, 1.02, 1.12, -0.05, 0.05, trim);
  draft.plate({ ...porch, front: 2 }, 'front', door + 2.7 + 1.5, 4.4, 1.02, 1.12, -0.05, 0.05, trim);
  draft.door(main, 'front', at(main, door), trim, accent('panel'), 0.34, false);
  draft.pane(main, 'front', at(main, -5.6), 1.75, 2.1, 1.4, trim, [3, 1]);
  draft.pane(main, 'front', at(main, 0.8), 1.75, 1.8, 1.4, trim, [2, 1]);
  rows(draft, { ...main, u0: -4.6, u1: -0.8 }, 'front', 3, 4.7, 0.75, 1.05, trim, [1, 2], null, 0.9);
  for (const u of [main.u0 + 0.2, -2.7, main.u1 - 0.2]) draft.box({ u0: u - 0.09, u1: u + 0.09, back: 0, front: 0.66 }, u === -2.7 ? 5.9 : 3.1, u === -2.7 ? 6.1 : 3.3, accent());
  draft.garageDoor(garage, trim, accent('panel'), 3.5, 2.15);
  chimney(draft, main.u0 - 0.35, -5, 6.3, paint(PAINT.brick, 'brick'));
  rows(draft, main, 'left', 3, 1.8, 1, 1.35, trim, [1, 2], null, 2.1);
  rows(draft, main, 'right', 3, 1.8, 1, 1.35, trim, [1, 2], null, 2.1);
  rows(draft, main, 'back', 3, 1.65, 1.6, 1.7, trim, [2, 2]);
  rows(draft, main, 'back', 2, 4.6, 0.75, 1.05, trim, [1, 2], null, 4.6);
  vent(draft, garage, 'front', 3.12, trim);
  draft.pane(garage, 'left', 0, 1.7, 0.85, 1.05, trim, [1, 2]);
  garageSides(draft, garage, trim, GARAGE_GLASS.craftsman);
}

function modern(draft: Draft, part: Part, door: number, afar: boolean): void {
  const main = part('main'), upper = part('upper'), garage = part('garage'), skin = wall('stucco'), trim = paint(PAINT.iron), wood = accent('plank');
  draft.walls(main, main.height, skin, [doorCut(main, door)]);
  draft.walls(garage, garage.height, wood, [garageCut(4.7, 2.3)]);
  draft.box(upper, 3.1, upper.height, skin);
  draft.post(upper.u0 + 0.2, upper.front - 0.2, 0, 3.1, 0.2, trim);
  draft.flat(main, main.height, 0.34, skin, roof('gravel'), upper.u1);
  draft.flat(garage, garage.height, 0.3, trim, roof('gravel'));
  draft.flat(upper, upper.height, 0.36, skin, roof('gravel'));
  draft.plate(upper, 'front', -3.1, 3.1, 3.5, 5.95, 0, 0.1, trim);
  draft.pane({ ...upper, front: upper.front + 0.1 }, 'front', 0, 4.75, 5.7, 2, trim, [4, 1]);
  draft.pane({ ...upper, front: upper.front - 1.4 }, 'front', -0.4, 1.45, 5, 2.3, trim, [4, 1]);
  const dh = at(main, door);
  if (afar) {
    draft.plate(main, 'front', at(main, -1), at(main, 1.9), 0, 3, 0, 0.06, wood);
  } else {
    draft.plate(main, 'front', at(main, -1), dh - 0.52, 0, 3, 0, 0.06, wood);
    draft.plate(main, 'front', dh + 0.52, at(main, 1.9), 0, 3, 0, 0.06, wood);
    draft.plate(main, 'front', dh - 0.52, dh + 0.52, 2.28, 3, 0, 0.06, wood);
    draft.plate(main, 'front', dh - 0.52, dh + 0.52, 0, 0.16, 0, 0.06, wood);
  }
  draft.door({ ...main, front: main.front + 0.06 }, 'front', at(main, door), trim, paint(PAINT.dark, 'batten'));
  draft.box({ u0: -1.2, u1: 2, back: -1.4, front: 0.5 }, 2.72, 2.9, trim);
  draft.garageDoor(garage, trim, paint(0xb8bdbd, 'seam'), 4.7, 2.3);
  rows(draft, main, 'back', 2, 1.4, 3.6, 2.4, trim, [3, 1], null, 2.6);
  draft.pane(upper, 'back', 0, 4.7, 4.4, 1.9, trim, [3, 1]);
  rows(draft, upper, 'left', 3, 4.8, 0.7, 2, trim, [1, 1], null, 2);
  draft.pane(upper, 'right', -1, 5.3, 4, 0.7, trim, [3, 1]);
  draft.pane(main, 'right', 3.3, 1.5, 1.2, 1.9, trim, [1, 1]);
  garageSides(draft, garage, trim, GARAGE_GLASS.modern);
}

function cottage(draft: Draft, part: Part, door: number): void {
  const main = part('main'), wing = part('wing'), garage = part('garage'), skin = wall('lap'), trim = paint(PAINT.white), tile = roof('shingle');
  draft.walls(main, main.height, skin, [
    { face: 'front', h0: at(main, wing.u0 + 0.24), h1: at(main, wing.u1 - 0.24), y0: 0, y1: 2.6 },
    doorCut(main, door),
  ]);
  draft.walls(wing, wing.height, skin, [], ['back']);
  draft.walls(garage, garage.height, skin, [garageCut(3.1, 2.1)]);
  draft.gable(main, main.height, 3.4, 'across', 0.4, skin, tile, trim);
  draft.gable({ ...wing, back: main.front + 0.2 }, wing.height, 2.7, 'deep', 0.35, wall('shingle'), tile, trim);
  draft.gable({ ...wing, back: -5.8, front: main.front - 0.5 }, wing.height, 2.7, 'deep', 0.35, wall('shingle'), tile, trim, 0);
  draft.gable(garage, garage.height, 1.7, 'deep', 0.3, wall('shingle'), tile, trim);
  draft.pane(wing, 'front', 0, 1.6, 2.1, 1.5, trim, [4, 3], accent('batten'));
  draft.pane(wing, 'front', 0, 4.1, 0.7, 0.8, trim, [2, 2]);
  draft.door(main, 'front', at(main, door), trim, accent('panel'));
  draft.box({ u0: door - 1.3, u1: door + 1.3, back: -1.6, front: -0.2 }, 2.5, 2.62, trim);
  draft.gable({ u0: door - 1.3, u1: door + 1.3, back: -1.6, front: -0.2 }, 2.6, 0.9, 'deep', 0.15, trim, tile, trim);
  for (const side of [-1.1, 1.1]) draft.post(door + side, -0.35, 0, 2.5, 0.14, trim);
  draft.garageDoor(garage, trim, accent('panel'), 3.1, 2.1);
  chimney(draft, main.u1 - 1.2, -6.6, 7, paint(PAINT.brick, 'brick'));
  rows(draft, main, 'back', 3, 1.6, 1.5, 1.4, trim, [3, 2]);
  rows(draft, main, 'left', 2, 1.6, 1.1, 1.4, trim, [2, 3], accent('batten'), 2.2);
  draft.pane(main, 'left', 0, 4.4, 1, 1.1, trim, [2, 2]);
  for (const h of [-0.8, 0.8]) draft.pane(main, 'right', h, 4.3, 0.9, 1.1, trim, [2, 2]);
  draft.pane(main, 'front', at(main, -1.65), 1.65, 0.8, 1.2, trim, [2, 3]);
  vent(draft, garage, 'front', 3.15, trim);
  garageSides(draft, garage, trim, GARAGE_GLASS.cottage);
  const opening = doorCut(main, door);
  const jamb = 0.13;
  draft.plate(main, 'front', at(main, -2), opening.h0 - jamb, 0.55, 0.8, 0, 0.1, trim);
  draft.plate(main, 'front', opening.h1 + jamb, at(main, 1.9), 0.55, 0.8, 0, 0.1, trim);
}

function spanish(draft: Draft, part: Part, door: number): void {
  const main = part('main'), wing = part('wing'), tower = part('upper'), garage = part('garage'), skin = wall('stucco'), trim = accent('plank'), tile = roof('barrel');
  draft.walls(main, main.height, skin, [
    { face: 'front', h0: at(main, wing.u0 + 0.24), h1: at(main, wing.u1 - 0.24), y0: 0, y1: 2.6 },
    { face: 'front', h0: at(main, tower.u0 + 0.24), h1: at(main, tower.u1 - 0.24), y0: 0, y1: 2.5 },
  ]);
  draft.walls(wing, wing.height, skin, [], ['back']);
  draft.walls(garage, garage.height, skin, [garageCut(4.5, 2.25)]);
  draft.walls(tower, tower.height, skin, [doorCut(tower, door)], ['back']);
  draft.gable(main, main.height, 1.75, 'across', 0.5, skin, tile, trim);
  draft.gable({ ...wing, back: -6.9 }, wing.height, 1.2, 'deep', 0.4, skin, tile, trim);
  draft.hip(tower, tower.height, 0.95, 0.32, tile, trim);
  draft.hip({ ...garage, u0: garage.u0 + 0.4 }, garage.height, 1.1, 0.4, tile, trim);
  draft.door(tower, 'front', at(tower, door), skin, accent('plank'));
  draft.plate(tower, 'front', -0.3, 0.3, 3.25, 4.05, 0, 0.05, paint(PAINT.iron));
  draft.pane(wing, 'front', 0, 1.55, 2, 1.7, trim, [3, 3]);
  draft.plate(wing, 'front', -1.3, 1.3, 2.62, 2.78, 0, 0.45, tile);
  for (let i = 0; i < 5; i++) draft.box({ u0: -8.5 + i * 0.95, u1: -8.35 + i * 0.95, back: 0, front: 0.36 }, 2.98, 3.14, trim);
  draft.pane(main, 'front', at(main, 1.1), 1.6, 1.6, 1.6, trim, [2, 3]);
  draft.box({ u0: -4.2, u1: 2.95, back: -3.5, front: -0.55 }, -0.4, 0.09, paint(0xb6694a, 'brick'));
  draft.box({ u0: -0.5, u1: 3, back: -0.8, front: -0.5 }, -0.4, 0.9, skin, tile);
  draft.garageDoor(garage, skin, accent('plank'), 4.5, 2.25);
  chimney(draft, 1.5, -8.2, 6, skin);
  rows(draft, main, 'back', 3, 1.45, 2, 2.1, trim, [2, 3], null, 2.2);
  rows(draft, main, 'left', 2, 1.6, 1.1, 1.5, trim, [2, 3], null, 2);
  for (const side of ['left', 'right'] as const) draft.pane(wing, side, 0, 1.6, 1.1, 1.4, trim, [2, 3]);
  garageSides(draft, garage, trim, GARAGE_GLASS.spanish);
}

function ranch(draft: Draft, part: Part, door: number): void {
  const main = part('main'), garage = part('garage'), skin = wall('batten'), trim = paint(PAINT.white), tile = roof('shingle'), base = paint(PAINT.brick, 'brick');
  draft.walls(main, main.height, skin, [doorCut(main, door)]);
  draft.walls(garage, garage.height, skin, [garageCut(4.9, 2.2)]);
  draft.gable(main, main.height, 1.5, 'across', 0.85, skin, tile, trim);
  draft.gable(garage, garage.height, 1.6, 'deep', 0.5, skin, tile, trim);
  draft.plate(main, 'front', -7.7, at(main, door) - 1.2, 0, 0.85, 0, 0.14, base);
  draft.plate(main, 'front', at(main, door) + 1.2, 7.7, 0, 0.85, 0, 0.14, base);
  draft.door(main, 'front', at(main, door), trim, accent('panel'));
  draft.pane(main, 'front', at(main, -4.6), 1.65, 3.4, 1.3, trim, [4, 1]);
  draft.pane(main, 'front', at(main, -8.8), 1.75, 1.6, 1.05, trim, [2, 2], accent('batten'));
  draft.pane(main, 'front', at(main, 2.4), 1.75, 1.9, 1.05, trim, [2, 2], accent('batten'));
  draft.slab([-6.6, 2.42, 1.9], [1.2, 2.42, 1.9], [1.2, 2.86, 0.2], [-6.6, 2.86, 0.2], tile, trim);
  for (const u of [-6.2, -3.6, 0.8]) draft.post(u, 1.7, 0, 2.34, 0.15, trim);
  draft.box({ u0: -6.6, u1: 1.2, back: 0, front: 1.9 }, -0.4, 0.12, paint(PAINT.concrete, 'gravel'));
  draft.garageDoor(garage, trim, accent('panel'), 4.9, 2.2);
  chimney(draft, -7.4, -4.5, 5, base);
  rows(draft, main, 'back', 4, 1.55, 1.9, 1.5, trim, [2, 1], null, 2);
  rows(draft, main, 'left', 2, 1.7, 1.2, 1.1, trim, [2, 1], null, 2);
  vent(draft, main, 'left', 3.3, trim);
  vent(draft, garage, 'front', 3.3, trim);
  garageSides(draft, garage, trim, GARAGE_GLASS.ranch);
}

function duplex(draft: Draft, part: Part, door: number): void {
  const main = part('main'), wing = part('wing'), garage = part('garage'), skin = wall('batten'), wood = accent('plank'), trim = paint(PAINT.bronze), tile = roof('seam');
  const mMidW = (main.back + main.front) / 2;
  draft.walls(main, main.height, skin, [{ face: 'right', h0: mMidW - (wing.front - 0.24), h1: mMidW - (wing.back + 0.24), y0: 0, y1: 2.6 }]);
  draft.walls(wing, wing.height, wood, [doorCut(wing, door)], ['left']);
  draft.walls(garage, garage.height, skin, [garageCut(3.9, 2.2)]);
  draft.shed(main, main.height, 1.5, 'left', 0.55, skin, tile, trim);
  draft.shed(wing, wing.height, 0.75, 'right', 0.3, wood, tile, trim);
  draft.flat(garage, garage.height, 0.95, skin, paint(PAINT.deck, 'plank'));
  draft.pane(main, 'front', 0, 1.5, 3.8, 1.8, trim, [3, 1]);
  draft.pane(main, 'front', -1.2, 4.75, 2.8, 2.2, trim, [2, 1]);
  draft.pane(main, 'front', 2.2, 4.75, 1.1, 2.2, trim, [1, 1]);
  draft.box({ u0: -6.7, u1: -2.1, back: 0, front: 1.35 }, 3.1, 3.28, wood);
  draft.plate({ u0: -6.7, u1: -2.1, back: 0, front: 1.3 }, 'front', -2.3, 2.3, 4.16, 4.24, -0.04, 0.04, trim);
  for (let i = 0; i <= 9; i++) draft.post(-6.65 + i * 0.5, 1.3, 3.28, 4.18, 0.035, trim);
  draft.door(wing, 'front', at(wing, door), trim, accent('batten'));
  draft.pane(wing, 'front', 0, 3.35, 1.6, 0.8, trim, [2, 1]);
  draft.garageDoor(garage, trim, accent('plank'), 3.9, 2.2);
  rows(draft, main, 'back', 2, 1.5, 2.4, 2.2, trim, [2, 1], null, 2);
  rows(draft, main, 'back', 2, 4.6, 1.8, 1.5, trim, [2, 1], null, 2);
  rows(draft, main, 'left', 3, 4.7, 0.9, 1.7, trim, [1, 1], null, 2);
  draft.pane(main, 'left', 1, 1.6, 2, 1.1, trim, [2, 1]);
  rows(draft, main, 'right', 2, 5.2, 1.4, 0.8, trim, [2, 1], null, 2.6);
  rows(draft, wing, 'right', 3, 4.35, 1.2, 0.5, trim, [2, 1], null, 1.8);
  draft.pane(wing, 'back', 0, 1.5, 1.5, 1.4, trim, [2, 1]);
  draft.pane(wing, 'back', 0, 3.35, 1.5, 0.7, trim, [2, 1]);
  garageSides(draft, garage, trim, GARAGE_GLASS.duplex);
}

function colonial(draft: Draft, part: Part, door: number): void {
  const main = part('main'), garage = part('garage'), skin = wall('lap'), trim = paint(PAINT.white), tile = roof('shingle'), leaf = accent('batten');
  draft.walls(main, main.height, skin, [doorCut(main, door, 0.3)]);
  draft.walls(garage, garage.height, skin, [garageCut(4.2, 2.2)]);
  draft.gable(main, main.height, 2.5, 'across', 0.35, skin, tile, trim);
  draft.gable(garage, garage.height, 1.5, 'deep', 0.3, skin, tile, trim);
  for (const u of [-4.4, -2.2, 2.2, 4.4]) draft.pane(main, 'front', u, 1.6, 1, 1.5, trim, [3, 4], leaf);
  for (const u of [-4.4, -2.2, 0, 2.2, 4.4]) draft.pane(main, 'front', u, 4.5, 1, 1.4, trim, [3, 4], leaf);
  draft.door(main, 'front', at(main, door), trim, accent('panel'), 0.3);
  const portico = { u0: door - 1.25, u1: door + 1.25, back: 0, front: 1.35 };
  draft.box(portico, 2.75, 3, trim);
  draft.gable(portico, 3, 0.8, 'deep', 0.15, trim, tile, trim);
  for (const u of [portico.u0 + 0.18, portico.u1 - 0.18]) draft.post(u, 1.15, 0.2, 2.75, 0.22, trim);
  draft.box(portico, -0.4, 0.2, paint(PAINT.brick, 'brick'));
  for (const side of ['left', 'right'] as const) draft.plate(main, side, -4.56, -4.3, 0, main.height, 0, 0.05, trim);
  draft.garageDoor(garage, trim, paint(PAINT.white, 'panel'), 4.2, 2.2);
  chimney(draft, main.u0 + 0.6, -4.5, 9, paint(PAINT.brick, 'brick'));
  rows(draft, main, 'back', 4, 4.5, 1, 1.4, trim, [3, 4]);
  rows(draft, main, 'back', 3, 1.5, 1.6, 1.8, trim, [3, 3]);
  rows(draft, main, 'left', 2, 4.5, 1, 1.4, trim, [3, 4], null, 2.2);
  rows(draft, main, 'left', 2, 1.6, 1, 1.4, trim, [3, 4], null, 2.2);
  rows(draft, main, 'right', 3, 4.5, 1, 1.4, trim, [3, 4], null, 1.9);
  for (const side of ['left', 'right'] as const) for (const h of [-0.95, 0.95]) draft.pane(main, side, h, 6.7, 0.6, 0.9, trim, [2, 2]);
  vent(draft, garage, 'front', 3.25, trim);
  garageSides(draft, garage, trim, GARAGE_GLASS.colonial);
}

function apartments(draft: Draft, part: Part, _door: number, afar: boolean): void {
  const main = part('main'), skin = wall('stucco'), trim = paint(PAINT.white), rail = paint(PAINT.iron), floor = 2.95;
  draft.walls(main, main.height, skin, [doorCut(main, 0)]);
  draft.flat(main, main.height, 0.7, skin, roof('gravel'));
  if (afar) {
    draft.plate(main, 'front', -1.7, 1.7, 0, main.height + 0.2, 0, 0.5, accent('stucco'));
  } else {
    draft.plate(main, 'front', -1.7, -0.52, 0, main.height + 0.2, 0, 0.5, accent('stucco'));
    draft.plate(main, 'front', 0.52, 1.7, 0, main.height + 0.2, 0, 0.5, accent('stucco'));
    draft.plate(main, 'front', -0.52, 0.52, 2.28, main.height + 0.2, 0, 0.5, accent('stucco'));
    draft.plate(main, 'front', -0.52, 0.52, 0, 0.16, 0, 0.5, accent('stucco'));
  }
  draft.door({ ...main, front: main.front + 0.5 }, 'front', 0, trim, paint(PAINT.dark, 'batten'));
  for (const level of [1, 2]) draft.pane({ ...main, front: main.front + 0.5 }, 'front', 0, level * floor + 1.6, 1.5, 1.6, trim, [2, 2]);
  for (let level = 0; level < 3; level++) {
    const y = level * floor;
    for (const side of [-1, 1]) {
      draft.pane(main, 'front', side * 4, y + 1.25, 2.3, 2.1, trim, [2, 1]);
      draft.pane(main, 'front', side * 9.2, y + 1.65, 1.9, 1.3, trim, [2, 1]);
      draft.pane(main, 'front', side * 6.9, y + 1.8, 0.8, 1, trim, [1, 1]);
      if (level === 0) continue;
      const balcony = { u0: side * 4 - 1.9, u1: side * 4 + 1.9, back: 0, front: 1.5 };
      draft.box(balcony, y - 0.1, y + 0.08, trim);
      draft.plate(balcony, 'front', -1.9, 1.9, y + 0.2, y + 1.02, -0.06, 0, accent('batten'));
      draft.plate(balcony, 'front', -1.94, 1.94, y + 1.02, y + 1.1, -0.1, 0.03, rail);
      for (const [end, from, to] of [['left', -0.75, 0.69], ['right', -0.69, 0.75]] as const) draft.plate(balcony, end, from, to, y + 0.2, y + 1.06, -0.06, 0, accent('batten'));
    }
    rows(draft, main, 'back', 6, y + 1.6, 1.6, 1.4, trim, [2, 1]);
    rows(draft, main, 'left', 3, y + 1.6, 1.3, 1.4, trim, [2, 1], null, 2.2);
    rows(draft, main, 'right', 3, y + 1.6, 1.3, 1.4, trim, [2, 1], null, 2.2);
    if (level > 0) draft.plate(main, 'front', -12, 12, y - 0.14, y, 0, 0.06, trim);
  }
  for (const u of [-8.4, 7.4]) draft.box({ u0: u, u1: u + 1.5, back: -7, front: -5.6 }, 9, 10.15, paint(0xb7b9b6, 'seam'));
  draft.box({ u0: -1.6, u1: 1.6, back: -11.4, front: -8 }, 9, 11.4, skin, paint(PAINT.deck, 'gravel'));
}

const DESIGNS: Record<HouseStyle, (draft: Draft, part: Part, door: number, afar: boolean) => void> = { stucco, craftsman, modern, cottage, spanish, ranch, duplex, colonial, apartments };

function draftHouse(style: HouseStyle, mirrored: boolean, afar: boolean): Draft {
  const plan = HOUSE_PLANS[style], draft = createDraft(mirrored, afar);
  DESIGNS[style](draft, (name) => {
    const found = plan.masses.find(({ part }) => part === name);
    if (!found) throw new Error(`${style} has no ${name}`);
    return found;
  }, plan.door, afar);
  return draft;
}

const drawnWindows = new Map<HouseStyle, readonly DraftWindow[]>();

export function residenceGeometry(style: HouseStyle, mirrored: boolean, afar = false): THREE.BufferGeometry {
  const draft = draftHouse(style, mirrored, afar);
  if (!mirrored && !afar) drawnWindows.set(style, draft.windows);
  return draft.geometry();
}

export function residenceWindows(style: HouseStyle): readonly DraftWindow[] {
  const known = drawnWindows.get(style);
  if (known) return known;
  const { windows } = draftHouse(style, false, false);
  drawnWindows.set(style, windows);
  return windows;
}
