import { mulberry32 } from '../../../sim/rng.ts';
import { PIECE } from './furniture-pieces.ts';
import { turned, type FittingPut } from './interior-put.ts';
import { FIT } from './shop-fixtures.ts';

export type Food = 'bakery' | 'cafe' | 'deli' | 'icecream';

export const GOODS = {
  crust: [0xd4944e, 0xb86f38, 0xc58443, 0xe0ab66],
  icing: [0xf6e4c8, 0x5b3322, 0xe9a3b2, 0xf5d57a],
  cheese: [0xf0c659, 0xf3e3b0, 0xd98d3a],
  meat: [0xb4584f, 0xd98a7c, 0x8f3b35],
  salad: [0x5c8a52, 0x86a84f, 0xc7503f],
  gelato: [0xf7b2c4, 0x9fe0c0, 0xf6e29c, 0x8d5b44, 0xd0a8e6, 0xf4efe4],
  petals: [0xe65c73, 0xf0be43, 0x8f66b8, 0xf08c4b, 0xf3ede4, 0xc93a4a],
  fruit: [0xc73a2e, 0xe58a27, 0x7fa63c, 0xe9c23f, 0x7a2f45],
  stem: 0x4c7f4f,
  tyre: 0x1f2124,
  enamel: 0xc3ccd1,
  drum: 0x2a3439,
  zinc: 0x8f9a9d,
  handle: 0xc43c2e,
} as const;

const of = (colors: readonly number[], at: number): number => colors[((Math.floor(at) % colors.length) + colors.length) % colors.length] ?? FIT.cream;

function pastry(put: FittingPut, u: number, y: number, w: number, pick: number, turn: number): void {
  if (pick < 0.34) {
    for (const [i, side] of [-1, 0, 1].entries()) put('ball', u + side * 0.045, y + 0.034, w, 0.08, 0.075 - Math.abs(side) * 0.02, 0.1, of(GOODS.crust, i % 2), { yaw: side * 0.5 + turn });
  } else if (pick < 0.62) {
    put('round', u, y + 0.03, w, 0.075, 0.06, 0.075, FIT.cream);
    put('ball', u, y + 0.075, w, 0.1, 0.075, 0.1, of(GOODS.icing, turn * 9));
  } else {
    for (const side of [-0.05, 0.05]) put('ring', u + side, y + 0.022, w + side * 0.5, 0.11, 0.11, 0.42, of(GOODS.icing, turn * 9 + side * 20 + 1), { pitch: Math.PI / 2 });
  }
}

export function loaf(put: FittingPut, u: number, y: number, w: number, turn: number): void {
  put('ball', u, y + 0.055, w, 0.14, 0.12, 0.29, of(GOODS.crust, turn * 11 + 4), { yaw: turn });
}

export function cake(put: FittingPut, u: number, y: number, w: number, tint: number): void {
  put('round', u, y + 0.008, w, 0.26, 0.012, 0.26, FIT.steel);
  put('round', u, y + 0.06, w, 0.21, 0.1, 0.21, tint);
  put('round', u, y + 0.115, w, 0.215, 0.018, 0.215, FIT.cream);
  for (let i = 0; i < 6; i++) put('ball', u + Math.sin(i * Math.PI / 3) * 0.08, y + 0.136, w + Math.cos(i * Math.PI / 3) * 0.08, 0.034, 0.034, 0.034, of(GOODS.petals, 5));
}

