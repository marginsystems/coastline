import * as THREE from 'three';
import { COMMERCIAL_INTERIOR, type LobbyRoom, type ShopRoom } from '../../../sim/world/commercial-interiors.ts';
import { SHOP_CATALOG, type ShopType } from '../../../sim/world/shop-catalog.ts';
import type { InteriorLampAnchor } from './interior-lights.ts';

export type KitBucket = 'matte' | 'metal' | 'glass' | 'lamps';

export interface KitBox {
  readonly bucket: KitBucket;
  readonly matrix: THREE.Matrix4;
  readonly color: number;
}

interface FrontCut {
  readonly lo: number;
  readonly hi: number;
  readonly bot: number;
  readonly top: number;
}

const KIT_LOOK = {
  ceilingWarm: 0xebe4d6,
  ceilingCool: 0xe6ecf0,
  baseboard: 0xd4ccbe,
  lobbyBaseboard: 0x4b433b,
  lampWarm: 0xffe4b8,
  lampCool: 0xeaf6ff,
  woodWarm: 0x7c563a,
  woodDark: 0x4b3526,
  woodLight: 0xb79066,
  steel: 0x9aa4ac,
  darkMetal: 0x33383d,
  brass: 0xc2a162,
  marble: 0xe4dfd4,
  terracotta: 0x9b664b,
  concrete: 0x7e8280,
  whiteTile: 0xdde3e5,
  glass: 0x9ec0c7,
  surfBoards: [0xe85d44, 0x2f9eb3, 0xf2c14e, 0x42a877, 0xd96b96],
  books: [0x9e3b33, 0x2f5f7a, 0x4b7752, 0xc9963a, 0x6b4c7a],
  flowers: [0xe65c73, 0xf0be43, 0x8f66b8, 0xf08c4b, 0x4f8a5b],
  clothes: [0xd9cec0, 0x34495e, 0xb85c4f, 0x5c7a67, 0xd4a373],
  gelato: [0xf7b2c4, 0x9fe0c0, 0xf6e29c, 0x8d5b44, 0xd0a8e6],
  art: [0xd95f43, 0x2b6d8a, 0xe8b948, 0x3e4b52],
} as const;

const FLOOR_BY_TYPE: Readonly<Record<ShopType, number>> = {
  bakery: KIT_LOOK.terracotta,
  surf: KIT_LOOK.woodLight,
  florist: 0x9c988c,
  books: KIT_LOOK.woodDark,
  pharmacy: KIT_LOOK.whiteTile,
  hardware: KIT_LOOK.concrete,
  boutique: 0xdcd4c6,
  cafe: KIT_LOOK.woodWarm,
  deli: 0xb5a68c,
  bikes: 0x686e70,
  records: 0x3a373c,
  icecream: 0xf2dde2,
  gallery: 0xeae8e3,
  laundromat: 0xd0dde3,
  market: 0xd7d2c4,
};

const COOL_TYPES = new Set<ShopType>(['pharmacy', 'hardware', 'bikes', 'laundromat', 'market', 'gallery']);

const tmpPos = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpScale = new THREE.Vector3();
const upAxis = new THREE.Vector3(0, 1, 0);

function emitLocal(
  out: KitBox[],
  originX: number,
  originZ: number,
  yaw: number,
  u: number,
  y: number,
  v: number,
  w: number,
  h: number,
  d: number,
  bucket: KitBucket,
  color: number,
  lamps?: InteriorLampAnchor[],
  floorY = 0.055,
): void {
  if (w <= 0.02 || h <= 0.02 || d <= 0.02) return;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const wx = originX + u * cos + v * sin;
  const wz = originZ - u * sin + v * cos;
  tmpPos.set(wx, y, wz);
  tmpQuat.setFromAxisAngle(upAxis, yaw);
  tmpScale.set(w, h, d);
  out.push({ bucket, matrix: new THREE.Matrix4().compose(tmpPos, tmpQuat, tmpScale), color });
  if (bucket === 'lamps' && lamps) {
    lamps.push({ x: wx, y, z: wz, floorY, color, intensity: color === KIT_LOOK.lampCool ? 0.95 : 1.05 });
  }
}

