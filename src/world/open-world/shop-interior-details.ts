import type { ShopRoom } from '../../../sim/world/commercial-interiors.ts';
import type { ShopType } from '../../../sim/world/shop-catalog.ts';
import { chair, plant, sofa } from './furniture-pieces.ts';
import { turned, type FittingPut } from './interior-put.ts';
import {
  artwork, backBar, basket, bistroSet, clothesRail, counter, displayCase, displayTable, FIT, foldedPile, gondola, menuBoard,
  pendant, plinth, register, shelfWall, sleeve, tillCounter, type Shelving,
} from './shop-fixtures.ts';
import {
  bicycle, espressoMachine, fillCase, flowerBucket, fruitCrate, GOODS, sculpture, surfboard, toolBoard, turntable, washer, type Food,
} from './shop-goods.ts';
import { mulberry32 } from '../../../sim/rng.ts';

const FITTED = {
  islandV: -3.78,
  islandWidth: 1.75,
  islandGap: 0.95,
  leftClear: 1.4,
  rightClear: 1.0,
  shallow: 4.4,
  seatV: -1.72,
  seatStep: 2.15,
  sideDepth: 0.3,
  sidesFrom: 2.7,
  doorClear: 0.55,
  staffClear: 1.24,
  cloth: [0xd9cec0, 0x34495e, 0xb85c4f, 0x5c7a67, 0xd4a373, 0xe9e4da, 0x2f3136],
  towels: [0xe9e4da, 0x7fa3b8, 0xd7b98c],
  covers: [0x6b2f28, 0x274b60, 0x3e5f43, 0x8a6a2e],
  sleeves: [0x2b2a30, 0x8a3b4a, 0x2b6d8a],
  medicine: [0xdfe8e6, 0x7fb7a8, 0x6f9cc4],
  grocery: [0xc9963a, 0x9e3b33, 0x4b7752],
  parts: [0xb9402f, 0x2f75b5, 0x4c545a],
  paint: [0xd94b3d, 0x2f75b5, 0xf0b83a, 0x3b8a58, 0xebe6dc],
  jars: [0xc99a5b, 0x8a4b2c, 0xe5d3ad, 0x6d7f45],
  boards: [0xe85d44, 0x2f9eb3, 0xf2c14e, 0xf4efe6, 0x42a877, 0xd96b96],
  neonPink: 0xff78b8,
  neonGreen: 0x52f09c,
  neonCyan: 0x5ce8ff,
} as const;

interface Floor {
  readonly room: ShopRoom;
  readonly put: FittingPut;
  readonly floor: number;
  readonly mid: number;
  readonly wide: number;
  readonly back: number;
  readonly seed: number;
  readonly shallow: boolean;
}

const at = (colors: readonly number[], index: number): number => colors[Math.abs(index) % colors.length] ?? FIT.oak;

function atDoor(room: ShopRoom, u: number, half: number): boolean {
  return Math.abs(u - room.doorU) < room.doorWidth * 0.5 + FITTED.doorClear + half;
}

function islands({ room, shallow }: Floor, width: number = FITTED.islandWidth): readonly number[] {
  if (shallow) return [];
  const from = room.uMin + FITTED.leftClear, to = room.uMax - FITTED.rightClear, count = Math.floor((to - from + FITTED.islandGap) / (width + FITTED.islandGap));
  if (count < 1) return [];
  const step = (to - from) / count;
  const spots = Array.from({ length: count }, (_, i) => from + step * (i + 0.5));
  return room.doorU > (room.uMin + room.uMax) / 2 ? spots.reverse() : spots;
}

function sides(shop: Floor, draw: (put: FittingPut, run: number, side: -1 | 1) => void): void {
  const { room, put, shallow, back } = shop;
  if (shallow || shop.wide < FITTED.sidesFrom) return;
  for (const side of [-1, 1] as const) {
    const wall = side < 0 ? room.uMin + 0.1 : room.uMax - 0.1;
    const near = atDoor(room, wall, 0) ? -2.7 : -1.2, far = back + 0.56, run = near - far;
    if (run > 0.9) draw(turned(put, wall, (near + far) / 2, -side * Math.PI / 2), run, side);
  }
}

function backWall({ put, mid, back }: Floor): FittingPut {
  return turned(put, mid, back);
}