export function fillCase(put: FittingPut, food: Food, shelves: readonly number[], width: number, depth: number, seed: number): void {
  const random = mulberry32(seed);
  for (const [level, y] of shelves.entries()) {
    const step = food === 'icecream' && level === 0 ? 0.3 : level === 0 ? 0.3 : 0.2, count = Math.max(2, Math.floor((width - 0.12) / step));
    for (let i = 0; i < count; i++) {
      const u = ((i + 0.5) / count - 0.5) * (width - 0.12), w = 0.02 - level * 0.03, pick = random(), turn = (random() - 0.5) * 0.8;
      if (food === 'icecream' && level < 2) {
        put('metal', u, y + 0.05, w, 0.26, 0.1, depth - 0.24, FIT.steel);
        put('ball', u, y + 0.09, w, 0.24, 0.13, depth - 0.28, of(GOODS.gelato, i + level * 2 + seed));
      } else if (food === 'deli') {
        if (level === 0) {
          put('ball', u, y + 0.07, w, 0.2, 0.14, 0.32, of(GOODS.meat, pick * 3));
          put('metal', u, y + 0.008, w, 0.27, 0.012, 0.42, FIT.steel);
        } else if (level === 1) put('round', u, y + 0.05, w, 0.17, 0.1, 0.17, of(GOODS.cheese, pick * 3));
        else {
          put('round', u, y + 0.03, w, 0.16, 0.06, 0.16, FIT.cream);
          put('ball', u, y + 0.058, w, 0.14, 0.05, 0.14, of(GOODS.salad, pick * 3));
        }
      } else if (level === 0) {
        if (food === 'bakery' && pick < 0.5) loaf(put, u, y, w, turn);
        else cake(put, u, y, w, of(GOODS.icing, pick * 11));
      } else pastry(put, u, y, w, pick, turn);
    }
  }
}

export function espressoMachine(put: FittingPut, u: number, y: number, w: number): void {
  put('joinery', u, y + 0.05, w, 0.78, 0.07, 0.46, FIT.iron);
  put('metal', u, y + 0.27, w - 0.1, 0.76, 0.36, 0.26, FIT.steel);
  put('joinery', u, y + 0.39, w + 0.03, 0.76, 0.13, 0.44, GOODS.enamel);
  put('metal', u, y + 0.47, w - 0.02, 0.72, 0.02, 0.4, FIT.steel);
  for (const side of [-0.2, 0.2]) {
    put('round', u + side, y + 0.3, w + 0.12, 0.09, 0.07, 0.09, FIT.steel);
    put('round', u + side, y + 0.26, w + 0.25, 0.026, 0.2, 0.026, FIT.iron, { pitch: Math.PI / 2 });
    put('round', u + side, y + 0.12, w + 0.12, 0.075, 0.07, 0.075, FIT.cream);
  }
  for (let i = 0; i < 8; i++) put('round', u - 0.28 + (i % 4) * 0.12, y + 0.515 + Math.floor(i / 4) * 0.06, w - 0.05, 0.085, 0.06, 0.085, FIT.cream);
  put('round', u + 0.55, y + 0.14, w, 0.17, 0.28, 0.17, FIT.iron);
  put('round', u + 0.55, y + 0.36, w, 0.15, 0.16, 0.15, FIT.walnut);
}

export function flowerBucket(put: FittingPut, y: number, size: number, tint: number, seed: number): void {
  const random = mulberry32(seed);
  put('round', 0, y + size * 0.5, 0, size, size, size, GOODS.zinc);
  put('ring', 0, y + size, 0, size * 1.08, size * 1.08, size, GOODS.zinc, { pitch: Math.PI / 2 });
  for (let i = 0; i < 5; i++) {
    const yaw = i * 1.257 + random(), pitch = 0.35 + random() * 0.25;
    put('fabric', Math.sin(yaw) * size * 0.34, y + size * 1.4, Math.cos(yaw) * size * 0.34, 0.07, size * 1.1, 0.016, GOODS.stem, { yaw, pitch });
  }
  for (let i = 0; i < 9; i++) {
    const yaw = i * 2.39996, out = size * 0.19 * Math.sqrt(i + 0.3), head = size * (0.3 + random() * 0.1);
    put('ball', Math.sin(yaw) * out, y + size * (2.02 - 0.05 * i) + random() * 0.04, Math.cos(yaw) * out, head, head * 0.8, head, i % 4 === 3 ? FIT.cream : tint);
  }
}

