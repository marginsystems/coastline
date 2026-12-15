import { LATIGO_FRONTAGE, LATIGO_LOTS, openingFrontPoint, type OpeningLot } from './latigo-opening.ts';
import type { DoorInput } from './doors.ts';
import type { BuildingSolid } from './storefront.ts';

export const LATIGO_COFFEE_INTERIOR = {
  wall: 0.27,
  doorCenterU: 3.75,
  doorWidth: 1.5,
  doorHeight: 2.66,
  windowFromU: -4.43,
  windowToU: 0.47,
  windowSill: 0.76,
  windowHead: 2.75,
  ceilingY: 3.55,
  roofTopY: 4.18,
  counterMinU: -3.99,
  counterMaxU: -0.05,
  counterMinDepth: -1.71,
  counterMaxDepth: -0.93,
  counterHeight: 1.14,
  canopyMinY: 2.72,
  canopyMaxY: 3.05,
  canopyFromU: -5.63,
  canopyToU: 4.67,
  canopyDepth: 1.8,
} as const;

export interface LatigoInteriorLayout {
  readonly lot: OpeningLot;
  readonly solids: readonly BuildingSolid[];
  readonly doors: readonly DoorInput[];
  readonly door: DoorInput;
}

function lotBox(lot: OpeningLot, u0: number, u1: number, d0: number, d1: number, minY: number, maxY: number): BuildingSolid {
  const p0 = openingFrontPoint(lot, u0, d0);
  const p1 = openingFrontPoint(lot, u1, d1);
  return {
    minX: Math.min(p0.x, p1.x),
    maxX: Math.max(p0.x, p1.x),
    minZ: Math.min(p0.z, p1.z),
    maxZ: Math.max(p0.z, p1.z),
    minY,
    maxY,
  };
}

export function planLatigoCoffeeInterior(lot: OpeningLot = LATIGO_LOTS[0]): LatigoInteriorLayout {
  const c = LATIGO_COFFEE_INTERIOR;
  const slab = LATIGO_FRONTAGE.slabY;
  const halfW = lot.width * 0.5;
  const h = slab + lot.wallHeight;
  const doorLo = c.doorCenterU - c.doorWidth * 0.5;
  const doorHi = c.doorCenterU + c.doorWidth * 0.5;
  const frontBack = -c.wall;

  const solids: BuildingSolid[] = [
    lotBox(lot, -halfW, halfW, -lot.depth, -lot.depth + c.wall, 0, h),
    lotBox(lot, -halfW, -halfW + c.wall, -lot.depth + c.wall, frontBack, 0, h),
    lotBox(lot, halfW - c.wall, halfW, -lot.depth + c.wall, frontBack, 0, h),
    lotBox(lot, -halfW, c.windowFromU, frontBack, 0, 0, h),
    lotBox(lot, c.windowFromU, c.windowToU, frontBack, 0, 0, slab + c.windowSill),
    lotBox(lot, c.windowFromU, c.windowToU, frontBack, 0, slab + c.windowHead, h),
    lotBox(lot, c.windowFromU, c.windowToU, -0.06, 0.04, slab + c.windowSill, slab + c.windowHead),
    lotBox(lot, c.windowToU, doorLo, frontBack, 0, 0, h),
    lotBox(lot, doorLo, doorHi, frontBack, 0, slab + c.doorHeight, h),
    lotBox(lot, doorHi, halfW, frontBack, 0, 0, h),
    lotBox(lot, -halfW - 0.16, halfW + 0.16, -lot.depth - 0.16, 0.16, c.ceilingY, c.roofTopY),
    lotBox(lot, c.canopyFromU, c.canopyToU, 0, c.canopyDepth, c.canopyMinY, c.canopyMaxY),
    lotBox(lot, c.counterMinU, c.counterMaxU, c.counterMinDepth, c.counterMaxDepth, slab, slab + c.counterHeight),
  ];

  const entry = openingFrontPoint(lot, c.doorCenterU, -0.14);
  const door: DoorInput = {
    tag: 'latigo:coffee',
    kind: 'hinged',
    label: 'Latigo Coffee Door',
    x: entry.x,
    y: slab,
    z: entry.z,
    yaw: LATIGO_FRONTAGE.yaw,
    width: c.doorWidth - 0.06,
    height: c.doorHeight - 0.06,
    thickness: 0.09,
    hingeSide: -1,
    swingDir: -1,
    style: 'glass',
    color: 0x6f4d35,
    trimColor: 0x3f4a42,
  };

  return { lot, solids, doors: [door], door };
}

