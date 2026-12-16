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
  glass: 0x9ec0c7,
  neonPink: 0xff78b8,
  neonCyan: 0x5ce8ff,
  neonGreen: 0x52f09c,
  lampWarm: 0xffe4b8,
  plantLeaf: 0x3f6e49,
  plantPot: 0x946a4d,
  surfBoards: [0xe85d44, 0x2f9eb3, 0xf2c14e, 0x42a877, 0xd96b96],
  books: [0x9e3b33, 0x2f5f7a, 0x4b7752, 0xc9963a, 0x6b4c7a],
  flowers: [0xe65c73, 0xf0be43, 0x8f66b8, 0xf08c4b, 0x4f8a5b],
  clothes: [0xd9cec0, 0x34495e, 0xb85c4f, 0x5c7a67, 0xd4a373],
  gelato: [0xf7b2c4, 0x9fe0c0, 0xf6e29c, 0x8d5b44, 0xd0a8e6],
  art: [0xd95f43, 0x2b6d8a, 0xe8b948, 0x3e4b52],
  paintCans: [0xd94b3d, 0x2f75b5, 0xf0b83a, 0x3b8a58, 0xebe6dc],
} as const;

function emitRegister(put: ShopKitPut, u: number, topY: number, v: number): void {
  put('metal', u, topY + 0.08, v, 0.36, 0.14, 0.3, DETAIL.darkMetal);
  put('metal', u, topY + 0.24, v - 0.05, 0.3, 0.22, 0.05, DETAIL.darkMetal);
  put('lamps', u, topY + 0.24, v - 0.02, 0.24, 0.16, 0.03, DETAIL.neonCyan);
}

function emitBistroSet(put: ShopKitPut, u: number, floorY: number, v: number): void {
  put('matte', u, floorY + 0.74, v, 0.76, 0.05, 0.76, DETAIL.woodLight);
  put('metal', u, floorY + 0.37, v, 0.08, 0.72, 0.08, DETAIL.darkMetal);
  put('metal', u, floorY + 0.04, v, 0.42, 0.05, 0.42, DETAIL.darkMetal);
  for (const side of [-1, 1]) {
    put('matte', u + side * 0.56, floorY + 0.44, v, 0.36, 0.05, 0.36, DETAIL.woodWarm);
    put('metal', u + side * 0.7, floorY + 0.66, v, 0.05, 0.46, 0.34, DETAIL.darkMetal);
  }
}