function island({ put }: Floor, u: number): FittingPut {
  return turned(put, u, FITTED.islandV);
}

function sideArt(shop: Floor): void {
  sides(shop, (put, run, side) => {
    const count = Math.max(1, Math.floor(run / 1.9));
    for (let i = 0; i < count; i++) artwork(turned(put, ((i + 0.5) / count - 0.5) * run, 0), shop.floor + 1.68, 1.02, 0.78, shop.seed + i * 7 + side * 3);
  });
}

function shelving(shop: Floor, overrides: Partial<Shelving> & Pick<Shelving, 'stock' | 'colors' | 'tint'>): Shelving {
  return { height: shop.shallow ? 1.9 : 2.16, depth: shop.room.depth < 2.2 ? 0.3 : 0.4, rows: 5, seed: shop.seed, ...overrides };
}

function furnishFood(shop: Floor, food: Food): void {
  const { room, put, floor, mid, wide, back, seed, shallow } = shop;
  const tint = food === 'icecream' ? 0xe9b6c6 : food === 'deli' ? 0x2c5c40 : food === 'cafe' ? FIT.walnut : 0x8a5f3f;
  const wall = backWall(shop), run = Math.min(wide - 0.5, shallow ? wide * 0.8 : wide * 0.72);
  menuBoard(turned(wall, 0, -0.05), floor + 2.16, Math.min(run * 0.5, 2.7), seed);
  if (food === 'icecream') wall('lamps', 0, floor + 2.68, 0.03, Math.min(run * 0.5, 2.1), 0.05, 0.03, FITTED.neonPink);
  if (shallow) {
    if (room.depth < 1.7 || run < 0.8) return;
    const front = turned(put, mid, back + 0.36);
    counter(front, floor, run, 0.5, tint);
    register(front, run * 0.3, floor + 0.95, 0);
    if (food === 'cafe' && run > 2.4) espressoMachine(front, -run * 0.2, floor + 0.945, 0);
    return;
  }
  backBar(wall, floor, run, tint, FITTED.jars, seed);
  if (run > 2.6) {
    const work = floor + 0.925;
    if (food === 'cafe' || food === 'bakery') espressoMachine(wall, -0.2, work, 0.26);
    else for (let i = 0; i < 5; i++) wall('round', -0.36 + i * 0.18, work + 0.12, 0.24, 0.12, 0.24, 0.12, at(FITTED.jars, i));
  }
  const line = turned(put, mid, back + 1.12), service = Math.min(1.5, run * 0.42), glass = run - service, facing = room.doorU > mid ? 1 : -1;
  const shelves = displayCase(turned(line, -facing * service / 2, 0), floor, glass - 0.02, 0.74, tint);
  fillCase(turned(line, -facing * service / 2, 0), food, shelves, glass - 0.02, 0.74, seed);
  tillCounter(turned(line, facing * glass / 2, 0), floor, service - 0.02, tint);
  const lamps = Math.max(1, Math.round(run / 1.7));
  for (let i = 0; i < lamps; i++) pendant(turned(line, ((i + 0.5) / lamps - 0.5) * run, 0), room.height - 0.12, Math.min(0.85, room.height - 2.5), food === 'icecream' ? 0xe9b6c6 : FIT.brass);
  const seats = room.depth > 5 ? Math.floor((wide - FITTED.leftClear - 1.1) / FITTED.seatStep) : 0;
  for (let i = 0; i < seats; i++) {
    const u = room.uMax - 1.05 - i * FITTED.seatStep;
    if (atDoor(room, u, 0.75) || Math.abs(u - mid) < FITTED.staffClear) continue;
    bistroSet(turned(put, u, FITTED.seatV, i % 2 * 0.5), floor, food === 'icecream' ? FIT.cream : FIT.oak, at(FITTED.cloth, seed + i));
  }
  sideArt(shop);
}

