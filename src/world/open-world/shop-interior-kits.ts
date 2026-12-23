import * as THREE from 'three';
import { COMMERCIAL_INTERIOR, entryBaySidelights, type LobbyRoom, type ShopRoom } from '../../../sim/world/commercial-interiors.ts';
import { SHOP_CATALOG, type ShopType } from '../../../sim/world/shop-catalog.ts';
import { plant, sofa } from './furniture-pieces.ts';
import { lightsRoom, type InteriorLampAnchor } from './interior-lights.ts';
import type { RoomBox } from './interior-batches.ts';
import { turned, type FittingBucket, type FittingPut, type InteriorTurn } from './interior-put.ts';
import { artwork, cup, FIT, pendant, register } from './shop-fixtures.ts';
import { furnishShopDetails } from './shop-interior-details.ts';

export type KitBucket = FittingBucket;

export type KitBox = RoomBox;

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
  darkMetal: 0x33383d,
  brass: 0xc2a162,
  marble: 0xe4dfd4,
  terracotta: 0x9b664b,
  concrete: 0x7e8280,
  whiteTile: 0xdde3e5,
  artShade: 0xf1e2c6,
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

const TILED = new Set<ShopType>(['pharmacy', 'hardware', 'laundromat', 'market', 'icecream', 'deli', 'bakery', 'florist']);

const tmpPos = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();
const tmpScale = new THREE.Vector3();
const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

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
  turn: InteriorTurn = {},
): void {
  if (w <= 0.003 || h <= 0.003 || d <= 0.003) return;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const wx = originX + u * cos + v * sin;
  const wz = originZ - u * sin + v * cos;
  tmpPos.set(wx, y, wz);
  tmpQuat.setFromEuler(tmpEuler.set(turn.pitch ?? 0, yaw + (turn.yaw ?? 0), 0));
  tmpScale.set(w, h, d);
  out.push({ bucket, matrix: new THREE.Matrix4().compose(tmpPos, tmpQuat, tmpScale), color });
  if (bucket === 'lamps' && lamps && lightsRoom(w, d)) {
    lamps.push({ x: wx, y, z: wz, floorY, color, intensity: color === KIT_LOOK.lampCool ? 0.95 : 1.05 });
  }
}

function emitFrontWallLiner(
  put: FittingPut,
  uMin: number,
  uMax: number,
  frontV: number,
  floorY: number,
  height: number,
  cuts: readonly FrontCut[],
  wallColor: number,
  trimColor: number,
  sillColor: number,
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
      put('matte', opMid, cut.bot + 0.025, frontV - 0.03, opSpan + 0.08, 0.05, 0.16, sillColor);
    }
    const headerH = height - 0.06 - cut.top;
    if (headerH > 0.05) {
      put('matte', opMid, cut.top + headerH * 0.5, frontV, opSpan, headerH, 0.06, wallColor);
    }
    const opH = Math.max(0.1, cut.top - cut.bot);
    put('matte', cut.lo + 0.025, cut.bot + opH * 0.5, frontV - 0.02, 0.05, opH, 0.08, trimColor);
    put('matte', cut.hi - 0.025, cut.bot + opH * 0.5, frontV - 0.02, 0.05, opH, 0.08, trimColor);
    put('matte', opMid, cut.top + 0.025, frontV - 0.02, opSpan + 0.08, 0.05, 0.08, trimColor);
    cursor = Math.max(cursor, cut.hi);
  }

  if (uMax > cursor + 0.05) {
    const span = uMax - cursor;
    const mid = (cursor + uMax) * 0.5;
    put('matte', mid, floorY + fullH * 0.5, frontV, span, fullH, 0.06, wallColor);
    put('matte', mid, floorY + 0.07, frontV - 0.04, span, 0.12, 0.03, trimColor);
  }
}

