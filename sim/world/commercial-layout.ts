import { M } from '../dmath.ts';
import type { Hospital } from './hospital.ts';
import { SHOP_CATALOG } from './shop-catalog.ts';
import { faceToWorld, type ShopFace, type ShopUnit } from './shopfronts.ts';
import type { BuildingSolid, Storefront } from './storefront.ts';
import { TOWER_GEOMETRY, type TowerGeometryPlan } from './tower-tiers.ts';
import type { Block } from './world.ts';

export const COMMERCIAL_INTERIOR = {
  shopDepth: 5.8,
  lobbyDepth: 7.4,
  lobbyWidth: 6.4,
  lobbyDoorWidth: 2.2,
  lobbyDoorHeight: 2.45,
  wall: 0.28,
  divider: 0.16,
  minShopDepth: 2.2,
  hingedDoorHeight: 2.2,
  sliderTopMargin: 0.22,
  floorY: 0.055,
  minFloorClear: 3.1,
  kioskWidth: 2.4,
  kioskDepth: 2.2,
  kioskHeight: 2.8,
  kioskInset: 2.4,
  elevatorInteractRadius: 2.8,
  doorOutset: 0.08,
} as const;

export interface Rect2D {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface WallOpening {
  readonly lo: number;
  readonly hi: number;
  readonly bottom: number;
  readonly top: number;
}

export interface ElevatorStation {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly tag: string;
  readonly standX: number;
  readonly standY: number;
  readonly standZ: number;
}

const EPS = 1e-4;

export function rectFromFace(
  face: Pick<ShopFace, 'x' | 'z' | 'yaw'>,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
): Rect2D {
  const a = faceToWorld(face, u0, v0);
  const b = faceToWorld(face, u1, v1);
  return {
    minX: Math.min(a.x, b.x),
    maxX: Math.max(a.x, b.x),
    minZ: Math.min(a.z, b.z),
    maxZ: Math.max(a.z, b.z),
  };
}

export function solidFromFace(
  face: Pick<ShopFace, 'x' | 'z' | 'yaw'>,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  minY: number,
  maxY: number,
): BuildingSolid {
  const r = rectFromFace(face, u0, u1, v0, v1);
  return { ...r, minY, maxY };
}

export function rectsOverlap(a: Rect2D, b: Rect2D, margin: number): boolean {
  return a.minX < b.maxX + margin && a.maxX > b.minX - margin && a.minZ < b.maxZ + margin && a.maxZ > b.minZ - margin;
}

export function subtractRect(boxes: Rect2D[], hole: Rect2D): Rect2D[] {
  const out: Rect2D[] = [];
  for (const b of boxes) {
    if (hole.maxX <= b.minX + EPS || hole.minX >= b.maxX - EPS || hole.maxZ <= b.minZ + EPS || hole.minZ >= b.maxZ - EPS) {
      out.push(b);
      continue;
    }
    const ix0 = Math.max(b.minX, hole.minX);
    const ix1 = Math.min(b.maxX, hole.maxX);
    const iz0 = Math.max(b.minZ, hole.minZ);
    const iz1 = Math.min(b.maxZ, hole.maxZ);
    if (ix0 > b.minX + EPS) out.push({ minX: b.minX, maxX: ix0, minZ: b.minZ, maxZ: b.maxZ });
    if (b.maxX > ix1 + EPS) out.push({ minX: ix1, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ });
    if (iz0 > b.minZ + EPS) out.push({ minX: ix0, maxX: ix1, minZ: b.minZ, maxZ: iz0 });
    if (b.maxZ > iz1 + EPS) out.push({ minX: ix0, maxX: ix1, minZ: iz1, maxZ: b.maxZ });
  }
  return out;
}

export function emitFrontWall(
  out: BuildingSolid[],
  face: Pick<ShopFace, 'x' | 'z' | 'yaw'>,
  uMin: number,
  uMax: number,
  wallT: number,
  ceilY: number,
  openings: readonly WallOpening[],
): void {
  const clipped = openings
    .map((o) => ({
      lo: Math.max(uMin, o.lo),
      hi: Math.min(uMax, o.hi),
      bottom: Math.max(0, o.bottom),
      top: Math.min(ceilY, o.top),
    }))
    .filter((o) => o.hi - o.lo > 0.04 && o.top - o.bottom > 0.04)
    .sort((a, b) => a.lo - b.lo);

  let cursor = uMin;
  for (const op of clipped) {
    const lo = Math.max(cursor, op.lo);
    if (lo > cursor + 0.03) out.push(solidFromFace(face, cursor, lo, -wallT, 0, 0, ceilY));
    if (op.hi > lo + 0.03) {
      if (op.bottom > 0.03) out.push(solidFromFace(face, lo, op.hi, -wallT, 0, 0, op.bottom));
      if (ceilY - op.top > 0.03) out.push(solidFromFace(face, lo, op.hi, -wallT, 0, op.top, ceilY));
      cursor = op.hi;
    }
  }
  if (uMax > cursor + 0.03) out.push(solidFromFace(face, cursor, uMax, -wallT, 0, 0, ceilY));
}

export function shopFixtureSolids(
  face: Pick<ShopFace, 'x' | 'z' | 'yaw'>,
  unit: ShopUnit,
  uMin: number,
  uMax: number,
  depth: number,
  floorY: number,
): BuildingSolid[] {
  const fixtures: BuildingSolid[] = [];
  const innerW = uMax - uMin;
  const uMid = (uMin + uMax) * 0.5;
  const style = SHOP_CATALOG[unit.type].interior;
  const wallT = COMMERCIAL_INTERIOR.wall;
  const backV = -depth + 0.1;

  if (style === 'counter') {
    const cw = Math.min(innerW - 1.1, Math.max(1.4, innerW * 0.62));
    if (cw > 0.9 && depth > 3.6) {
      fixtures.push(solidFromFace(face, uMid - cw * 0.5, uMid + cw * 0.5, backV + 0.9, backV + 1.72, floorY, floorY + 1.02));
    }
  } else if (style === 'machines') {
    const mw = Math.min(innerW - 0.6, Math.max(1.4, innerW * 0.78));
    if (mw > 0.9 && depth > 2.75) {
      fixtures.push(solidFromFace(face, uMid - mw * 0.5, uMid + mw * 0.5, backV, backV + 0.84, floorY, floorY + 1.18));
    }
  } else if (style === 'shelves' || style === 'racks') {
    const rw = Math.min(innerW - 0.8, Math.max(1.4, innerW * 0.68));
    if (rw > 0.9 && depth > 2.55) {
      fixtures.push(solidFromFace(face, uMid - rw * 0.5, uMid + rw * 0.5, backV, backV + 0.58, floorY, floorY + 1.85));
    }
    if (innerW > 4.6 && depth > 4.6) {
      const iw = Math.min(2.2, innerW - 2.6);
      fixtures.push(solidFromFace(face, uMid - iw * 0.5, uMid + iw * 0.5, -depth * 0.56 - 0.34, -depth * 0.56 + 0.34, floorY, floorY + 1.28));
    }
  } else {
    const dw = Math.min(innerW - 1.2, Math.max(1.2, innerW * 0.52));
    if (dw > 0.8 && depth > 3.6) {
      fixtures.push(solidFromFace(face, uMid - dw * 0.5, uMid + dw * 0.5, backV + 0.55, backV + 1.25, floorY, floorY + 0.95));
    }
  }

  if (innerW > 2.4 && depth > 3.2 && wallT < depth) {
    const sideV0 = Math.max(backV + 0.2, -depth + 0.5);
    const sideV1 = Math.min(-2.3, -depth * 0.45);
    if (sideV1 - sideV0 > 0.8 && style !== 'walls') {
      fixtures.push(solidFromFace(face, uMin + 0.04, uMin + 0.52, sideV0, sideV1, floorY, floorY + 1.2));
    }
  }
  return fixtures;
}

export function planRoofElevator(
  block: Block,
  blockIndex: number,
  towers: TowerGeometryPlan,
): { readonly roof: ElevatorStation; readonly kioskSolid: BuildingSolid } {
  const c = COMMERCIAL_INTERIOR;
  const tag = `elev-down:${blockIndex}`;

  if (towers.sites.has(block)) {
    const cx = (block.minX + block.maxX) * 0.5;
    const cz = (block.minZ + block.maxZ) * 0.5;
    const { deck, podium } = TOWER_GEOMETRY;
    const w = (block.maxX - block.minX) * deck.width;
    const floors = Math.max(deck.minFloors, Math.floor((block.height - podium) / deck.storey));
    const roofY = podium + floors * deck.storey;
    const coreX = cx + w * deck.coreOffset;
    const coreHw = w * deck.coreWidth * 0.5;
    const kioskSolid: BuildingSolid = {
      minX: coreX + coreHw,
      maxX: coreX + coreHw + c.kioskDepth,
      minZ: cz - c.kioskWidth * 0.5,
      maxZ: cz + c.kioskWidth * 0.5,
      minY: roofY,
      maxY: roofY + c.kioskHeight,
    };
    return {
      roof: {
        x: kioskSolid.maxX + 0.08,
        y: roofY,
        z: cz,
        yaw: M.PI * 0.5,
        tag,
        standX: kioskSolid.maxX + 1.35,
        standY: roofY + 0.06,
        standZ: cz,
      },
      kioskSolid,
    };
  }

  const sections = towers.sections.get(block);
  const crown = sections?.[sections.length - 1];
  const rx = crown ? crown.x : (block.minX + block.maxX) * 0.5;
  const rz = crown ? crown.z : (block.minZ + block.maxZ) * 0.5;
  const rw = crown ? crown.width : block.maxX - block.minX;
  const rd = crown ? crown.depth : block.maxZ - block.minZ;
  const roofY = crown ? crown.base + crown.height : block.height;

  const kx = rx - Math.max(0, Math.min(rw * 0.24, rw * 0.5 - c.kioskInset - c.kioskWidth * 0.5));
  const kz = rz - Math.max(0, Math.min(rd * 0.24, rd * 0.5 - c.kioskInset - c.kioskDepth * 0.5));
  const kioskSolid: BuildingSolid = {
    minX: kx - c.kioskWidth * 0.5,
    maxX: kx + c.kioskWidth * 0.5,
    minZ: kz - c.kioskDepth * 0.5,
    maxZ: kz + c.kioskDepth * 0.5,
    minY: roofY,
    maxY: roofY + c.kioskHeight,
  };
  return {
    roof: {
      x: kx,
      y: roofY,
      z: kioskSolid.maxZ + 0.08,
      yaw: 0,
      tag,
      standX: kx,
      standY: roofY + 0.06,
      standZ: kioskSolid.maxZ + 1.4,
    },
    kioskSolid,
  };
}

export function fitShopCavity(
  face: Pick<ShopFace, 'x' | 'z' | 'yaw'>,
  desiredUMin: number,
  desiredUMax: number,
  doorU: number,
  doorHalf: number,
  desiredDepth: number,
  occupied: readonly Rect2D[],
): { readonly uMin: number; readonly uMax: number; readonly depth: number; readonly rect: Rect2D } | null {
  const wallT = COMMERCIAL_INTERIOR.wall;
  let uMin = desiredUMin;
  let uMax = desiredUMax;
  let depth = desiredDepth;

  const clear = (lo: number, hi: number, d: number, margin: number): boolean => {
    const cand = rectFromFace(face, lo, hi, -d, -wallT);
    return occupied.every((occ) => !rectsOverlap(cand, occ, margin));
  };

  const margin = COMMERCIAL_INTERIOR.divider;
  if (!clear(uMin, uMax, depth, margin)) {
    for (let step = 0; step < 16; step++) {
      const next = depth - 0.3;
      if (next < 1.04) break;
      depth = next;
      if (clear(uMin, uMax, depth, margin)) break;
    }
  }

  if (!clear(uMin, uMax, depth, margin)) {
    const safeLo = Math.max(uMin, doorU - doorHalf - 0.02);
    const safeHi = Math.min(uMax, doorU + doorHalf + 0.02);
    const candidates: readonly (readonly [number, number, number, number])[] = [
      [safeLo, uMax, depth, margin],
      [uMin, safeHi, depth, margin],
      [safeLo, safeHi, depth, margin],
      [safeLo, uMax, COMMERCIAL_INTERIOR.minShopDepth, margin],
      [uMin, safeHi, COMMERCIAL_INTERIOR.minShopDepth, margin],
      [safeLo, safeHi, COMMERCIAL_INTERIOR.minShopDepth, margin],
      [safeLo, safeHi, 1.02, margin],
      [safeLo, safeHi, 1.02, 0.02],
      [uMin, uMax, 1.02, 0.02],
    ];
    for (const [lo, hi, d, m] of candidates) {
      if (hi - lo >= doorHalf * 2 + 0.02 && clear(lo, hi, d, m)) {
        return { uMin: lo, uMax: hi, depth: d, rect: rectFromFace(face, lo, hi, -d, -wallT) };
      }
    }
    return null;
  }

  return { uMin, uMax, depth, rect: rectFromFace(face, uMin, uMax, -depth, -wallT) };
}

export function addPreservedFixtures(solids: BuildingSolid[], sf: Storefront | undefined, hosp: Hospital | undefined): void {
  if (sf) {
    const wallSet = new Set(sf.wall);
    for (const s of sf.solids) {
      if (!wallSet.has(s)) solids.push(s);
    }
  }
  if (hosp) {
    const wallSet = new Set(hosp.wall);
    for (const s of hosp.solids) {
      if (!wallSet.has(s)) solids.push(s);
    }
  }
}