export function fruitCrate(put: FittingPut, y: number, width: number, depth: number, tint: number, seed: number): void {
  const random = mulberry32(seed), size = 0.1, across = Math.floor((width - 0.05) / size), along = Math.floor((depth - 0.05) / size);
  put('joinery', 0, y + 0.03, 0, width, 0.05, depth, FIT.oak);
  for (const side of [-1, 1]) {
    put('joinery', side * width / 2, y + 0.075, 0, 0.018, 0.13, depth, FIT.oak);
    put('joinery', 0, y + 0.075, side * depth / 2, width, 0.13, 0.018, FIT.oak);
  }
  for (let i = 0; i < across; i++) for (let j = 0; j < along; j++) {
    const lift = 0.1 + random() * 0.035;
    put('ball', (i - (across - 1) / 2) * size + (random() - 0.5) * 0.02, y + lift, (j - (along - 1) / 2) * size + (random() - 0.5) * 0.02, size, size * 0.94, size, tint);
  }
}

export function surfboard(put: FittingPut, y: number, length: number, tint: number, stripe: number): void {
  const pitch = -0.07;
  put('ball', 0, y + length / 2, 0, 0.54, length, 0.075, tint, { pitch });
  put('ball', 0, y + length / 2, 0.004, 0.11, length * 0.94, 0.078, stripe, { pitch });
}

const WHEEL = { radius: 0.34, base: 0.52, saddle: 0.94, bars: 1.0 } as const;

export function bicycle(put: FittingPut, y: number, tint: number): void {
  const side = turned(put, 0, 0, Math.PI / 2), hub = y + WHEEL.radius;
  const tube = (fromW: number, fromY: number, toW: number, toY: number, thick: number, color: number): void => {
    const dw = toW - fromW, dy = toY - fromY;
    side('round', 0, (fromY + toY) / 2, (fromW + toW) / 2, thick, Math.hypot(dw, dy), thick, color, { pitch: Math.atan2(dw, dy) });
  };
  for (const end of [-1, 1]) {
    const at = end * WHEEL.base;
    put('ring', at, hub, 0, WHEEL.radius * 2, WHEEL.radius * 2, 0.5, GOODS.tyre);
    put('ring', at, hub, 0, WHEEL.radius * 1.8, WHEEL.radius * 1.8, 0.24, FIT.steel);
    put('round', at, hub, 0, 0.055, 0.09, 0.055, FIT.steel, { pitch: Math.PI / 2 });
    for (let i = 0; i < 4; i++) side('round', 0, hub, at, 0.005, WHEEL.radius * 1.75, 0.005, FIT.steel, { pitch: i * Math.PI / 4 });
  }
  const crank = -0.06, seat = -0.2, head = 0.36;
  tube(-WHEEL.base, hub, crank, hub - 0.05, 0.026, tint);
  tube(-WHEEL.base, hub, seat, y + 0.8, 0.022, tint);
  tube(crank, hub - 0.05, seat, y + WHEEL.saddle - 0.03, 0.034, tint);
  tube(crank, hub - 0.05, head, y + 0.78, 0.042, tint);
  tube(seat, y + 0.8, head, y + 0.86, 0.036, tint);
  tube(WHEEL.base, hub, head - 0.03, y + WHEEL.bars, 0.034, tint);
  put('round', crank, hub - 0.05, 0.03, 0.17, 0.014, 0.17, FIT.iron, { pitch: Math.PI / 2 });
  put('ball', seat - 0.02, y + WHEEL.saddle, 0, 0.27, 0.06, 0.13, GOODS.tyre);
  put('round', head - 0.02, y + WHEEL.bars + 0.02, 0, 0.028, 0.5, 0.028, GOODS.tyre, { pitch: Math.PI / 2 });
}

