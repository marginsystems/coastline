import { mulberry32 } from '../../../sim/rng.ts';
import { cabinet, chair, PIECE } from './furniture-pieces.ts';
import { turned, type FittingPut } from './interior-put.ts';

export type ShelfStock = 'spines' | 'goods' | 'folded' | 'jars' | 'cans' | 'sleeves';

export interface Shelving {
  readonly height: number;
  readonly depth: number;
  readonly rows: number;
  readonly tint: number;
  readonly stock: ShelfStock;
  readonly colors: readonly number[];
  readonly seed: number;
}

export const FIT = {
  board: 0.028,
  plinth: 0.11,
  bay: 1.05,
  lip: 0.016,
  counter: 0.92,
  counterDepth: 0.7,
  panel: 0.62,
  caseTop: 1.3,
  caseFoot: 0.38,
  marble: 0xe4dfd4,
  brass: 0xc2a162,
  steel: 0x9aa4ac,
  iron: 0x33383d,
  walnut: 0x4b3526,
  oak: 0xb79066,
  slate: 0x23282a,
  chalk: 0xe9e4d6,
  glass: 0xb8d4da,
  screen: 0x5ce8ff,
  cream: 0xf4efe6,
  lamp: 0xffe4b8,
  tableTop: 0.74,
  shade: [0.09, 0.17, 0.235, 0.285, 0.322, 0.35, 0.368],
  canvas: 0xf3efe6,
  paints: [0xd95f43, 0x2b6d8a, 0xe8b948, 0x3e4b52, 0x6f9473, 0xe7d8c3, 0x8a3b4a],
} as const;

const pickFrom = (colors: readonly number[], at: number): number => colors[Math.abs(Math.floor(at)) % colors.length] ?? FIT.cream;

function stockBay(put: FittingPut, u: number, y: number, width: number, gap: number, shelving: Shelving, random: () => number): void {
  const { depth, stock, colors } = shelving, tint = pickFrom(colors, random() * colors.length);
  const middle = depth / 2 + 0.02;
  if (stock === 'spines' || stock === 'goods') {
    const fill = stock === 'spines' ? 0.68 + 0.3 * random() : 0.94, share = stock === 'spines' ? 0.88 : 0.84;
    const height = (gap - 0.03) * share, run = width * fill, left = u - width / 2 + run / 2;
    put(stock, left, y + height / 2, middle, run, height, depth * 0.72, tint);
    if (fill < 0.84) put('joinery', left + run / 2 + width * (1 - fill) / 2, y + 0.05, middle, width * (1 - fill) * 0.74, 0.1, depth * 0.6, pickFrom(colors, random() * colors.length));
    return;
  }
  if (stock === 'folded') {
    const piles = Math.max(1, Math.floor(width / 0.36));
    for (let i = 0; i < piles; i++) foldedPile(put, u + ((i + 0.5) / piles - 0.5) * width, y, middle, 1 + Math.floor(random() * 3), colors, random);
    return;
  }
  if (stock === 'sleeves') {
    const count = Math.max(1, Math.floor(width / 0.35));
    for (let i = 0; i < count; i++) sleeve(put, u + ((i + 0.5) / count - 0.5) * width, y, 0.09, random);
    return;
  }
  const size = stock === 'cans' ? 0.17 : 0.11, tall = stock === 'cans' ? 0.19 : 0.17, count = Math.max(1, Math.floor(width / (size + 0.03)));
  for (let i = 0; i < count; i++) {
    if (random() < 0.1) continue;
    const x = u + ((i + 0.5) / count - 0.5) * width, can = pickFrom(colors, random() * colors.length);
    put('round', x, y + tall / 2, middle, size, tall, size, stock === 'cans' ? FIT.steel : can);
    if (stock === 'cans') put('round', x, y + tall * 0.48, middle, size + 0.006, tall * 0.62, size + 0.006, can);
    else put('round', x, y + tall + 0.012, middle, size * 0.86, 0.03, size * 0.86, FIT.oak);
  }
}

export function foldedPile(put: FittingPut, u: number, y: number, w: number, layers: number, colors: readonly number[], random: () => number): void {
  for (let layer = 0; layer < layers; layer++) {
    put('fabric', u, y + 0.032 + layer * 0.058, w, 0.27, 0.06, 0.25, pickFrom(colors, random() * colors.length), { yaw: (random() - 0.5) * 0.12 });
  }
}