function emitFrontWallLiner(
  put: (b: KitBucket, u: number, y: number, v: number, w: number, h: number, d: number, color: number) => void,
  uMin: number,
  uMax: number,
  frontV: number,
  floorY: number,
  height: number,
  cuts: readonly FrontCut[],
  wallColor: number,
  trimColor: number,
): void {
  const sorted = cuts
    .map((c) => ({ lo: Math.max(uMin, c.lo), hi: Math.min(uMax, c.hi), bot: c.bot, top: c.top }))
    .filter((c) => c.hi - c.lo > 0.05)
    .sort((a, b) => a.lo - b.lo);

  const fullH = height - floorY - 0.1;
  let cursor = uMin;

  for (const cut of sorted) {
    if (cut.lo > cursor + 0.05) {
      const span = cut.lo - cursor;
      const mid = (cursor + cut.lo) * 0.5;
      put('matte', mid, floorY + fullH * 0.5, frontV, span, fullH, 0.06, wallColor);
      put('matte', mid, floorY + 0.07, frontV - 0.04, span, 0.12, 0.03, trimColor);
    }
    const opMid = (cut.lo + cut.hi) * 0.5;
    const opSpan = cut.hi - cut.lo;
    if (cut.bot > floorY + 0.06) {
      const kneeH = cut.bot - floorY;
      put('matte', opMid, floorY + kneeH * 0.5, frontV, opSpan, kneeH, 0.06, wallColor);
      put('matte', opMid, floorY + 0.07, frontV - 0.04, opSpan, 0.12, 0.03, trimColor);
    }
    const headerH = height - 0.06 - cut.top;
    if (headerH > 0.05) {
      put('matte', opMid, cut.top + headerH * 0.5, frontV, opSpan, headerH, 0.06, wallColor);
    }
    cursor = Math.max(cursor, cut.hi);
  }

  if (uMax > cursor + 0.05) {
    const span = uMax - cursor;
    const mid = (cursor + uMax) * 0.5;
    put('matte', mid, floorY + fullH * 0.5, frontV, span, fullH, 0.06, wallColor);
    put('matte', mid, floorY + 0.07, frontV - 0.04, span, 0.12, 0.03, trimColor);
  }
}