function furnishLaundry(shop: Floor): void {
  const { room, put, floor, wide, seed, shallow } = shop, wall = backWall(shop), count = Math.max(1, Math.floor((wide - 0.3) / 0.7));
  for (let i = 0; i < count; i++) {
    const machine = turned(wall, ((i + 0.5) / count - 0.5) * count * 0.69, 0.35), glow = i % 3 ? FITTED.neonGreen : FITTED.neonCyan;
    washer(machine, floor, glow);
    if (!shallow) washer(machine, floor + 1.06, glow);
  }
  sides(shop, (side, run) => {
    const seats = Math.floor(run / 0.62);
    for (let i = 0; i < seats; i++) chair(side, { u: ((i + 0.5) / seats - 0.5) * run, w: 0.3, floor, facing: 1 }, FIT.iron, at(FITTED.cloth, seed + 1));
    shelfWall(turned(side, 0, 0), floor + 1.5, Math.min(run, 1.6), { height: 0.62, depth: 0.24, rows: 1, tint: 0xe8e6df, stock: 'goods', colors: FITTED.medicine, seed });
  });
  for (const [i, u] of islands(shop, 2.1).entries()) {
    const table = island(shop, u), top = displayTable(table, floor, 1.9, 0.78, 0xe8e6df), random = mulberry32(seed + i);
    for (let pile = 0; pile < 4; pile++) foldedPile(table, -0.66 + pile * 0.4, top, (random() - 0.5) * 0.24, 2 + Math.floor(random() * 4), FITTED.towels, random);
    basket(turned(put, u + 0.3, FITTED.islandV, 0.2), floor + 0.26, 0.5, 0.38, 0.24);
  }
  if (!shallow && wide > 5 && !atDoor(room, room.uMax - 0.75, 0.3)) for (let i = 0; i < 2; i++) basket(turned(put, room.uMax - 0.75, -1.2 - i * 0.62, 0.15 * i), floor, 0.52, 0.4, 0.34);
}

function furnishGallery(shop: Floor): void {
  const { floor, wide, seed, shallow } = shop, wall = backWall(shop), random = mulberry32(seed);
  const count = Math.max(1, Math.floor((wide - 0.4) / 2.1)), each = (wide - 0.4) / count;
  for (let i = 0; i < count; i++) {
    const width = Math.min(each - 0.5, 1.15 + random() * 0.6), height = 0.95 + random() * 0.6, u = ((i + 0.5) / count - 0.5) * (wide - 0.4);
    if (width < 0.4) continue;
    artwork(turned(wall, u, -0.04), floor + 1.72, width, height, seed + i * 11);
    wall('joinery', u + width / 2 + 0.17, floor + 1.32, 0.01, 0.13, 0.09, 0.012, FIT.cream);
    wall('lamps', u, floor + 2.72, 0.42, 0.12, 0.05, 0.08, FIT.lamp);
  }
  sideArt(shop);
  if (shallow) return;
  for (const [i, u] of islands(shop, 1.2).entries()) {
    const spot = island(shop, u);
    if (i === 0) tillCounter(spot, floor, 1.2, 0xf2f1ed);
    else if (i % 3 === 2) {
      for (const side of [-0.42, 0.42]) spot('joinery', side, floor + 0.2, 0, 0.06, 0.4, 0.4, FIT.iron);
      spot('fabric', 0, floor + 0.45, 0, 1.3, 0.12, 0.46, FIT.walnut);
    } else {
      plinth(spot, floor, 0.44, 0.96, 0xf4f2ec);
      sculpture(turned(spot, 0, 0, 0.6), floor + 0.96, seed + i);
    }
  }
}

function furnishBikes(shop: Floor): void {
  const { floor, wide, seed, shallow } = shop, wall = backWall(shop), count = Math.max(1, Math.floor((wide - 0.3) / 1.9));
  for (let i = 0; i < count; i++) {
    const spot = turned(wall, ((i + 0.5) / count - 0.5) * (wide - 0.3), 0.3), tint = at(FITTED.boards, seed + i);
    if (wide > 1.9) for (const y of [0.04, 1.32]) bicycle(spot, floor + y, y > 1 ? at(FITTED.boards, seed + i + 2) : tint);
    for (const side of [-0.3, 0.3]) spot('metal', side, floor + 1.5, -0.2, 0.03, 0.05, 0.3, FIT.iron);
  }
  sides(shop, (side, run) => {
    const tyres = Math.floor(run / 0.42);
    for (let i = 0; i < tyres; i++) for (let deep = 0; deep < 2; deep++) side('ring', ((i + 0.5) / tyres - 0.5) * run, floor + 1.95, 0.05 + deep * 0.05, 0.66, 0.66, 0.5, GOODS.tyre);
    shelfWall(side, floor, run, { height: 1.42, depth: FITTED.sideDepth, rows: 3, tint: 0x4c545a, stock: 'goods', colors: FITTED.parts, seed: seed + 5 });
  });
  if (shallow) return;
  for (const [i, u] of islands(shop).entries()) {
    const spot = island(shop, u);
    if (i === 0) tillCounter(spot, floor, 1.5, 0x4c545a, FIT.oak);
    else {
      spot('joinery', 0, floor + 0.05, 0, 1.75, 0.1, 0.62, FIT.oak);
      bicycle(turned(spot, 0, 0, 0.12), floor + 0.1, at(FITTED.boards, seed + i + 1));
    }
  }
}