export function sleeve(put: FittingPut, u: number, y: number, w: number, random: () => number): void {
  const pitch = -0.16, tint = pickFrom(FIT.paints, random() * FIT.paints.length), mark = pickFrom(FIT.paints, random() * FIT.paints.length + 3);
  put('joinery', u, y + 0.155, w, 0.31, 0.31, 0.012, tint, { pitch });
  if (random() < 0.5) put('round', u, y + 0.155, w + 0.008, 0.17 + random() * 0.08, 0.006, 0.17 + random() * 0.08, mark, { pitch: pitch + Math.PI / 2 });
  else put('joinery', u, y + 0.1 + random() * 0.1, w + 0.008, 0.26, 0.05 + random() * 0.06, 0.008, mark, { pitch });
}

export function shelfWall(put: FittingPut, floor: number, width: number, shelving: Shelving): void {
  const { height, depth, rows, tint, seed } = shelving, random = mulberry32(seed);
  const bays = Math.max(1, Math.round(width / FIT.bay)), each = width / bays, gap = (height - FIT.plinth - 0.06) / rows;
  put('joinery', 0, floor + height / 2, 0.012, width, height, 0.02, tint);
  put('joinery', 0, floor + FIT.plinth / 2, depth / 2 - 0.02, width - 0.02, FIT.plinth, depth - 0.05, tint);
  put('joinery', 0, floor + height, depth / 2 + 0.01, width + 0.06, 0.055, depth + 0.04, tint);
  for (let bay = 0; bay <= bays; bay++) put('joinery', -width / 2 + each * bay, floor + height / 2, depth / 2, 0.036, height, depth, tint);
  for (let row = 0; row < rows; row++) {
    const y = floor + FIT.plinth + gap * row;
    put('joinery', 0, y + FIT.board / 2, depth / 2, width - 0.03, FIT.board + 0.006, depth - 0.012, tint);
    for (let bay = 0; bay < bays; bay++) {
      stockBay(put, -width / 2 + each * (bay + 0.5), y + FIT.board + 0.004, each - 0.06, gap - FIT.board, shelving, random);
    }
  }
}

export function gondola(put: FittingPut, floor: number, width: number, shelving: Shelving): void {
  for (const side of [0, 1]) shelfWall(turned(put, 0, 0, side * Math.PI), floor, width, { ...shelving, seed: shelving.seed + side * 17 });
}

export function register(put: FittingPut, u: number, y: number, w: number): void {
  put('joinery', u, y + 0.04, w, 0.34, 0.08, 0.32, FIT.iron);
  put('metal', u, y + 0.13, w + 0.03, 0.05, 0.12, 0.05, FIT.iron);
  put('joinery', u, y + 0.27, w + 0.02, 0.34, 0.23, 0.03, FIT.iron, { pitch: 0.2 });
  put('lamps', u, y + 0.274, w + 0.002, 0.3, 0.19, 0.012, FIT.screen, { pitch: 0.2 });
  put('joinery', u - 0.27, y + 0.05, w + 0.12, 0.09, 0.03, 0.16, FIT.iron, { pitch: 0.4 });
}

export function counter(put: FittingPut, floor: number, width: number, depth: number, tint: number, top: number = FIT.marble): void {
  const panels = Math.max(1, Math.round(width / FIT.panel)), each = width / panels;
  put('joinery', 0, floor + 0.05, 0, width - 0.08, 0.1, depth - 0.1, FIT.iron);
  put('joinery', 0, floor + 0.5, 0, width, 0.8, depth - 0.03, tint);
  for (let i = 0; i < panels; i++) put('joinery', -width / 2 + each * (i + 0.5), floor + 0.5, depth / 2, each - 0.05, 0.7, 0.03, tint);
  put('joinery', 0, floor + FIT.counter, 0, width + 0.08, 0.045, depth + 0.08, top);
}

export function tillCounter(put: FittingPut, floor: number, width: number, tint: number, top: number = FIT.marble): void {
  counter(put, floor, width, 0.62, tint, top);
  register(put, width * 0.2, floor + FIT.counter + 0.022, -0.02);
  put('goods', -width * 0.26, floor + FIT.counter + 0.11, 0.1, Math.min(0.42, width * 0.28), 0.17, 0.16, FIT.oak);
}

