import type { ShopRoom } from '../../../sim/world/commercial-interiors.ts';

export type ShopKitBucket = 'matte' | 'metal' | 'glass' | 'lamps';

export type ShopKitPut = (
  bucket: ShopKitBucket,
  u: number,
  y: number,
  v: number,
  w: number,
  h: number,
  d: number,
  color: number,
) => void;

const DETAIL = {
  woodWarm: 0x7c563a,
  woodDark: 0x4b3526,
  woodLight: 0xb79066,
  steel: 0x9aa4ac,
  darkMetal: 0x33383d,
  brass: 0xc2a162,
  marble: 0xe4dfd4,
  whiteTile: 0xdde3e5,
  creamTile: 0xe8dfd1,
  glass: 0xb8d4da,
  neonPink: 0xff78b8,
  neonCyan: 0x5ce8ff,
  neonGreen: 0x52f09c,
  lampWarm: 0xffe4b8,
  plantLeaf: 0x3f6e49,
  plantLeafBright: 0x528858,
  plantPot: 0x946a4d,
  pastry: [0xd4944e, 0xe8b874, 0xb86f38, 0xf2d9b0],
  surfBoards: [0xe85d44, 0x2f9eb3, 0xf2c14e, 0x42a877, 0xd96b96],
  books: [0x9e3b33, 0x2f5f7a, 0x4b7752, 0xc9963a, 0x6b4c7a],
  flowers: [0xe65c73, 0xf0be43, 0x8f66b8, 0xf08c4b, 0x4f8a5b],
  clothes: [0xd9cec0, 0x34495e, 0xb85c4f, 0x5c7a67, 0xd4a373],
  gelato: [0xf7b2c4, 0x9fe0c0, 0xf6e29c, 0x8d5b44, 0xd0a8e6],
  art: [0xd95f43, 0x2b6d8a, 0xe8b948, 0x3e4b52, 0x6f9473],
  paintCans: [0xd94b3d, 0x2f75b5, 0xf0b83a, 0x3b8a58, 0xebe6dc],
} as const;

function emitRegister(put: ShopKitPut, u: number, topY: number, v: number): void {
  put('metal', u, topY + 0.08, v, 0.36, 0.14, 0.3, DETAIL.darkMetal);
  put('metal', u, topY + 0.24, v - 0.05, 0.3, 0.22, 0.05, DETAIL.darkMetal);
  put('lamps', u, topY + 0.24, v - 0.02, 0.24, 0.16, 0.03, DETAIL.neonCyan);
}

function emitBistroSet(put: ShopKitPut, u: number, floorY: number, v: number): void {
  put('matte', u, floorY + 0.74, v, 0.78, 0.05, 0.78, DETAIL.woodLight);
  put('metal', u, floorY + 0.38, v, 0.075, 0.68, 0.075, DETAIL.darkMetal);
  put('metal', u, floorY + 0.045, v, 0.42, 0.04, 0.42, DETAIL.darkMetal);
  put('matte', u - 0.14, floorY + 0.805, v + 0.1, 0.07, 0.08, 0.07, 0xf4efe6);
  put('matte', u + 0.15, floorY + 0.82, v - 0.08, 0.11, 0.11, 0.04, DETAIL.woodDark);
  for (const side of [-1, 1]) {
    const cu = u + side * 0.56;
    put('matte', cu, floorY + 0.45, v, 0.38, 0.045, 0.38, DETAIL.woodWarm);
    put('metal', u + side * 0.72, floorY + 0.68, v, 0.045, 0.44, 0.35, DETAIL.darkMetal);
    for (const lu of [-0.14, 0.14]) {
      for (const lv of [-0.14, 0.14]) {
        put('metal', cu + lu, floorY + 0.23, v + lv, 0.032, 0.41, 0.032, DETAIL.darkMetal);
      }
    }
  }
}

function emitPottedPlant(put: ShopKitPut, u: number, floorY: number, v: number): void {
  put('matte', u, floorY + 0.22, v, 0.36, 0.38, 0.36, DETAIL.plantPot);
  put('matte', u, floorY + 0.42, v, 0.32, 0.04, 0.32, DETAIL.woodDark);
  put('matte', u, floorY + 0.66, v, 0.52, 0.44, 0.52, DETAIL.plantLeaf);
  put('matte', u + 0.06, floorY + 0.94, v - 0.04, 0.36, 0.32, 0.36, DETAIL.plantLeafBright);
}