function furnishSurf(shop: Floor): void {
  const { floor, wide, seed, shallow } = shop, wall = backWall(shop), count = Math.max(1, Math.floor((wide - 0.4) / 0.68)), random = mulberry32(seed);
  wall('joinery', 0, floor + 0.09, 0.24, wide - 0.4, 0.16, 0.42, FIT.oak);
  for (const y of [0.9, 1.7]) wall('joinery', 0, floor + y, 0.06, wide - 0.4, 0.07, 0.05, FIT.oak);
  for (let i = 0; i < count; i++) {
    surfboard(turned(wall, ((i + 0.5) / count - 0.5) * (wide - 0.5), 0.22), floor + 0.17, 1.86 + random() * 0.34, at(FITTED.boards, seed + i * 2), at(FITTED.boards, seed + i * 2 + 3));
  }
  sides(shop, (side, run) => {
    clothesRail(turned(side, 0, 0.3), floor, Math.min(run, 2.6), [0x23282a, 0x2f3b52, 0x1f5a66], seed + 3);
  });
  if (shallow) return;
  for (const [i, u] of islands(shop).entries()) {
    const spot = island(shop, u);
    if (i === 0) tillCounter(spot, floor, 1.5, FIT.oak);
    else shirts(spot, floor, seed + i);
  }
}

function shirts(put: FittingPut, floor: number, seed: number): void {
  const random = mulberry32(seed), top = displayTable(put, floor, 1.7, 0.86, FIT.oak);
  for (let i = 0; i < 4; i++) for (const w of [-0.2, 0.2]) foldedPile(put, -0.6 + i * 0.4, top, w, 1 + Math.floor(random() * 4), FITTED.cloth, random);
  for (let i = 0; i < 3; i++) foldedPile(put, -0.5 + i * 0.5, floor + 0.26, 0, 3, FITTED.cloth, random);
}

function furnishBoutique(shop: Floor): void {
  const { floor, wide, seed, shallow } = shop, wall = backWall(shop), modules = Math.max(1, Math.round((wide - 0.3) / 2)), each = (wide - 0.3) / modules;
  for (let i = 0; i < modules; i++) {
    const spot = turned(wall, ((i + 0.5) / modules - 0.5) * (wide - 0.3), 0);
    if (i % 2 || wide < 2.4) shelfWall(spot, floor, each - 0.12, shelving(shop, { rows: 4, stock: 'folded', colors: FITTED.cloth, tint: FIT.oak, seed: seed + i }));
    else {
      spot('joinery', 0, floor + 2.0, 0.17, each - 0.12, 0.045, 0.34, FIT.oak);
      basket(turned(spot, -each * 0.2, 0.17), floor + 2.02, 0.46, 0.28, 0.2);
      basket(turned(spot, each * 0.2, 0.17), floor + 2.02, 0.46, 0.28, 0.2);
      clothesRail(turned(spot, 0, 0.3), floor, each - 0.3, FITTED.cloth, seed + i);
    }
  }
  sides(shop, (side, run, which) => {
    if (which > 0) {
      side('joinery', 0, floor + 1.1, 0.03, 0.9, 2.0, 0.05, FIT.brass);
      side('metal', 0, floor + 1.1, 0.058, 0.8, 1.9, 0.012, 0xcfdadd);
      return;
    }
    artwork(turned(side, 0, 0), floor + 1.7, Math.min(1.5, run), 0.96, seed);
  });
  if (shallow) return;
  for (const [i, u] of islands(shop).entries()) {
    const spot = island(shop, u);
    if (i === 0) tillCounter(spot, floor, 1.5, 0xe9e2d6);
    else if (i % 2) shirts(spot, floor, seed + i);
    else clothesRail(spot, floor, 1.7, FITTED.cloth, seed + i * 5);
  }
}

