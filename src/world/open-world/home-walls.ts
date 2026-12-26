import { FACADE } from '../../../sim/world/building-facade.ts';
import { HOME, type HomeLayout } from '../../../sim/world/home-layout.ts';
import { homeViews } from './home-decor.ts';
import type { AddPart, CoastalHome } from './town-architecture.ts';

export const HOME_WALLS = {
  storey: 2.65,
  every: 5.4,
  snap: 1.7,
  corner: 1.25,
  rise: 0.52,
  headroom: 0.42,
  styles: [
    { width: 1.35, height: 1.3, uprights: [0], rail: null },
    { width: 1.7, height: 1.4, uprights: [0], rail: 0.18 },
    { width: 2.3, height: 1.1, uprights: [-0.25, 0.25], rail: null },
    { width: 1.15, height: 1.4, uprights: [0], rail: 0.02 },
  ],
  room: { uprights: [0], rail: 0 },
  pane: { outset: 0.05, depth: 0.08 },
  casing: { width: 0.12, depth: 0.15, head: 0.17, over: 0.09 },
  sill: { height: 0.1, depth: 0.3, over: 0.15 },
  bar: { width: 0.052, outset: 0.105, depth: 0.05 },
  shutter: { width: 0.4, gap: 0.04, depth: 0.07, slats: 5, slat: [0.31, 0.05, 0.035] },
  balcony: { share: 0.46, slab: 0.2, reach: 1.7, rail: 1.02, bar: 0.05, post: 0.09, every: 1.5, tiers: [0.2, 0.42, 0.64, 0.84], door: 3.1, doorHeight: 2.08, lift: 0.1, beside: 0.5 },
  meter: -0.36,
  condenser: 0.3,
} as const;

export interface HomeWindow {
  readonly u: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly uprights: readonly number[];
  readonly rail: number | null;
}

export function homeStoreys(wallTop: number): { readonly upper: number; readonly height: number; base(floor: number): number } {
  const rest = wallTop - HOME.ceiling, upper = Math.max(1, Math.floor(rest / HOME_WALLS.storey)), height = rest / upper;
  return { upper, height, base: (floor) => floor === 0 ? 0 : HOME.ceiling + (floor - 1) * height };
}

export function homeRoomWindows(plan: HomeLayout, quarter: number): HomeWindow[] {
  if (quarter !== 1 && quarter !== 3) return [];
  const face = quarter === 1 ? 'right' : 'left', way = quarter === 1 ? -1 : 1;
  return homeViews(plan.inside, 0).filter(({ wall }) => wall.face === face)
    .map(({ along, y, width, height }) => ({ u: way * along, y, width, height, ...HOME_WALLS.room }));
}

export function homeUpperWindows(rooms: readonly HomeWindow[], span: number, wallTop: number, form: number): HomeWindow[] {
  const { every, snap, corner, rise, headroom, styles } = HOME_WALLS;
  const { width, height, uprights, rail } = styles[form] ?? styles[0];
  const storeys = homeStoreys(wallTop), columns = Math.max(2, Math.round(span / every));
  const reach = span / 2 - corner - width / 2, tall = Math.min(height, storeys.height - headroom * 2);
  const spots = Array.from({ length: columns }, (_, i) => {
    const even = ((i + 0.5) / columns - 0.5) * span;
    const under = rooms.find(({ u }) => Math.abs(u - even) < snap);
    return Math.max(-reach, Math.min(reach, under?.u ?? even));
  });
  return Array.from({ length: storeys.upper }, (_, i) => storeys.base(i + 1) + storeys.height * rise)
    .flatMap((y) => spots.map((u) => ({ u, y, width, height: tall, uprights, rail })));
}