const WAINSCOT_BY_TYPE: Readonly<Record<ShopType, number>> = {
  bakery: 0xd9c6ad,
  surf: 0xc2d5d4,
  florist: 0xc9d4c2,
  books: 0x6b4c36,
  pharmacy: 0xd9e4e2,
  hardware: 0xa89f94,
  boutique: 0xd6cdc2,
  cafe: 0x624838,
  deli: 0xbec9b8,
  bikes: 0x565d62,
  records: 0x2f2b35,
  icecream: 0xf4dce4,
  gallery: 0xe3e0d8,
  laundromat: 0xc8d9e2,
  market: 0xd3cab8,
};

function shopPut({ x, z, yaw, floorY }: ShopRoom, out: KitBox[], lamps?: InteriorLampAnchor[]): FittingPut {
  return (bucket, u, y, v, w, h, d, color, extra) =>
    emitLocal(out, x, z, yaw, u, y, v, w, h, d, bucket, color, lamps, floorY, typeof extra === 'number' ? undefined : extra);
}

export function buildShopRoomBoxes(room: ShopRoom, out: KitBox[], lamps?: InteriorLampAnchor[]): void {
  buildShopRoomShell(room, out, lamps);
  const { uMin, uMax, depth } = room;
  furnishShopDetails(room, shopPut(room, out, lamps), Math.max(0.6, uMax - uMin - 0.04), -depth + 0.08);
}