export function buildShopRoomBoxes(room: ShopRoom, out: KitBox[], lamps?: InteriorLampAnchor[]): void {
  const { unit, x, z, yaw, uMin, uMax, depth, height, floorY } = room;
  const spec = SHOP_CATALOG[unit.type];
  const wallT = COMMERCIAL_INTERIOR.wall;
  const innerW = Math.max(0.6, uMax - uMin - 0.04);
  const innerD = Math.max(0.6, depth - wallT - 0.04);
  const uMid = (uMin + uMax) * 0.5;
  const vMid = -(wallT + depth) * 0.5;
  const backV = -depth + 0.08;
  const frontV = -wallT - 0.03;
  const cool = COOL_TYPES.has(unit.type);
  const wallColor = spec.wall;
  const trimColor = cool ? KIT_LOOK.darkMetal : KIT_LOOK.baseboard;
  const put = (b: KitBucket, u: number, y: number, v: number, w: number, h: number, d: number, color: number): void =>
    emitLocal(out, x, z, yaw, u, y, v, w, h, d, b, color, lamps, floorY);

  put('matte', uMid, floorY + 0.015, vMid, innerW, 0.05, innerD, FLOOR_BY_TYPE[unit.type]);
  put('matte', uMid, height - 0.08, vMid, innerW, 0.08, innerD, cool ? KIT_LOOK.ceilingCool : KIT_LOOK.ceilingWarm);
  put('matte', uMid, (floorY + height) * 0.5, backV, innerW, height - floorY - 0.14, 0.06, wallColor);
  put('matte', uMin + 0.04, (floorY + height) * 0.5, vMid, 0.06, height - floorY - 0.14, innerD, wallColor);
  put('matte', uMax - 0.04, (floorY + height) * 0.5, vMid, 0.06, height - floorY - 0.14, innerD, wallColor);
  put('matte', uMid, floorY + 0.07, backV + 0.04, innerW, 0.12, 0.03, trimColor);
  put('matte', uMin + 0.08, floorY + 0.07, vMid, 0.03, 0.12, innerD, trimColor);
  put('matte', uMax - 0.08, floorY + 0.07, vMid, 0.03, 0.12, innerD, trimColor);

  const frontCuts: FrontCut[] = [];
  for (const bay of unit.bays) {
    if (bay.door) {
      frontCuts.push({ lo: bay.door.u - bay.door.width * 0.5, hi: bay.door.u + bay.door.width * 0.5, bot: floorY, top: room.doorHeight });
    }
    if (bay.vitrine) {
      frontCuts.push({
        lo: bay.vitrine.u - bay.vitrine.width * 0.5,
        hi: bay.vitrine.u + bay.vitrine.width * 0.5,
        bot: unit.sill,
        top: Math.min(unit.head, height - 0.15),
      });
    }
  }
  emitFrontWallLiner(put, uMin + 0.04, uMax - 0.04, frontV, floorY, height, frontCuts, wallColor, trimColor);

  const lampCount = Math.max(1, Math.min(3, Math.round(innerW / 3.4)));
  for (let i = 0; i < lampCount; i++) {
    const lu = uMin + ((i + 0.5) / lampCount) * (uMax - uMin);
    put('lamps', lu, height - 0.17, vMid, cool ? 1.25 : 0.45, 0.07, cool ? 0.24 : 0.45, cool ? KIT_LOOK.lampCool : KIT_LOOK.lampWarm);
  }

  if (depth < 2.55) return;

  const span = Math.min(innerW - 1.0, Math.max(1.3, innerW * 0.64));
  const type = unit.type;

  if (type === 'bakery' || type === 'cafe' || type === 'deli' || type === 'icecream') {
    if (depth > 3.6) {
      const counterV = backV + 1.32;
      const baseColor = type === 'icecream' ? 0xf2c6d4 : type === 'deli' ? 0x2c5c40 : type === 'cafe' ? KIT_LOOK.woodDark : KIT_LOOK.woodWarm;
      put('matte', uMid, floorY + 0.46, counterV, span, 0.92, 0.78, baseColor);
      put('matte', uMid, floorY + 0.95, counterV, span + 0.08, 0.07, 0.86, KIT_LOOK.marble);
      put('glass', uMid, floorY + 1.18, counterV + 0.14, span * 0.76, 0.38, 0.42, KIT_LOOK.glass);
      if (type === 'icecream') {
        const tubs = Math.max(3, Math.min(6, Math.floor(span * 1.4)));
        for (let i = 0; i < tubs; i++) {
          const tu = uMid + ((i + 0.5) / tubs - 0.5) * span * 0.68;
          put('matte', tu, floorY + 1.06, counterV + 0.14, 0.26, 0.14, 0.28, KIT_LOOK.gelato[i % KIT_LOOK.gelato.length] ?? 0xf7b2c4);
        }
      } else if (type === 'cafe') {
        put('metal', uMid - span * 0.22, floorY + 1.22, counterV - 0.08, 0.62, 0.46, 0.42, KIT_LOOK.steel);
      } else {
        put('matte', uMid, floorY + 1.08, counterV + 0.14, span * 0.65, 0.14, 0.3, type === 'bakery' ? 0xc98c4b : 0xd6b872);
      }
    }
    put('matte', uMid, floorY + 1.75, backV + 0.14, Math.min(span, 2.8), 0.78, 0.08, 0x262928);
    put('matte', uMid, floorY + 0.9, backV + 0.26, span, 0.85, 0.42, KIT_LOOK.woodDark);
    return;
  }

  if (type === 'laundromat') {
    const count = Math.max(2, Math.min(6, Math.floor((innerW - 0.6) / 0.95)));
    const rowW = count * 0.88;
    for (let i = 0; i < count; i++) {
      const mu = uMid + ((i + 0.5) / count - 0.5) * rowW;
      put('metal', mu, floorY + 0.58, backV + 0.42, 0.78, 1.14, 0.76, 0xd8e0e4);
      put('glass', mu, floorY + 0.62, backV + 0.81, 0.42, 0.42, 0.05, 0x3b5868);
    }
    if (depth > 4.2 && innerW > 3.4) {
      put('matte', uMid, floorY + 0.44, -depth * 0.52, Math.min(2.2, innerW * 0.45), 0.84, 0.62, KIT_LOOK.whiteTile);
    }
    return;
  }

  if (type === 'surf' || type === 'bikes' || type === 'gallery') {
    if (depth > 3.6) {
      put('matte', uMid, floorY + 0.46, backV + 0.92, Math.min(span * 0.75, 2.4), 0.92, 0.64, type === 'gallery' ? 0xf2f1ed : KIT_LOOK.woodWarm);
    }
    const items = Math.max(2, Math.min(5, Math.floor(innerW / 1.3)));
    for (let i = 0; i < items; i++) {
      const iu = uMid + ((i + 0.5) / items - 0.5) * (innerW - 1.1);
      if (type === 'surf') {
        put('matte', iu, floorY + 1.28, backV + 0.16, 0.46, 1.95, 0.09, KIT_LOOK.surfBoards[(i + unit.variant) % KIT_LOOK.surfBoards.length] ?? 0x2f9eb3);
      } else if (type === 'bikes') {
        put('metal', iu, floorY + 1.18, backV + 0.24, 1.02, 0.62, 0.14, KIT_LOOK.darkMetal);
        put('metal', iu - 0.34, floorY + 0.98, backV + 0.24, 0.44, 0.44, 0.08, KIT_LOOK.steel);
        put('metal', iu + 0.34, floorY + 0.98, backV + 0.24, 0.44, 0.44, 0.08, KIT_LOOK.steel);
      } else {
        put('matte', iu, floorY + 1.56, backV + 0.12, 0.94, 0.94, 0.07, KIT_LOOK.darkMetal);
        put('matte', iu, floorY + 1.56, backV + 0.16, 0.82, 0.82, 0.04, KIT_LOOK.art[(i + unit.variant) % KIT_LOOK.art.length] ?? 0x2b6d8a);
      }
    }
    return;
  }

  const shelfColor = type === 'books' ? KIT_LOOK.woodDark : type === 'pharmacy' ? 0xeef3f0 : type === 'hardware' ? 0x9b392c : type === 'records' ? 0x2d2a32 : KIT_LOOK.woodWarm;
  put('matte', uMid, floorY + 0.92, backV + 0.28, span, 1.82, 0.5, shelfColor);
  const stockColors = type === 'florist' ? KIT_LOOK.flowers : type === 'boutique' ? KIT_LOOK.clothes : KIT_LOOK.books;
  for (let row = 0; row < 3; row++) {
    const sy = floorY + 0.42 + row * 0.52;
    const stockColor = stockColors[(row + unit.variant) % stockColors.length] ?? 0xc9963a;
    put(type === 'hardware' || type === 'pharmacy' ? 'metal' : 'matte', uMid, sy, backV + 0.48, span * 0.88, 0.28, 0.2, stockColor);
  }
  if (innerW > 4.6 && depth > 4.6) {
    const iw = Math.min(2.1, innerW - 2.6);
    const iv = -depth * 0.56;
    if (type === 'boutique') {
      put('metal', uMid, floorY + 1.32, iv, iw, 0.06, 0.06, KIT_LOOK.brass);
      put('matte', uMid, floorY + 0.85, iv, iw * 0.82, 0.86, 0.42, KIT_LOOK.clothes[unit.variant % KIT_LOOK.clothes.length] ?? 0x34495e);
    } else if (type === 'records') {
      put('matte', uMid, floorY + 0.52, iv, iw, 0.98, 0.64, KIT_LOOK.woodWarm);
      put('matte', uMid, floorY + 1.06, iv, iw * 0.9, 0.22, 0.54, 0x201e24);
    } else {
      put('matte', uMid, floorY + 0.62, iv, iw, 1.22, 0.62, shelfColor);
    }
  }
}