function emitSideWallArt(put: ShopKitPut, u: number, floorY: number, v: number, inwardSign: -1 | 1, artColor: number): void {
  put('matte', u, floorY + 1.62, v, 0.04, 0.76, 0.96, DETAIL.woodDark);
  put('matte', u + inwardSign * 0.025, floorY + 1.62, v, 0.025, 0.62, 0.82, artColor);
}

function emitWallShelves(put: ShopKitPut, uMid: number, floorY: number, backV: number, span: number, colors: readonly number[], seed: number): void {
  const shelfW = Math.min(span * 0.92, 3.0);
  if (shelfW < 0.8) return;
  for (let row = 0; row < 2; row++) {
    const sy = floorY + 1.32 + row * 0.42;
    put('matte', uMid, sy, backV + 0.19, shelfW, 0.045, 0.24, DETAIL.woodWarm);
    const count = Math.max(3, Math.min(6, Math.floor(shelfW / 0.45)));
    for (let i = 0; i < count; i++) {
      const iu = uMid + ((i + 0.5) / count - 0.5) * (shelfW - 0.24);
      const col = colors[(i + row * 2 + seed) % colors.length] ?? DETAIL.woodLight;
      put('matte', iu, sy + 0.12, backV + 0.19, 0.22, 0.19, 0.16, col);
    }
  }
}

function emitPastryShowcase(put: ShopKitPut, u: number, topY: number, v: number, width: number, depth: number): void {
  const h = 0.26;
  put('glass', u, topY + h * 0.5, v + depth * 0.48, width, h, 0.02, DETAIL.glass);
  put('glass', u, topY + h, v, width, 0.02, depth, DETAIL.glass);
  for (const su of [-width * 0.49, width * 0.49]) {
    put('metal', u + su, topY + h * 0.5, v + depth * 0.48, 0.026, h, 0.026, DETAIL.brass);
    put('metal', u + su, topY + h * 0.5, v - depth * 0.48, 0.026, h, 0.026, DETAIL.brass);
  }
}