export function furnishShopDetails(room: ShopRoom, put: ShopKitPut, innerW: number, backV: number): void {
  const { unit, uMin, uMax, depth, height, floorY } = room;
  const uMid = (uMin + uMax) * 0.5;
  const span = Math.min(innerW - 1.0, Math.max(1.3, innerW * 0.64));
  const type = unit.type;

  if (type === 'bakery' || type === 'cafe' || type === 'deli' || type === 'icecream') {
    if (depth > 3.6) {
      const counterV = backV + 1.32;
      const baseColor = type === 'icecream' ? 0xf2c6d4 : type === 'deli' ? 0x2c5c40 : type === 'cafe' ? DETAIL.woodDark : DETAIL.woodWarm;
      put('matte', uMid, floorY + 0.46, counterV, span, 0.92, 0.78, baseColor);
      put('matte', uMid, floorY + 0.95, counterV, span + 0.08, 0.07, 0.86, DETAIL.marble);
      put('glass', uMid - span * 0.1, floorY + 1.18, counterV + 0.14, span * 0.64, 0.38, 0.42, DETAIL.glass);
      emitRegister(put, uMid + span * 0.34, floorY + 0.99, counterV);
      for (const pu of [-span * 0.28, span * 0.28]) {
        put('metal', uMid + pu, height - 0.55, counterV, 0.03, 0.85, 0.03, DETAIL.darkMetal);
        put('metal', uMid + pu, height - 0.98, counterV, 0.28, 0.16, 0.28, type === 'icecream' ? 0xf5c8d8 : DETAIL.brass);
        put('lamps', uMid + pu, height - 1.07, counterV, 0.16, 0.06, 0.16, DETAIL.lampWarm);
      }
      if (type === 'icecream') {
        const tubs = Math.max(3, Math.min(6, Math.floor(span * 1.4)));
        for (let i = 0; i < tubs; i++) {
          const tu = uMid - span * 0.1 + ((i + 0.5) / tubs - 0.5) * span * 0.56;
          put('matte', tu, floorY + 1.06, counterV + 0.14, 0.24, 0.14, 0.28, DETAIL.gelato[i % DETAIL.gelato.length] ?? 0xf7b2c4);
        }
        put('lamps', uMid, floorY + 2.25, backV + 0.12, Math.min(span * 0.75, 2.2), 0.12, 0.04, DETAIL.neonPink);
      } else if (type === 'cafe') {
        put('metal', uMid - span * 0.28, floorY + 1.24, counterV - 0.1, 0.62, 0.48, 0.42, DETAIL.steel);
        put('metal', uMid + span * 0.08, floorY + 1.14, counterV - 0.12, 0.24, 0.28, 0.24, DETAIL.darkMetal);
      } else if (type === 'bakery') {
        put('matte', uMid - span * 0.1, floorY + 1.08, counterV + 0.14, span * 0.56, 0.14, 0.3, 0xc98c4b);
        put('metal', uMid - span * 0.25, floorY + 1.24, backV + 0.26, 0.92, 0.68, 0.4, DETAIL.darkMetal);
      } else {
        put('matte', uMid - span * 0.1, floorY + 1.08, counterV + 0.14, span * 0.56, 0.14, 0.3, 0xd6b872);
      }
      if (depth > 4.6 && innerW > 4.2) {
        emitBistroSet(put, uMax - 1.05, floorY, -depth * 0.34);
      }
    }
    put('matte', uMid, floorY + 1.98, backV + 0.14, Math.min(span, 2.8), 0.72, 0.08, 0x262928);
    put('matte', uMid, floorY + 0.45, backV + 0.26, span, 0.9, 0.42, DETAIL.woodDark);
    return;
  }

  if (type === 'laundromat') {
    const count = Math.max(2, Math.min(6, Math.floor((innerW - 0.6) / 0.95)));
    const rowW = count * 0.88;
    for (let i = 0; i < count; i++) {
      const mu = uMid + ((i + 0.5) / count - 0.5) * rowW;
      put('metal', mu, floorY + 0.58, backV + 0.42, 0.78, 1.14, 0.76, 0xd8e0e4);
      put('metal', mu, floorY + 0.62, backV + 0.81, 0.52, 0.52, 0.04, DETAIL.steel);
      put('glass', mu, floorY + 0.62, backV + 0.83, 0.38, 0.38, 0.04, 0x3b5868);
      put('lamps', mu + 0.24, floorY + 1.02, backV + 0.81, 0.08, 0.05, 0.03, i % 2 === 0 ? DETAIL.neonGreen : DETAIL.neonCyan);
    }
    if (depth > 4.2 && innerW > 3.4) {
      put('matte', uMid, floorY + 0.44, -depth * 0.52, Math.min(2.2, innerW * 0.45), 0.84, 0.62, DETAIL.whiteTile);
      put('matte', uMid, floorY + 0.94, -depth * 0.52, 0.48, 0.2, 0.36, 0x5c8ab5);
    }
    put('metal', uMax - 0.36, floorY + 0.9, -depth * 0.45, 0.52, 1.5, 0.72, 0xe8edf0);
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
      const iu = uMid + ((i + 0.5) / items - 0.5) * (innerW - 1.1);
      if (type === 'surf') {
        const col = DETAIL.surfBoards[(i + unit.variant) % DETAIL.surfBoards.length] ?? 0x2f9eb3;
        put('matte', iu, floorY + 1.28, backV + 0.16, 0.46, 1.98, 0.08, col);
        put('matte', iu, floorY + 1.28, backV + 0.21, 0.1, 1.72, 0.03, 0xf4efe6);
        put('matte', iu, floorY + 0.34, backV + 0.24, 0.6, 0.06, 0.28, DETAIL.woodDark);
      } else if (type === 'bikes') {
        put('metal', iu, floorY + 1.22, backV + 0.24, 1.04, 0.56, 0.12, DETAIL.surfBoards[(i + unit.variant) % DETAIL.surfBoards.length] ?? DETAIL.darkMetal);
        put('metal', iu - 0.36, floorY + 0.94, backV + 0.24, 0.48, 0.48, 0.08, DETAIL.darkMetal);
        put('metal', iu + 0.36, floorY + 0.94, backV + 0.24, 0.48, 0.48, 0.08, DETAIL.darkMetal);
        put('metal', iu, floorY + 0.46, backV + 0.24, 0.08, 0.9, 0.28, DETAIL.steel);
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
  put('matte', uMid, floorY + 0.92, backV + 0.28, span, 1.82, 0.5, shelfColor);
  const stockColors = type === 'florist' ? DETAIL.flowers : type === 'boutique' ? DETAIL.clothes : type === 'hardware' ? DETAIL.paintCans : DETAIL.books;
  for (let row = 0; row < 3; row++) {
    const sy = floorY + 0.42 + row * 0.52;
    const stockColor = stockColors[(row + unit.variant) % stockColors.length] ?? 0xc9963a;
    put(type === 'hardware' || type === 'pharmacy' ? 'metal' : 'matte', uMid, sy, backV + 0.48, span * 0.88, 0.28, 0.2, stockColor);
  }
  if (type === 'pharmacy') {
    put('lamps', uMid, floorY + 2.15, backV + 0.14, 0.54, 0.16, 0.04, DETAIL.neonGreen);
    put('lamps', uMid, floorY + 2.15, backV + 0.14, 0.16, 0.54, 0.04, DETAIL.neonGreen);
  } else if (type === 'records') {
    put('lamps', uMid, floorY + 2.1, backV + 0.14, Math.min(span * 0.7, 2.0), 0.1, 0.04, DETAIL.neonPink);
  } else if (type === 'hardware') {
    put('metal', uMin + 0.12, floorY + 1.45, -depth * 0.52, 0.05, 1.3, Math.min(2.2, depth * 0.4), 0x525a60);
  } else if (type === 'florist') {
    for (const side of [-1, 1]) {
      put('matte', uMid + side * (innerW * 0.34), floorY + 0.3, -depth * 0.44, 0.42, 0.44, 0.42, DETAIL.plantPot);
      put('matte', uMid + side * (innerW * 0.34), floorY + 0.72, -depth * 0.44, 0.56, 0.48, 0.56, DETAIL.plantLeaf);
    }
  } else if (type === 'boutique') {
    put('metal', uMax - 0.12, floorY + 1.15, -depth * 0.45, 0.05, 1.78, 0.78, DETAIL.brass);
    put('glass', uMax - 0.15, floorY + 1.15, -depth * 0.45, 0.03, 1.66, 0.66, 0xc8dce2);
  }

  if (innerW > 4.6 && depth > 4.6) {
    const iw = Math.min(2.1, innerW - 2.6);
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