export function buildLobbyRoomBoxes(lobby: LobbyRoom, out: KitBox[], lamps?: InteriorLampAnchor[]): void {
  if (!lobby.hasOwnLobby) return;
  const { faceX, faceZ, yaw, uMin, uMax, depth, height, floorY } = lobby;
  const wallT = COMMERCIAL_INTERIOR.wall;
  const innerW = Math.max(1.2, uMax - uMin - 0.04);
  const innerD = Math.max(1.2, depth - wallT - 0.04);
  const uMid = (uMin + uMax) * 0.5;
  const vMid = -(wallT + depth) * 0.5;
  const backV = -depth + 0.08;
  const frontV = -wallT - 0.03;
  const put = (b: KitBucket, u: number, y: number, v: number, w: number, h: number, d: number, color: number): void =>
    emitLocal(out, faceX, faceZ, yaw, u, y, v, w, h, d, b, color, lamps, floorY);

  put('matte', uMid, floorY + 0.015, vMid, innerW, 0.05, innerD, KIT_LOOK.marble);
  put('matte', uMid, height - 0.08, vMid, innerW, 0.08, innerD, KIT_LOOK.ceilingWarm);
  put('matte', uMin + 0.04, (floorY + height) * 0.5, vMid, 0.06, height - floorY - 0.14, innerD, 0xd8d2c6);
  put('matte', uMax - 0.04, (floorY + height) * 0.5, vMid, 0.06, height - floorY - 0.14, innerD, 0xd8d2c6);
  put('matte', uMin + 0.08, floorY + 0.07, vMid, 0.03, 0.14, innerD, KIT_LOOK.lobbyBaseboard);
  put('matte', uMax - 0.08, floorY + 0.07, vMid, 0.03, 0.14, innerD, KIT_LOOK.lobbyBaseboard);

  if (lobby.officeArch) {
    const aLo = Math.max(uMin + 0.04, lobby.officeArch.u0);
    const aHi = Math.min(uMax - 0.04, lobby.officeArch.u1);
    const archTop = Math.min(height - 0.28, floorY + 2.72);
    const wallH = height - floorY - 0.14;
    if (aLo > uMin + 0.08) {
      const span = aLo - (uMin + 0.04);
      const mid = (uMin + 0.04 + aLo) * 0.5;
      put('matte', mid, (floorY + height) * 0.5, backV, span, wallH, 0.08, 0x6b5848);
      put('matte', mid, floorY + 0.07, backV + 0.05, span, 0.14, 0.03, KIT_LOOK.lobbyBaseboard);
    }
    if (uMax - 0.08 > aHi) {
      const span = uMax - 0.04 - aHi;
      const mid = (aHi + uMax - 0.04) * 0.5;
      put('matte', mid, (floorY + height) * 0.5, backV, span, wallH, 0.08, 0x6b5848);
      put('matte', mid, floorY + 0.07, backV + 0.05, span, 0.14, 0.03, KIT_LOOK.lobbyBaseboard);
    }
    if (height - 0.08 > archTop + 0.06 && aHi > aLo + 0.1) {
      const headH = height - 0.08 - archTop;
      put('matte', (aLo + aHi) * 0.5, archTop + headH * 0.5, backV, aHi - aLo, headH, 0.08, 0x6b5848);
    }
    put('matte', aLo - 0.04, (floorY + archTop) * 0.5, backV + 0.02, 0.08, archTop - floorY, 0.12, KIT_LOOK.woodDark);
    put('matte', aHi + 0.04, (floorY + archTop) * 0.5, backV + 0.02, 0.08, archTop - floorY, 0.12, KIT_LOOK.woodDark);
    put('matte', (aLo + aHi) * 0.5, archTop + 0.04, backV + 0.02, aHi - aLo + 0.16, 0.08, 0.12, KIT_LOOK.woodDark);
  } else {
    put('matte', uMid, (floorY + height) * 0.5, backV, innerW, height - floorY - 0.14, 0.08, 0x6b5848);
    put('matte', uMid, floorY + 0.07, backV + 0.05, innerW, 0.14, 0.03, KIT_LOOK.lobbyBaseboard);
  }

  emitFrontWallLiner(
    put,
    uMin + 0.04,
    uMax - 0.04,
    frontV,
    floorY,
    height,
    [{ lo: lobby.doorU - lobby.doorWidth * 0.5, hi: lobby.doorU + lobby.doorWidth * 0.5, bot: floorY, top: lobby.doorHeight }],
    0xd8d2c6,
    KIT_LOOK.lobbyBaseboard,
  );

  for (let slat = -2; slat <= 2; slat++) {
    put('matte', uMin + 0.1, floorY + 1.55, -3.5 + slat * 0.42, 0.05, 2.55, 0.14, KIT_LOOK.woodDark);
  }
  put('metal', uMax - 0.1, floorY + 1.55, -2.8, 0.05, 0.92, 0.72, KIT_LOOK.darkMetal);
  put('matte', uMax - 0.12, floorY + 1.55, -2.8, 0.03, 0.78, 0.58, 0x20252a);

  put('lamps', uMid, height - 0.16, vMid, Math.min(2.2, innerW * 0.45), 0.07, 0.45, KIT_LOOK.lampWarm);
  put('lamps', uMid, height - 0.16, backV + 1.1, Math.min(2.4, innerW * 0.5), 0.07, 0.35, KIT_LOOK.lampWarm);

  if (uMax - uMin > 3.8) {
    put('matte', uMin + 0.6, floorY + 0.5, -3.5, 0.82, 1.0, 2.15, KIT_LOOK.woodDark);
    put('matte', uMin + 0.6, floorY + 1.03, -3.5, 0.88, 0.06, 2.22, KIT_LOOK.marble);
    put('metal', uMin + 0.52, floorY + 1.24, -3.25, 0.06, 0.34, 0.48, KIT_LOOK.darkMetal);
    put('lamps', uMin + 0.56, floorY + 1.24, -3.25, 0.03, 0.28, 0.42, 0x8ad4ff);
    put('metal', uMin + 0.56, floorY + 1.18, -4.1, 0.14, 0.28, 0.14, KIT_LOOK.brass);
    put('lamps', uMin + 0.56, floorY + 1.38, -4.1, 0.24, 0.16, 0.24, KIT_LOOK.lampWarm);
  }
  if (uMax - uMin > 5.0) {
    put('matte', uMax - 1.15, floorY + 0.04, -3.6, 1.5, 0.025, 2.1, 0x6b564a);
    put('matte', uMax - 0.72, floorY + 0.42, -3.6, 0.78, 0.76, 1.85, 0x454f5a);
    put('glass', uMax - 1.5, floorY + 0.36, -3.6, 0.54, 0.05, 1.05, KIT_LOOK.glass);
    put('matte', uMax - 0.58, floorY + 0.3, -1.9, 0.38, 0.48, 0.38, 0x8e6b4f);
    put('matte', uMax - 0.58, floorY + 0.92, -1.9, 0.64, 0.82, 0.64, 0x3f6e49);
  }
}