function emitFoodInterior(room: ShopRoom, put: ShopKitPut, innerW: number, backV: number, span: number): void {
  const { unit, uMin, uMax, depth, height, floorY } = room;
  const uMid = (uMin + uMax) * 0.5;
  const type = unit.type;
  const baseColor = type === 'icecream' ? 0xf2c6d4 : type === 'deli' ? 0x2c5c40 : type === 'cafe' ? DETAIL.woodDark : DETAIL.woodWarm;
  const compact = depth <= 3.6;
  const counterD = compact ? Math.min(0.46, Math.max(0.26, depth - 0.85)) : 0.78;
  const counterV = compact ? backV + counterD * 0.5 + 0.06 : backV + 1.05;
  const counterW = compact ? Math.min(innerW - 0.5, Math.max(1.0, innerW * 0.72)) : span;

  if (counterD >= 0.26 && counterW >= 0.8) {
    put('matte', uMid, floorY + 0.46, counterV, counterW, 0.92, counterD, baseColor);
    put('matte', uMid, floorY + 0.95, counterV, counterW + 0.06, 0.06, counterD + 0.06, DETAIL.marble);
    emitRegister(put, uMid + counterW * 0.32, floorY + 0.98, counterV);
    if (!compact) {
      const caseW = counterW * 0.58;
      emitPastryShowcase(put, uMid - counterW * 0.12, floorY + 0.98, counterV + 0.08, caseW, 0.36);
      const trays = Math.max(3, Math.min(6, Math.floor(caseW * 1.8)));
      for (let i = 0; i < trays; i++) {
        const tu = uMid - counterW * 0.12 + ((i + 0.5) / trays - 0.5) * (caseW - 0.18);
        const col = type === 'icecream'
          ? DETAIL.gelato[i % DETAIL.gelato.length] ?? 0xf7b2c4
          : type === 'bakery'
            ? DETAIL.pastry[i % DETAIL.pastry.length] ?? 0xd4944e
            : type === 'deli'
              ? (i % 2 === 0 ? 0xd6b872 : 0x5c8a52)
              : DETAIL.pastry[i % DETAIL.pastry.length] ?? 0xd4944e;
        put('matte', tu, floorY + 1.04, counterV + 0.08, 0.22, 0.11, 0.24, col);
      }
      for (const pu of [-counterW * 0.26, counterW * 0.26]) {
        put('metal', uMid + pu, height - 0.56, counterV, 0.026, 0.84, 0.026, DETAIL.darkMetal);
        put('metal', uMid + pu, height - 0.98, counterV, 0.26, 0.14, 0.26, type === 'icecream' ? 0xf5c8d8 : DETAIL.brass);
        put('lamps', uMid + pu, height - 1.06, counterV, 0.14, 0.05, 0.14, DETAIL.lampWarm);
      }
    }
    if (type === 'cafe') {
      put('metal', uMid - counterW * 0.26, floorY + 1.2, compact ? counterV : backV + 0.26, 0.56, 0.44, 0.36, DETAIL.steel);
      put('metal', uMid + counterW * 0.04, floorY + 1.12, compact ? counterV : backV + 0.26, 0.22, 0.26, 0.22, DETAIL.darkMetal);
    } else if (type === 'bakery' && !compact) {
      put('metal', uMid - counterW * 0.22, floorY + 1.24, backV + 0.24, 0.92, 0.64, 0.36, DETAIL.darkMetal);
    }
  }

  const backW = Math.min(innerW - 0.3, Math.max(1.2, span));
  put('matte', uMid, floorY + 1.38, backV + 0.05, backW, 0.82, 0.03, type === 'icecream' ? 0xf5e2e8 : DETAIL.creamTile);
  put('matte', uMid, floorY + 2.12, backV + 0.1, Math.min(backW, 2.7), 0.68, 0.06, 0x242826);
  put('metal', uMid, floorY + 2.12, backV + 0.08, Math.min(backW, 2.7) + 0.08, 0.74, 0.04, DETAIL.brass);
  if (type === 'icecream') {
    put('lamps', uMid, floorY + 2.56, backV + 0.11, Math.min(backW * 0.7, 2.1), 0.1, 0.035, DETAIL.neonPink);
  }
  if (!compact) {
    put('matte', uMid, floorY + 0.45, backV + 0.22, backW, 0.88, 0.38, DETAIL.woodDark);
    put('matte', uMid, floorY + 0.91, backV + 0.22, backW + 0.04, 0.045, 0.42, DETAIL.marble);
    emitWallShelves(put, uMid, floorY, backV, backW, type === 'icecream' ? DETAIL.gelato : DETAIL.pastry, unit.variant);
  }

  if (depth > 4.2 && innerW > 3.8) {
    const rightU = uMax - 1.05;
    const leftU = uMin + 1.05;
    const seatV = -depth * 0.36;
    if (Math.abs(rightU - room.doorU) > room.doorWidth * 0.5 + 0.9) {
      emitBistroSet(put, rightU, floorY, seatV);
    } else if (Math.abs(leftU - room.doorU) > room.doorWidth * 0.5 + 0.9) {
      emitBistroSet(put, leftU, floorY, seatV);
    }
    if (innerW > 7.6 && Math.abs(leftU - room.doorU) > room.doorWidth * 0.5 + 0.9 && Math.abs(rightU - room.doorU) > room.doorWidth * 0.5 + 0.9) {
      emitBistroSet(put, leftU, floorY, seatV);
    }
  }
}