function furnishFlorist(shop: Floor): void {
  const { put, room, floor, wide, seed, shallow } = shop, wall = backWall(shop), count = Math.max(1, Math.floor((wide - 0.5) / 0.44));
  for (const [step, height] of [0.86, 0.5, 0.16].entries()) {
    if (shallow && step === 2) continue;
    wall('joinery', 0, floor + height / 2, 0.2 + step * 0.36, wide - 0.4, height, 0.35, FIT.oak);
    for (let i = 0; i < count; i++) {
      flowerBucket(turned(wall, ((i + 0.5) / count - 0.5) * (wide - 0.5), 0.2 + step * 0.36), floor + height, 0.25, at(GOODS.petals, seed + i * 2 + step), seed + i * 13 + step);
    }
  }
  sides(shop, (side, run) => {
    shelfWall(turned(side, 0, 0), floor + 0.7, run, { height: 1.35, depth: FITTED.sideDepth, rows: 3, tint: FIT.oak, stock: 'jars', colors: [0xb4714e, 0xd8cdb8, 0x6f8f86], seed });
  });
  if (shallow) return;
  for (const [i, u] of islands(shop).entries()) {
    const spot = turned(island(shop, u), 0, 0.3);
    if (i === 0) tillCounter(spot, floor, 1.5, 0x5f7268);
    else {
      const top = displayTable(spot, floor, 1.7, 0.7, FIT.oak);
      for (let pot = 0; pot < 5; pot++) flowerBucket(turned(spot, -0.64 + pot * 0.32, pot % 2 ? 0.14 : -0.14), top, 0.2, at(GOODS.petals, seed + pot), seed + pot * 3 + i);
    }
  }
  if (wide > 6 && !atDoor(room, room.uMax - 0.7, 0.4)) plant(put, { u: room.uMax - 0.62, w: -1.0, floor, facing: 1 });
}

function furnishRecords(shop: Floor): void {
  const { floor, wide, seed, shallow } = shop, wall = backWall(shop), random = mulberry32(seed), run = wide - 0.4;
  for (const y of [0.12, 0.5]) wall('spines', 0, floor + y + 0.16, 0.2, run, 0.32, 0.31, at(FITTED.sleeves, seed + (y > 0.3 ? 1 : 0)));
  wall('joinery', 0, floor + 0.05, 0.2, run + 0.04, 0.1, 0.38, FIT.walnut);
  for (const y of [0.47, 0.86]) wall('joinery', 0, floor + y, 0.2, run + 0.04, 0.035, 0.38, FIT.walnut);
  const count = Math.max(1, Math.floor(run / 0.37));
  for (const y of [1.12, 1.52, 1.92]) {
    wall('joinery', 0, floor + y, 0.05, run, 0.022, 0.1, FIT.walnut);
    for (let i = 0; i < count; i++) sleeve(wall, ((i + 0.5) / count - 0.5) * run, floor + y + 0.012, 0.07, random);
  }
  wall('lamps', 0, floor + 2.42, 0.03, Math.min(run * 0.6, 2.4), 0.05, 0.03, FITTED.neonPink);
  sides(shop, (side, length) => {
    shelfWall(side, floor, length, { height: 1.5, depth: 0.34, rows: 4, tint: FIT.walnut, stock: 'spines', colors: FITTED.sleeves, seed: seed + 3 });
  });
  if (shallow) return;
  for (const [i, u] of islands(shop).entries()) {
    const spot = island(shop, u);
    if (i === 0) {
      counter(spot, floor, 1.6, 0.62, FIT.walnut, FIT.oak);
      register(spot, 0.5, floor + 0.945, 0);
      turntable(spot, -0.35, floor + 0.945, 0);
      continue;
    }
    for (const side of [-1, 1]) for (const end of [-1, 1]) spot('joinery', side * 0.78, floor + 0.3, end * 0.3, 0.06, 0.6, 0.06, FIT.walnut);
    spot('joinery', 0, floor + 0.66, 0, 1.75, 0.22, 0.76, FIT.walnut);
    for (let bin = 0; bin < 4; bin++) for (const side of [-1, 1]) {
      const crate = turned(spot, -0.64 + bin * 0.43, side * 0.18, Math.PI / 2);
      crate('spines', 0, floor + 0.85, 0, 0.31, 0.24, 0.34, at(FITTED.sleeves, seed + bin + side), { pitch: 0 });
      sleeve(turned(spot, -0.64 + bin * 0.43, side * 0.18 + 0.15), 0, floor + 0.76, 0, random);
    }
  }
}