export function planLatigoRepairInterior(lot: OpeningLot = LATIGO_LOTS[1]): LatigoInteriorLayout {
  const slab = LATIGO_FRONTAGE.slabY;
  const wT = LATIGO_FRONTAGE.lots.repair.walls;
  const halfW = lot.width * 0.5;
  const h = slab + lot.wallHeight;
  const bayLo = 2.16 - 3.06;
  const bayHi = 2.16 + 3.06;
  const bayH = 2.84;
  const sideLo = -4.43 - 0.6;
  const sideHi = -4.43 + 0.6;
  const sideH = 2.34;
  const solids: BuildingSolid[] = [
    lotBox(lot, -halfW, halfW, -lot.depth, -lot.depth + wT, 0, h),
    lotBox(lot, -halfW, -halfW + wT, -lot.depth + wT, -wT, 0, h),
    lotBox(lot, halfW - wT, halfW, -lot.depth + wT, -wT, 0, h),
    lotBox(lot, -halfW, sideLo, -wT, 0, 0, h),
    lotBox(lot, sideLo, sideHi, -wT, 0, slab + sideH, h),
    lotBox(lot, sideHi, bayLo, -wT, 0, 0, h),
    lotBox(lot, bayLo, bayHi, -wT, 0, slab + bayH, h),
    lotBox(lot, bayHi, halfW, -wT, 0, 0, h),
    lotBox(lot, -halfW - 0.24, halfW + 0.24, -lot.depth - 0.24, 0.24, h - 0.24, h + 0.1),
    lotBox(lot, -5.8, -1.6, -lot.depth + wT, -lot.depth + wT + 0.9, slab, slab + 0.98),
  ];
  const bayPt = openingFrontPoint(lot, 2.16, -0.14);
  const sidePt = openingFrontPoint(lot, -4.43, -0.14);
  const bayDoor: DoorInput = {
    tag: 'latigo:repair:bay',
    kind: 'rollup',
    label: 'Latigo Repair Bay Door',
    x: bayPt.x,
    y: slab,
    z: bayPt.z,
    yaw: LATIGO_FRONTAGE.yaw,
    width: 6.08,
    height: bayH - 0.04,
    thickness: 0.12,
    openSeconds: 0.65,
    interactRadius: 4.0,
    style: 'shutter',
    color: 0x607071,
    trimColor: 0x3f4a42,
  };
  const sideDoor: DoorInput = {
    tag: 'latigo:repair:office',
    kind: 'hinged',
    label: 'Latigo Repair Door',
    x: sidePt.x,
    y: slab,
    z: sidePt.z,
    yaw: LATIGO_FRONTAGE.yaw,
    width: 1.14,
    height: sideH - 0.04,
    thickness: 0.09,
    hingeSide: -1,
    swingDir: -1,
    style: 'wood',
    color: 0x4b5c5e,
    trimColor: 0x3f4a42,
  };
  return { lot, solids, doors: [bayDoor, sideDoor], door: bayDoor };
}

export function planLatigoCottageInterior(lot: OpeningLot = LATIGO_LOTS[2]): LatigoInteriorLayout {
  const slab = LATIGO_FRONTAGE.slabY;
  const wT = LATIGO_FRONTAGE.lots.cottage.walls;
  const halfW = lot.width * 0.5;
  const h = slab + lot.wallHeight;
  const dLo = 2.27 - 0.62;
  const dHi = 2.27 + 0.62;
  const dH = 2.22;
  const solids: BuildingSolid[] = [
    lotBox(lot, -halfW, halfW, -lot.depth, -lot.depth + wT, 0, h),
    lotBox(lot, -halfW, -halfW + wT, -lot.depth + wT, -wT, 0, h),
    lotBox(lot, halfW - wT, halfW, -lot.depth + wT, -wT, 0, h),
    lotBox(lot, -halfW, dLo, -wT, 0, 0, h),
    lotBox(lot, dLo, dHi, -wT, 0, slab + dH, h),
    lotBox(lot, dHi, halfW, -wT, 0, 0, h),
    lotBox(lot, -halfW - 0.24, halfW + 0.24, -lot.depth - 0.24, 0.24, h - 0.22, h + 0.1),
    lotBox(lot, -0.35, -0.15, -lot.depth + wT, -2.5, slab, h - 0.22),
    lotBox(lot, -4.6, -2.2, -5.8, -4.8, slab, slab + 0.88),
  ];
  const entry = openingFrontPoint(lot, 2.27, -0.11);
  const door: DoorInput = {
    tag: 'latigo:cottage',
    kind: 'hinged',
    label: 'Latigo Cottage Front Door',
    x: entry.x,
    y: slab,
    z: entry.z,
    yaw: LATIGO_FRONTAGE.yaw,
    width: 1.18,
    height: dH - 0.04,
    thickness: 0.09,
    hingeSide: -1,
    swingDir: -1,
    style: 'wood',
    color: 0x7b563b,
    trimColor: 0xe0d5b6,
  };
  return { lot, solids, doors: [door], door };
}

export function planLatigoInterior(lot: OpeningLot): LatigoInteriorLayout {
  if (lot.use === 'coffee') return planLatigoCoffeeInterior(lot);
  if (lot.use === 'repair') return planLatigoRepairInterior(lot);
  return planLatigoCottageInterior(lot);
}