export function drawHomeWindow(add: AddPart, near: AddPart, { u, y, width, height, uprights, rail }: HomeWindow, home: CoastalHome, pane: { readonly lit: boolean; readonly tint: number }): void {
  const { casing, sill, bar, shutter, pane: sheet } = HOME_WALLS;
  add(pane.lit ? 'lit' : 'glass', u, y, sheet.outset, [width, height, sheet.depth], pane.tint);
  for (const side of [-1, 1]) add('timber', u + side * (width + casing.width) / 2, y, casing.depth / 2, [casing.width, height, casing.depth], home.trim);
  add('timber', u, y + (height + casing.head) / 2, casing.depth / 2, [width + (casing.width + casing.over) * 2, casing.head, casing.depth], home.trim);
  add('timber', u, y - (height + sill.height) / 2, sill.depth / 2, [width + (casing.width + sill.over) * 2, sill.height, sill.depth], home.trim);
  for (const at of uprights) add('timber', u + at * width, y, bar.outset, [bar.width, height, bar.depth], home.trim);
  if (rail !== null) add('timber', u, y + rail * height, bar.outset, [width, bar.width, bar.depth], home.trim);
  if (!home.shutters) return;
  for (const side of [-1, 1]) {
    const at = u + side * (width / 2 + casing.width + shutter.gap + shutter.width / 2);
    add('timber', at, y, shutter.depth / 2, [shutter.width, height, shutter.depth], home.door);
    for (let i = 0; i < shutter.slats; i++) near('timber', at, y + ((i + 0.5) / shutter.slats - 0.5) * height * 0.9, shutter.depth + shutter.slat[2] / 2, shutter.slat, home.trim);
  }
}

export function homeRearBalcony(add: AddPart, near: AddPart, span: number, wallTop: number, home: CoastalHome, tint: number): void {
  const { share, slab, reach, rail, bar, post, every, tiers, door, doorHeight, lift } = HOME_WALLS.balcony, { casing, pane } = HOME_WALLS;
  const width = span * share, floor = homeStoreys(wallTop).base(1) + lift + slab, y = floor + doorHeight / 2;
  add('timber', 0, floor - slab / 2, reach / 2, [width, slab, reach], home.trim);
  add('glass', 0, y, pane.outset, [door, doorHeight, pane.depth], tint);
  for (const side of [-1, 1]) add('timber', side * (door + casing.width) / 2, y, casing.depth / 2, [casing.width, doorHeight, casing.depth], home.trim);
  add('timber', 0, floor + doorHeight + casing.head / 2, casing.depth / 2, [door + (casing.width + casing.over) * 2, casing.head, casing.depth], home.trim);
  add('timber', 0, y, HOME_WALLS.bar.outset, [HOME_WALLS.bar.width * 1.6, doorHeight, HOME_WALLS.bar.depth], home.trim);
  const edge = reach - post / 2, bays = Math.max(2, Math.round(width / every));
  add('timber', 0, floor + rail, edge, [width, post, post], home.door);
  for (let i = 0; i <= bays; i++) add('timber', (i / bays - 0.5) * (width - post), floor + rail / 2, edge, [post, rail, post], home.trim);
  for (const tier of tiers) near('timber', 0, floor + tier, edge, [width, bar, bar], home.trim);
  for (const side of [-1, 1]) {
    const u = side * (width - post) / 2;
    add('timber', u, floor + rail, reach / 2, [post, post, reach], home.door);
    for (const tier of tiers) near('timber', u, floor + tier, reach / 2, [bar, bar, reach], home.trim);
  }
}

export function homeRearWindows(span: number, wallTop: number, form: number, balcony: boolean): HomeWindow[] {
  const { share, beside } = HOME_WALLS.balcony, second = homeStoreys(wallTop).base(2);
  return homeUpperWindows([], span, wallTop, form).filter(({ u, y, width }) => !balcony || y > second || Math.abs(u) - width / 2 > span * share / 2 + beside);
}

export function homeBands(add: AddPart, span: number, wallTop: number, tint: number): void {
  const storeys = homeStoreys(wallTop), [rise, outset, height, depth] = FACADE.floorBand;
  for (let floor = 1; floor <= storeys.upper; floor++) add('wall', 0, storeys.base(floor) + rise, outset, [span, height, depth], tint);
}