function furnishMarket(shop: Floor): void {
  const { floor, wide, seed, shallow } = shop, wall = backWall(shop), cold = shallow ? 0 : Math.min(3, Math.floor((wide - 1.6) / 2.4)), chill = cold * 0.92, rest = wide - 0.36 - chill;
  shelfWall(turned(wall, chill / 2, 0), floor, rest, shelving(shop, { stock: 'goods', colors: FITTED.grocery, tint: 0xd9d3c5 }));
  for (let i = 0; i < cold; i++) {
    const spot = turned(wall, -(wide - 0.36) / 2 + 0.46 + i * 0.92, 0.32);
    spot('joinery', 0, floor + 1.04, -0.27, 0.9, 2.06, 0.06, 0xdfe5e6);
    for (const side of [-0.435, 0.435]) spot('joinery', side, floor + 1.04, 0, 0.034, 2.06, 0.6, FIT.iron);
    spot('joinery', 0, floor + 0.15, 0, 0.9, 0.3, 0.6, FIT.iron);
    spot('joinery', 0, floor + 2.05, 0, 0.9, 0.24, 0.6, FIT.iron);
    for (let row = 0; row < 4; row++) {
      spot('metal', 0, floor + 0.33 + row * 0.4, 0, 0.84, 0.014, 0.5, FIT.steel);
      for (let bottle = 0; bottle < 7; bottle++) {
        const u = -0.36 + bottle * 0.12, tint = at([0x3b7a4f, 0xc7503f, 0xe58a27, 0xdfe5e6, 0x2f6f9c], Math.floor(bottle / 2) + row + seed);
        spot('round', u, floor + 0.44 + row * 0.4, 0.12, 0.085, 0.2, 0.085, tint);
        spot('round', u, floor + 0.57 + row * 0.4, 0.12, 0.036, 0.09, 0.036, tint);
      }
    }
    spot('lamps', 0, floor + 1.9, 0.2, 0.8, 0.02, 0.03, 0xeaf6ff);
    spot('glass', 0, floor + 1.12, 0.3, 0.86, 1.62, 0.014, FIT.glass);
    spot('metal', 0.36, floor + 1.12, 0.33, 0.026, 0.6, 0.026, FIT.steel);
  }
  sides(shop, (side, run) => {
    shelfWall(side, floor, run, { height: 1.86, depth: FITTED.sideDepth, rows: 5, tint: 0xd9d3c5, stock: 'goods', colors: FITTED.grocery, seed: seed + 9 });
  });
  if (shallow) return;
  for (const [i, u] of islands(shop).entries()) {
    const spot = island(shop, u);
    if (i === 0) tillCounter(spot, floor, 1.6, 0x5f7268, FIT.oak);
    else if (i % 2) {
      spot('joinery', 0, floor + 0.34, -0.2, 1.74, 0.68, 0.42, FIT.oak);
      spot('joinery', 0, floor + 0.22, 0.22, 1.74, 0.44, 0.42, FIT.oak);
      for (let crate = 0; crate < 3; crate++) for (const row of [0, 1]) fruitCrate(turned(spot, -0.58 + crate * 0.58, row ? 0.22 : -0.2), floor + (row ? 0.44 : 0.68), 0.54, 0.4, at(GOODS.fruit, seed + crate + row * 3), seed + crate + row * 5);
    } else gondola(spot, floor, 1.75, { height: 1.36, depth: 0.32, rows: 3, tint: 0xd9d3c5, stock: 'goods', colors: FITTED.grocery, seed: seed + i });
  }
}