export function buildShopRoomShell(room: ShopRoom, out: KitBox[], lamps?: InteriorLampAnchor[]): void {
  const { unit, uMin, uMax, depth, height, floorY } = room;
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
  const sillColor = cool ? KIT_LOOK.darkMetal : KIT_LOOK.woodWarm;
  const wainscot = WAINSCOT_BY_TYPE[unit.type];
  const put = shopPut(room, out, lamps);

  put(TILED.has(unit.type) ? 'tile' : 'matte', uMid, floorY + 0.015, vMid, innerW, 0.05, innerD, FLOOR_BY_TYPE[unit.type]);
  put('matte', uMid, height - 0.08, vMid, innerW, 0.08, innerD, cool ? KIT_LOOK.ceilingCool : KIT_LOOK.ceilingWarm);
  put('matte', uMid, (floorY + height) * 0.5, backV, innerW, height - floorY - 0.14, 0.06, wallColor);
  put('matte', uMin + 0.04, (floorY + height) * 0.5, vMid, 0.06, height - floorY - 0.14, innerD, wallColor);
  put('matte', uMax - 0.04, (floorY + height) * 0.5, vMid, 0.06, height - floorY - 0.14, innerD, wallColor);

  put('matte', uMid, floorY + 0.56, backV + 0.038, innerW - 0.04, 0.94, 0.026, wainscot);
  put('matte', uMid, floorY + 1.05, backV + 0.048, innerW - 0.04, 0.05, 0.042, sillColor);
  put('matte', uMin + 0.078, floorY + 0.56, vMid, 0.026, 0.94, innerD - 0.04, wainscot);
  put('matte', uMin + 0.088, floorY + 1.05, vMid, 0.042, 0.05, innerD - 0.04, sillColor);
  put('matte', uMax - 0.078, floorY + 0.56, vMid, 0.026, 0.94, innerD - 0.04, wainscot);
  put('matte', uMax - 0.088, floorY + 1.05, vMid, 0.042, 0.05, innerD - 0.04, sillColor);

  put('matte', uMid, floorY + 0.07, backV + 0.045, innerW, 0.13, 0.032, trimColor);
  put('matte', uMin + 0.085, floorY + 0.07, vMid, 0.032, 0.13, innerD, trimColor);
  put('matte', uMax - 0.085, floorY + 0.07, vMid, 0.032, 0.13, innerD, trimColor);

  const matW = Math.min(Math.max(0.75, room.doorWidth * 0.92), innerW - 0.24);
  const matD = Math.min(0.85, Math.max(0.42, innerD * 0.28));
  const matU = Math.min(uMax - matW * 0.5 - 0.12, Math.max(uMin + matW * 0.5 + 0.12, room.doorU));
  if (matW > 0.45 && matD > 0.35) {
    put('fabric', matU, floorY + 0.052, -wallT - 0.16 - matD * 0.5, matW, 0.024, matD, cool ? 0x3b4248 : 0x5c4636);
  }

  const frontCuts: FrontCut[] = [];
  for (const bay of unit.bays) {
    if (bay.door) {
      frontCuts.push({ lo: bay.door.u - bay.door.width * 0.5, hi: bay.door.u + bay.door.width * 0.5, bot: floorY, top: room.doorHeight });
      for (const sl of entryBaySidelights(unit, bay)) {
        if (sl.lo >= uMin - 0.08 && sl.hi <= uMax + 0.08) {
          frontCuts.push({
            lo: sl.lo,
            hi: sl.hi,
            bot: unit.sill,
            top: Math.min(unit.head, height - 0.15),
          });
        }
      }
    }
    if (bay.vitrine) {
      const vLo = bay.vitrine.u - bay.vitrine.width * 0.5;
      const vHi = bay.vitrine.u + bay.vitrine.width * 0.5;
      if (vLo >= uMin - 0.08 && vHi <= uMax + 0.08) {
        frontCuts.push({
          lo: vLo,
          hi: vHi,
          bot: unit.sill,
          top: Math.min(unit.head, height - 0.15),
        });
      }
    }
  }
  emitFrontWallLiner(put, uMin + 0.04, uMax - 0.04, frontV, floorY, height, frontCuts, wallColor, trimColor, sillColor);

  const beamCount = Math.max(1, Math.min(4, Math.floor(innerW / 3.4)));
  for (let i = 0; i < beamCount; i++) {
    const bu = uMin + ((i + 0.5) / beamCount) * (uMax - uMin);
    put(cool ? 'metal' : 'matte', bu, height - 0.15, vMid, 0.11, 0.1, innerD - 0.1, cool ? KIT_LOOK.darkMetal : KIT_LOOK.woodDark);
  }

  const lampCount = Math.max(1, Math.min(3, Math.round(innerW / 3.4)));
  for (let i = 0; i < lampCount; i++) {
    const lu = uMin + ((i + 0.5) / lampCount) * (uMax - uMin);
    if (cool) {
      put('metal', lu, height - 0.15, vMid, 1.32, 0.05, 0.3, KIT_LOOK.darkMetal);
      put('lamps', lu, height - 0.19, vMid, 1.2, 0.035, 0.22, KIT_LOOK.lampCool);
    } else {
      pendant(turned(put, lu, vMid), height - 0.12, Math.max(0.2, Math.min(0.7, height - 2.75)), KIT_LOOK.brass);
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
  const put: FittingPut = (b, u, y, v, w, h, d, color, extra): void =>
    emitLocal(out, faceX, faceZ, yaw, u, y, v, w, h, d, b, color, lamps, floorY, typeof extra === 'number' ? undefined : extra);

  put('tile', uMid, floorY + 0.015, vMid, innerW, 0.05, innerD, KIT_LOOK.marble);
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
    KIT_LOOK.woodDark,
  );

  const deskV = -3.5, wide = uMax - uMin, desk = turned(put, uMin + 0.62, deskV, Math.PI / 2);
  for (let slat = 0; slat < 13; slat++) put('joinery', uMin + 0.1, floorY + 1.42, deskV - 1.2 + slat * 0.2, 0.05, 2.5, 0.09, KIT_LOOK.woodWarm);
  put('lamps', uMid, height - 0.16, vMid, Math.min(2.2, innerW * 0.45), 0.07, 0.45, KIT_LOOK.lampWarm);
  put('lamps', uMid, height - 0.16, backV + 1.1, Math.min(2.4, innerW * 0.5), 0.07, 0.35, KIT_LOOK.lampWarm);
  const right = turned(put, uMax - 0.08, 0, -Math.PI / 2);
  artwork(turned(right, -3.4, 0), floorY + 1.72, 1.5, 1.0, Math.abs(Math.round(faceX * 3 + faceZ * 7)));
  directory(turned(right, -1.35, 0), floorY + 1.55);

  if (wide > 3.8) {
    desk('joinery', 0, floorY + 0.05, 0, 2.1, 0.1, 0.62, KIT_LOOK.darkMetal);
    desk('joinery', 0, floorY + 0.56, 0, 2.2, 0.94, 0.7, KIT_LOOK.woodDark);
    for (let batten = 0; batten < 15; batten++) desk('joinery', -1.02 + batten * 0.146, floorY + 0.56, 0.36, 0.1, 0.86, 0.03, KIT_LOOK.woodDark);
    desk('joinery', 0, floorY + 1.06, 0.03, 2.3, 0.05, 0.84, KIT_LOOK.marble);
    register(turned(desk, 0.3, -0.05, Math.PI), 0, floorY + 1.085, 0);
    desk('round', -0.72, floorY + 1.1, 0, 0.17, 0.03, 0.17, KIT_LOOK.brass);
    desk('round', -0.72, floorY + 1.24, 0, 0.022, 0.26, 0.022, KIT_LOOK.brass);
    desk('round', -0.72, floorY + 1.42, 0, 0.27, 0.17, 0.27, KIT_LOOK.artShade);
    desk('lamps', -0.72, floorY + 1.33, 0, 0.09, 0.02, 0.09, KIT_LOOK.lampWarm);
  }
  if (wide > 4.6) {
    const lounge = turned(put, uMax - 0.62, -3.4, -Math.PI / 2);
    put('fabric', uMax - 1.15, floorY + 0.052, -3.4, 1.9, 0.024, 2.7, 0x8d7665);
    sofa(lounge, { u: 0, w: 0, floor: floorY + 0.04, facing: 1 }, 1.95, 0.84, 0x4d5a66, KIT_LOOK.brass);
    if (wide > 5.6) {
      put('round', uMax - 1.75, floorY + 0.4, -3.4, 0.74, 0.03, 0.74, KIT_LOOK.woodWarm);
      put('round', uMax - 1.75, floorY + 0.21, -3.4, 0.07, 0.36, 0.07, KIT_LOOK.darkMetal);
      put('round', uMax - 1.75, floorY + 0.055, -3.4, 0.44, 0.03, 0.44, KIT_LOOK.darkMetal);
      cup(put, uMax - 1.62, floorY + 0.418, -3.52);
      for (let page = 0; page < 3; page++) put('joinery', uMax - 1.86, floorY + 0.424 + page * 0.013, -3.28, 0.2, 0.012, 0.27, KIT_LOOK.art[page] ?? KIT_LOOK.marble, { yaw: page * 0.2 });
    }
    plant(put, { u: uMax - 0.55, w: -5.05, floor: floorY + 0.04, facing: 1 });
  }
}

function directory(put: FittingPut, y: number): void {
  put('joinery', 0, y, 0.02, 0.72, 0.96, 0.04, KIT_LOOK.darkMetal);
  put('matte', 0, y, 0.042, 0.64, 0.88, 0.01, FIT.slate);
  put('matte', 0, y + 0.34, 0.048, 0.4, 0.05, 0.006, KIT_LOOK.brass);
  for (let line = 0; line < 7; line++) {
    put('matte', -0.09, y + 0.22 - line * 0.085, 0.048, 0.3 + (line * 5 % 3) * 0.05, 0.022, 0.006, FIT.chalk);
    put('matte', 0.25, y + 0.22 - line * 0.085, 0.048, 0.05, 0.022, 0.006, FIT.chalk);
  }
}