export function washer(put: FittingPut, y: number, lamp: number): void {
  put('joinery', 0, y + 0.43, 0, 0.66, 0.86, 0.64, GOODS.enamel);
  put('joinery', 0, y + 0.95, -0.03, 0.66, 0.16, 0.58, FIT.iron);
  put('round', 0, y + 0.44, 0.325, 0.46, 0.02, 0.46, FIT.steel, { pitch: Math.PI / 2 });
  put('ring', 0, y + 0.44, 0.34, 0.48, 0.48, 0.5, FIT.steel);
  put('round', 0, y + 0.44, 0.338, 0.36, 0.014, 0.36, GOODS.drum, { pitch: Math.PI / 2 });
  put('joinery', 0.235, y + 0.44, 0.365, 0.035, 0.1, 0.03, FIT.iron);
  put('joinery', -0.17, y + 0.78, 0.322, 0.24, 0.08, 0.02, FIT.steel);
  put('round', 0.18, y + 0.95, 0.27, 0.07, 0.03, 0.07, FIT.steel, { pitch: Math.PI / 2 });
  put('lamps', -0.1, y + 0.96, 0.266, 0.16, 0.05, 0.012, lamp);
}

export function toolBoard(put: FittingPut, y: number, width: number, seed: number): void {
  const random = mulberry32(seed), count = Math.floor(width / 0.24);
  put('joinery', 0, y, 0.015, width, 1.1, 0.024, 0x59636a);
  for (let row = 0; row < 2; row++) for (let i = 0; i < count; i++) {
    const u = ((i + 0.5) / count - 0.5) * width, at = y + 0.27 - row * 0.54, pick = random();
    put('metal', u, at + 0.19, 0.045, 0.014, 0.014, 0.05, FIT.steel);
    if (pick < 0.34) {
      put('round', u, at - 0.03, 0.05, 0.03, 0.34, 0.03, FIT.oak);
      put('metal', u, at + 0.13, 0.05, 0.14, 0.045, 0.04, FIT.steel);
    } else if (pick < 0.67) {
      put('round', u, at - 0.08, 0.05, 0.036, 0.16, 0.036, GOODS.handle);
      put('metal', u, at + 0.07, 0.05, 0.034, 0.2, 0.012, FIT.steel);
      put('ring', u, at + 0.17, 0.05, 0.075, 0.075, 0.16, FIT.steel);
    } else {
      put('metal', u, at + 0.04, 0.046, 0.15, 0.22, 0.008, FIT.steel);
      put('joinery', u, at - 0.12, 0.05, 0.1, 0.13, 0.026, GOODS.handle);
    }
  }
}

export function sculpture(put: FittingPut, y: number, variant: number): void {
  if (variant % 2) {
    put('round', 0, y + 0.04, 0, 0.2, 0.08, 0.2, FIT.iron);
    for (let i = 0; i < 3; i++) put('ring', 0, y + 0.3 + i * 0.06, 0, 0.44 - i * 0.1, 0.44 - i * 0.1, 0.6, FIT.brass, { yaw: i * 0.9 });
    return;
  }
  for (const [i, size] of [0.32, 0.25, 0.18].entries()) put('ball', (i % 2 ? 0.04 : -0.03), y + 0.13 + i * 0.2, 0, size, size * 0.86, size, i % 2 ? PIECE.marble : FIT.slate);
}

export function turntable(put: FittingPut, u: number, y: number, w: number): void {
  put('joinery', u, y + 0.045, w, 0.44, 0.09, 0.36, FIT.walnut);
  put('round', u - 0.05, y + 0.1, w, 0.3, 0.02, 0.3, FIT.iron);
  put('round', u - 0.05, y + 0.112, w, 0.1, 0.006, 0.1, GOODS.handle);
  put('round', u + 0.15, y + 0.12, w - 0.1, 0.045, 0.05, 0.045, FIT.steel);
  put('metal', u + 0.13, y + 0.14, w + 0.02, 0.012, 0.012, 0.22, FIT.steel, { yaw: -0.35 });
}