function furnishShelves(shop: Floor, type: 'books' | 'pharmacy' | 'hardware'): void {
  const { floor, wide, seed, shallow, room } = shop, wall = backWall(shop), run = wide - 0.36;
  const tint = type === 'books' ? FIT.walnut : type === 'pharmacy' ? 0xe9eeec : 0x8b3429;
  const colors = type === 'books' ? FITTED.covers : type === 'pharmacy' ? FITTED.medicine : FITTED.parts;
  const stock = type === 'books' ? 'spines' : 'goods';
  if (type === 'hardware' && !shallow && wide > 4) {
    const half = run / 2;
    shelfWall(turned(wall, -half / 2, 0), floor, half - 0.06, shelving(shop, { stock: 'cans', colors: FITTED.paint, tint, rows: 5 }));
    shelfWall(turned(wall, half / 2, 0), floor, half - 0.06, shelving(shop, { height: 0.94, rows: 2, stock, colors, tint }));
    toolBoard(turned(wall, half / 2, 0), floor + 1.56, half - 0.1, seed);
  } else shelfWall(wall, floor, run, shelving(shop, { stock, colors, tint, height: type === 'books' && !shallow ? 2.36 : 2.1 }));
  if (type === 'pharmacy') for (const [w, h] of [[0.6, 0.19], [0.19, 0.6]] as const) wall('lamps', 0, floor + 2.62, 0.03, w, h, 0.04, FITTED.neonGreen);
  sides(shop, (side, length) => {
    shelfWall(side, floor, length, { height: type === 'books' ? 2.36 : 1.86, depth: FITTED.sideDepth, rows: 5, tint, stock, colors, seed: seed + 9 });
  });
  if (shallow) return;
  for (const [i, u] of islands(shop).entries()) {
    const spot = island(shop, u);
    if (i === 0) tillCounter(spot, floor, 1.6, tint, type === 'books' ? FIT.oak : FIT.marble);
    else if (type === 'books' && i % 2) {
      const top = displayTable(spot, floor, 1.7, 0.86, FIT.oak), random = mulberry32(seed + i);
      for (let pile = 0; pile < 5; pile++) for (const w of [-0.2, 0.2]) {
        const books = 1 + Math.floor(random() * 4);
        for (let book = 0; book < books; book++) spot('joinery', -0.64 + pile * 0.32, top + 0.018 + book * 0.036, w, 0.17, 0.034, 0.25, at([...FITTED.covers, 0xd8cdb8, 0x31556b], Math.floor(random() * 6)), { yaw: (random() - 0.5) * 0.3 });
      }
    } else gondola(spot, floor, 1.75, { height: 1.36, depth: 0.32, rows: 3, tint, stock, colors, seed: seed + i });
  }
  if (type === 'books' && wide > 7.5 && !atDoor(room, room.uMax - 1, 0.7)) {
    shop.put('fabric', room.uMax - 1.15, floor + 0.052, -1.55, 1.7, 0.022, 1.5, 0x7a4a3c);
    sofa(turned(shop.put, room.uMax - 0.95, -1.5, -Math.PI / 2), { u: 0, w: 0, floor, facing: 1 }, 1.05, 0.82, 0x5c7a67, 0xc9963a);
  }
}

const FOODS: Partial<Record<ShopType, Food>> = { bakery: 'bakery', cafe: 'cafe', deli: 'deli', icecream: 'icecream' };

export function furnishShopDetails(room: ShopRoom, put: FittingPut, innerW: number, backV: number): void {
  const { unit, uMin, uMax, depth, floorY } = room, mid = (uMin + uMax) * 0.5;
  const shop: Floor = {
    room, put, floor: floorY + 0.04, mid, wide: innerW - 0.16, back: backV + 0.06, shallow: depth < FITTED.shallow,
    seed: Math.abs(Math.round(room.x * 7 + room.z * 13 + mid * 31)) + unit.variant,
  };
  const food = FOODS[unit.type];
  if (food) furnishFood(shop, food);
  else if (unit.type === 'laundromat') furnishLaundry(shop);
  else if (unit.type === 'gallery') furnishGallery(shop);
  else if (unit.type === 'bikes') furnishBikes(shop);
  else if (unit.type === 'surf') furnishSurf(shop);
  else if (unit.type === 'boutique') furnishBoutique(shop);
  else if (unit.type === 'florist') furnishFlorist(shop);
  else if (unit.type === 'records') furnishRecords(shop);
  else if (unit.type === 'market') furnishMarket(shop);
  else if (unit.type === 'books' || unit.type === 'pharmacy' || unit.type === 'hardware') furnishShelves(shop, unit.type);
}