export function displayCase(put: FittingPut, floor: number, width: number, depth: number, tint: number): readonly number[] {
  const glass = FIT.caseTop - FIT.caseFoot, middle = floor + FIT.caseFoot + glass / 2;
  put('joinery', 0, floor + 0.04, 0, width - 0.06, 0.08, depth - 0.1, FIT.iron);
  put('joinery', 0, floor + 0.08 + (FIT.caseFoot - 0.08) / 2, 0, width, FIT.caseFoot - 0.08, depth, tint);
  put('joinery', 0, middle, -depth / 2 + 0.02, width, glass, 0.024, FIT.walnut);
  put('joinery', 0, floor + FIT.caseTop, 0, width + 0.03, 0.03, depth + 0.03, FIT.marble);
  put('lamps', 0, floor + FIT.caseTop - 0.03, depth * 0.2, width - 0.12, 0.012, 0.03, FIT.lamp);
  put('glass', 0, middle, depth / 2 - 0.012, width - 0.03, glass - 0.03, 0.012, FIT.glass);
  const shelves = [floor + FIT.caseFoot + 0.012, floor + FIT.caseFoot + glass * 0.36, floor + FIT.caseFoot + glass * 0.68];
  for (const [i, y] of shelves.entries()) put('metal', 0, y, 0.01 - i * 0.05, width - 0.05, 0.012, depth - 0.07 - i * 0.12, FIT.steel);
  for (const side of [-1, 1]) {
    put('glass', side * (width / 2 - 0.012), middle, 0, 0.012, glass - 0.03, depth - 0.04, FIT.glass);
    for (const end of [-1, 1]) put('metal', side * (width / 2 - 0.012), middle, end * (depth / 2 - 0.012), 0.024, glass, 0.024, FIT.brass);
  }
  return shelves.map((y) => y + 0.008);
}

export function backBar(put: FittingPut, floor: number, width: number, tint: number, colors: readonly number[], seed: number): void {
  cabinet(put, { u: 0, w: 0.24, floor, facing: 1 }, width, 0.46, 0.88, tint);
  put('joinery', 0, floor + 0.9, 0.25, width + 0.04, 0.04, 0.5, FIT.marble);
  const random = mulberry32(seed), shelf = Math.min(width * 0.44, 3.2);
  for (const side of [-1, 1]) {
    const u = side * (width - shelf) / 2;
    for (const y of [1.42, 1.82]) {
      put('joinery', u, floor + y, 0.15, shelf, 0.034, 0.26, FIT.oak);
      for (const end of [-0.42, 0.42]) put('metal', u + shelf * end, floor + y - 0.07, 0.1, 0.018, 0.12, 0.16, FIT.iron);
      stockBay(turned(put, 0, 0), u, floor + y + 0.018, shelf - 0.1, 0.3, { height: 0, depth: 0.24, rows: 1, tint, stock: 'jars', colors, seed }, random);
    }
  }
}

export function menuBoard(put: FittingPut, y: number, width: number, seed: number): void {
  const random = mulberry32(seed), columns = Math.max(1, Math.round(width / 0.9)), each = width / columns;
  put('joinery', 0, y, 0.025, width + 0.08, 0.84, 0.04, FIT.oak);
  put('matte', 0, y, 0.048, width, 0.76, 0.012, FIT.slate);
  for (let column = 0; column < columns; column++) {
    const u = -width / 2 + each * (column + 0.5);
    put('matte', u, y + 0.28, 0.056, each * 0.5, 0.045, 0.006, FIT.brass);
    for (let line = 0; line < 5; line++) {
      const long = each * (0.34 + random() * 0.2), at = y + 0.17 - line * 0.1;
      put('matte', u - each * 0.4 + long / 2, at, 0.056, long, 0.02, 0.006, FIT.chalk);
      put('matte', u + each * 0.34, at, 0.056, each * 0.1, 0.02, 0.006, FIT.chalk);
    }
  }
}

export function pendant(put: FittingPut, ceiling: number, drop: number, tint: number): void {
  put('round', 0, ceiling - 0.02, 0, 0.12, 0.04, 0.12, FIT.iron);
  put('round', 0, ceiling - drop / 2, 0, 0.014, drop, 0.014, FIT.iron);
  put('round', 0, ceiling - drop + 0.02, 0, 0.055, 0.09, 0.055, FIT.iron);
  for (const [i, size] of FIT.shade.entries()) put('round', 0, ceiling - drop - 0.03 - i * 0.021, 0, size, 0.022, size, tint);
  put('lamps', 0, ceiling - drop - 0.168, 0, 0.2, 0.016, 0.2, FIT.lamp);
}

export function roundTable(put: FittingPut, floor: number, size: number, tint: number): void {
  put('round', 0, floor + FIT.tableTop, 0, size, 0.035, size, tint);
  put('round', 0, floor + FIT.tableTop - 0.03, 0, size * 0.5, 0.025, size * 0.5, FIT.iron);
  put('round', 0, floor + 0.37, 0, 0.055, 0.7, 0.055, FIT.iron);
  put('round', 0, floor + 0.018, 0, size * 0.62, 0.036, size * 0.62, FIT.iron);
}