export function furnishShopDetails(room: ShopRoom, put: ShopKitPut, innerW: number, backV: number): void {
  const { unit, uMin, uMax, depth, height, floorY } = room;
  const uMid = (uMin + uMax) * 0.5;
  const span = Math.min(innerW - 0.6, Math.max(1.0, innerW * 0.66));
  const type = unit.type;

  if (depth > 2.2) {
    const artV = -depth * 0.52;
    const artA = DETAIL.art[unit.variant % DETAIL.art.length] ?? 0x2b6d8a;
    const artB = DETAIL.art[(unit.variant + 2) % DETAIL.art.length] ?? 0xd95f43;
    emitSideWallArt(put, uMin + 0.09, floorY, artV, 1, artA);
    emitSideWallArt(put, uMax - 0.09, floorY, artV, -1, artB);
  }
  if (depth > 2.6 && innerW > 3.0) {
    const cornerU = room.doorU > uMid ? uMin + 0.42 : uMax - 0.42;
    if (Math.abs(cornerU - room.doorU) > room.doorWidth * 0.5 + 0.45) {
      emitPottedPlant(put, cornerU, floorY, -0.82);
    }
  }

  if (type === 'bakery' || type === 'cafe' || type === 'deli' || type === 'icecream') {
    emitFoodInterior(room, put, innerW, backV, span);
    return;
  }

  if (type === 'laundromat') {
    const count = Math.max(2, Math.min(6, Math.floor((innerW - 0.5) / 0.95)));
    const rowW = count * 0.86;
    const machineD = depth < 2.2 ? 0.48 : 0.72;
    const machineV = backV + machineD * 0.5 + 0.06;
    for (let i = 0; i < count; i++) {
      const mu = uMid + ((i + 0.5) / count - 0.5) * rowW;
      put('metal', mu, floorY + 0.58, machineV, 0.76, 1.12, machineD, 0xd8e0e4);
      put('metal', mu, floorY + 0.62, machineV + machineD * 0.5 + 0.02, 0.5, 0.5, 0.04, DETAIL.steel);
      put('glass', mu, floorY + 0.62, machineV + machineD * 0.5 + 0.045, 0.36, 0.36, 0.025, 0x3b5868);
      put('lamps', mu + 0.24, floorY + 1.02, machineV + machineD * 0.5 + 0.02, 0.08, 0.05, 0.03, i % 2 === 0 ? DETAIL.neonGreen : DETAIL.neonCyan);
    }
    if (depth > 4.2 && innerW > 3.4) {
      put('matte', uMid, floorY + 0.44, -depth * 0.52, Math.min(2.2, innerW * 0.45), 0.84, 0.62, DETAIL.whiteTile);
      put('matte', uMid, floorY + 0.94, -depth * 0.52, 0.48, 0.2, 0.36, 0x5c8ab5);
    }
    if (depth > 2.8) put('metal', uMax - 0.36, floorY + 0.9, -depth * 0.48, 0.52, 1.5, 0.68, 0xe8edf0);
    return;
  }

  if (type === 'surf' || type === 'bikes' || type === 'gallery') {
    if (depth > 3.6) {
      const cw = Math.min(span * 0.75, 2.4);
      put('matte', uMid, floorY + 0.46, backV + 0.92, cw, 0.92, 0.64, type === 'gallery' ? 0xf2f1ed : DETAIL.woodWarm);
      put('matte', uMid, floorY + 0.94, backV + 0.92, cw + 0.06, 0.05, 0.7, DETAIL.marble);
      if (type !== 'gallery') emitRegister(put, uMid + cw * 0.26, floorY + 0.97, backV + 0.92);
    }
    const items = Math.max(2, Math.min(5, Math.floor(innerW / 1.3)));
    for (let i = 0; i < items; i++) {
      const iu = uMid + ((i + 0.5) / items - 0.5) * Math.max(1.0, innerW - 1.0);
      if (type === 'surf') {
        const col = DETAIL.surfBoards[(i + unit.variant) % DETAIL.surfBoards.length] ?? 0x2f9eb3;
        put('matte', iu, floorY + 1.28, backV + 0.16, 0.46, 1.98, 0.08, col);
        put('matte', iu, floorY + 1.28, backV + 0.21, 0.1, 1.72, 0.03, 0xf4efe6);
        put('matte', iu, floorY + 0.34, backV + 0.24, 0.6, 0.06, 0.28, DETAIL.woodDark);
      } else if (type === 'bikes') {
        put('metal', iu, floorY + 1.22, backV + 0.22, 1.02, 0.54, 0.12, DETAIL.surfBoards[(i + unit.variant) % DETAIL.surfBoards.length] ?? DETAIL.darkMetal);
        put('metal', iu - 0.36, floorY + 0.94, backV + 0.22, 0.46, 0.46, 0.08, DETAIL.darkMetal);
        put('metal', iu + 0.36, floorY + 0.94, backV + 0.22, 0.46, 0.46, 0.08, DETAIL.darkMetal);
        put('metal', iu, floorY + 0.46, backV + 0.22, 0.08, 0.88, 0.26, DETAIL.steel);
      } else {
        put('matte', iu, floorY + 1.56, backV + 0.12, 0.98, 0.98, 0.07, DETAIL.darkMetal);
        put('matte', iu, floorY + 1.56, backV + 0.16, 0.84, 0.84, 0.04, DETAIL.art[(i + unit.variant) % DETAIL.art.length] ?? 0x2b6d8a);
        put('lamps', iu, height - 0.32, backV + 0.55, 0.22, 0.08, 0.14, DETAIL.lampWarm);
      }
    }
    if (type === 'gallery' && depth > 4.4) {
      put('matte', uMid, floorY + 0.52, -depth * 0.45, 0.72, 1.02, 0.72, 0xf2f0ea);
      put('metal', uMid, floorY + 1.26, -depth * 0.45, 0.36, 0.44, 0.36, DETAIL.brass);
    }
    return;
  }

  const shelfColor = type === 'books' ? DETAIL.woodDark : type === 'pharmacy' ? 0xeef3f0 : type === 'hardware' ? 0x9b392c : type === 'records' ? 0x2d2a32 : DETAIL.woodWarm;
  const shelfD = depth < 2.2 ? 0.34 : 0.48;
  put('matte', uMid, floorY + 0.92, backV + shelfD * 0.5 + 0.04, span, 1.82, shelfD, shelfColor);
  const stockColors = type === 'florist' ? DETAIL.flowers : type === 'boutique' ? DETAIL.clothes : type === 'hardware' ? DETAIL.paintCans : DETAIL.books;
  for (let row = 0; row < 3; row++) {
    const sy = floorY + 0.42 + row * 0.52;
    const stockColor = stockColors[(row + unit.variant) % stockColors.length] ?? 0xc9963a;
    put(type === 'hardware' || type === 'pharmacy' ? 'metal' : 'matte', uMid, sy, backV + shelfD + 0.01, span * 0.88, 0.28, 0.18, stockColor);
  }
  if (type === 'pharmacy') {
    put('lamps', uMid, floorY + 2.15, backV + 0.14, 0.54, 0.16, 0.04, DETAIL.neonGreen);
    put('lamps', uMid, floorY + 2.15, backV + 0.14, 0.16, 0.54, 0.04, DETAIL.neonGreen);
  } else if (type === 'records') {
    put('lamps', uMid, floorY + 2.1, backV + 0.14, Math.min(span * 0.7, 2.0), 0.1, 0.04, DETAIL.neonPink);
  } else if (type === 'hardware' && depth > 2.4) {
    put('metal', uMin + 0.12, floorY + 1.45, -depth * 0.52, 0.05, 1.3, Math.min(2.2, depth * 0.4), 0x525a60);
  } else if (type === 'florist' && depth > 2.6) {
    for (const side of [-1, 1]) {
      const fu = uMid + side * (innerW * 0.34);
      if (Math.abs(fu - room.doorU) > room.doorWidth * 0.5 + 0.45) {
        emitPottedPlant(put, fu, floorY, -depth * 0.44);
      }
    }
  } else if (type === 'boutique' && depth > 2.4) {
    put('metal', uMax - 0.12, floorY + 1.15, -depth * 0.45, 0.05, 1.78, 0.78, DETAIL.brass);
    put('glass', uMax - 0.15, floorY + 1.15, -depth * 0.45, 0.025, 1.66, 0.66, 0xc8dce2);
  }

  if (innerW > 4.4 && depth > 4.4) {
    const iw = Math.min(2.1, innerW - 2.4);
    const iv = -depth * 0.56;
    if (type === 'boutique') {
      put('metal', uMid, floorY + 1.32, iv, iw, 0.06, 0.06, DETAIL.brass);
      put('metal', uMid - iw * 0.48, floorY + 0.68, iv, 0.05, 1.32, 0.38, DETAIL.brass);
      put('metal', uMid + iw * 0.48, floorY + 0.68, iv, 0.05, 1.32, 0.38, DETAIL.brass);
      put('matte', uMid, floorY + 0.85, iv, iw * 0.82, 0.86, 0.42, DETAIL.clothes[unit.variant % DETAIL.clothes.length] ?? 0x34495e);
    } else if (type === 'records') {
      put('matte', uMid, floorY + 0.52, iv, iw, 0.98, 0.64, DETAIL.woodWarm);
      put('matte', uMid, floorY + 1.06, iv, iw * 0.9, 0.22, 0.54, 0x201e24);
      put('metal', uMid - iw * 0.25, floorY + 1.2, iv, 0.38, 0.08, 0.32, DETAIL.steel);
    } else {
      put('matte', uMid, floorY + 0.62, iv, iw, 1.22, 0.62, shelfColor);
      emitRegister(put, uMid + iw * 0.26, floorY + 1.24, iv);
    }
  }
}