export function cup(put: FittingPut, u: number, y: number, w: number): void {
  put('round', u, y + 0.006, w, 0.14, 0.012, 0.14, FIT.cream);
  put('round', u, y + 0.045, w, 0.075, 0.07, 0.075, FIT.cream);
  put('round', u, y + 0.081, w, 0.062, 0.004, 0.062, FIT.walnut);
}

export function bistroSet(put: FittingPut, floor: number, tint: number, cushion: number): void {
  roundTable(put, floor, 0.7, tint);
  for (const side of [-1, 1]) {
    chair(turned(put, side * 0.62, 0, -side * Math.PI / 2), { u: 0, w: 0, floor, facing: 1 }, FIT.walnut, cushion);
    cup(put, side * 0.17, floor + FIT.tableTop + 0.018, side * 0.07);
  }
  put('round', 0.02, floor + FIT.tableTop + 0.07, -0.18, 0.07, 0.11, 0.07, FIT.glass);
  put('ball', 0.02, floor + FIT.tableTop + 0.19, -0.18, 0.12, 0.14, 0.12, pickFrom(FIT.paints, cushion));
}

export function displayTable(put: FittingPut, floor: number, width: number, depth: number, tint: number): number {
  put('joinery', 0, floor + 0.76, 0, width, 0.05, depth, tint);
  put('joinery', 0, floor + 0.24, 0, width - 0.12, 0.034, depth - 0.12, tint);
  for (const u of [-1, 1]) for (const w of [-1, 1]) put('joinery', u * (width / 2 - 0.06), floor + 0.37, w * (depth / 2 - 0.06), 0.06, 0.74, 0.06, tint);
  return floor + 0.785;
}

export function artwork(put: FittingPut, y: number, width: number, height: number, seed: number): void {
  const random = mulberry32(seed), ground = random() < 0.5 ? FIT.canvas : pickFrom(FIT.paints, random() * FIT.paints.length);
  put('joinery', 0, y, 0.02, width, height, 0.036, FIT.walnut);
  put('matte', 0, y, 0.036, width - 0.07, height - 0.07, 0.012, ground);
  const inner = width - 0.12, tall = height - 0.12;
  for (let i = 0; i < 4; i++) {
    const w = inner * (0.22 + random() * 0.42), h = tall * (0.1 + random() * 0.38), tint = pickFrom(FIT.paints, random() * FIT.paints.length);
    const u = (random() - 0.5) * (inner - w), v = y + (random() - 0.5) * (tall - h), lift = 0.044 + i * 0.002;
    if (i % 2) put('round', u, v, lift, Math.min(w, h * 1.6), 0.006, Math.min(w, h * 1.6), tint, { pitch: Math.PI / 2 });
    else put('matte', u, v, lift, w, h, 0.006, tint);
  }
}

export function clothesRail(put: FittingPut, floor: number, width: number, colors: readonly number[], seed: number): void {
  const random = mulberry32(seed), count = Math.floor((width - 0.2) / 0.085), top = floor + 1.52;
  put('round', 0, top, 0, 0.032, width, 0.032, FIT.brass, { yaw: Math.PI / 2, pitch: Math.PI / 2 });
  for (const side of [-1, 1]) {
    put('round', side * (width / 2 - 0.03), floor + 0.77, 0, 0.032, 1.5, 0.032, FIT.brass);
    put('joinery', side * (width / 2 - 0.03), floor + 0.02, 0, 0.05, 0.035, 0.46, FIT.iron);
  }
  let tint = pickFrom(colors, random() * colors.length);
  for (let i = 0; i < count; i++) {
    if (i % 4 === 0) tint = pickFrom(colors, random() * colors.length);
    const u = -width / 2 + 0.12 + i * 0.085, long = 0.66 + random() * 0.24, yaw = (random() - 0.5) * 0.14;
    put('fabric', u, top - 0.09 - long / 2, 0, 0.05, long, 0.36, tint, { yaw });
    put('fabric', u, top - 0.2, 0, 0.052, 0.24, 0.46, tint, { yaw });
    put('metal', u, top - 0.035, 0, 0.01, 0.09, 0.012, FIT.steel);
  }
}

export function plinth(put: FittingPut, floor: number, size: number, height: number, tint: number): void {
  put('joinery', 0, floor + height / 2, 0, size, height, size, tint);
}

export function basket(put: FittingPut, floor: number, width: number, depth: number, height: number): void {
  put('joinery', 0, floor + height / 2, 0, width, height, depth, FIT.oak);
  put('joinery', 0, floor + height, 0, width + 0.03, 0.035, depth + 0.03, PIECE.oak);
  put('matte', 0, floor + height + 0.012, 0, width - 0.05, 0.016, depth - 0.05, FIT.walnut);
}
