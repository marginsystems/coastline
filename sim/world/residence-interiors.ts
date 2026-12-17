import { M } from '../dmath.ts';
import type { FloorPad } from './commercial-layout.ts';
import type { DoorInput } from './doors.ts';
import { HOUSE_PLANS, type HouseLot, type HouseMass, type HouseStyle } from './neighborhoods.ts';
import { makeSlopedRamp, type SlopedRamp } from './roof-geometry.ts';
import type { BuildingSolid } from './storefront.ts';
import type { Block } from './world.ts';

export const RESIDENCE_INTERIOR = {
  wall: 0.24,
  slab: 0.22,
  floorY: 0.12,
  floorTopY: 0.145,
  garageFloorTopY: 0.075,
  doorWidth: 1.04,
  doorHeight: 2.12,
  interiorDoorWidth: 1.0,
  interiorDoorHeight: 2.1,
  apartmentSuiteDoorW: -3.8,
  stairWidth: 1.15,
  stairLength: 3.4,
  elevatorInteractRadius: 2.8,
} as const;

export interface ResidenceDoorSpec {
  readonly part: HouseMass['part'];
  readonly u: number;
  readonly front: number;
  readonly step: number;
  readonly width: number;
  readonly height: number;
}

export interface ResidenceGarageSpec {
  readonly width: number;
  readonly height: number;
}

export interface ResidenceStyleLayout {
  readonly door: ResidenceDoorSpec;
  readonly garage: ResidenceGarageSpec | null;
  readonly secondFloorY: number | null;
  readonly stair: { readonly u: number; readonly back: number; readonly front: number } | null;
  readonly apartments: boolean;
}

export const RESIDENCE_LAYOUTS: Readonly<Record<HouseStyle, ResidenceStyleLayout>> = {
  stucco: {
    door: { part: 'main', u: -1.4, front: 0, step: 0.16, width: 1.04, height: 2.12 },
    garage: { width: 4.4, height: 2.25 },
    secondFloorY: 3.0,
    stair: { u: -6.4, back: -8.6, front: -4.8 },
    apartments: false,
  },
  craftsman: {
    door: { part: 'main', u: -2.4, front: 0, step: 0.34, width: 1.04, height: 2.12 },
    garage: { width: 3.5, height: 2.15 },
    secondFloorY: null,
    stair: null,
    apartments: false,
  },
  modern: {
    door: { part: 'main', u: 0.6, front: -1.4, step: 0.16, width: 1.04, height: 2.12 },
    garage: { width: 4.7, height: 2.3 },
    secondFloorY: 3.1,
    stair: { u: -6.5, back: -8.6, front: -4.8 },
    apartments: false,
  },
  cottage: {
    door: { part: 'main', u: 0.4, front: -1.6, step: 0.16, width: 1.04, height: 2.12 },
    garage: { width: 3.1, height: 2.1 },
    secondFloorY: null,
    stair: null,
    apartments: false,
  },
  spanish: {
    door: { part: 'upper', u: -2.0, front: -2.2, step: 0.16, width: 1.04, height: 2.12 },
    garage: { width: 4.5, height: 2.25 },
    secondFloorY: null,
    stair: null,
    apartments: false,
  },
  ranch: {
    door: { part: 'main', u: -1.0, front: 0, step: 0.16, width: 1.04, height: 2.12 },
    garage: { width: 4.9, height: 2.2 },
    secondFloorY: null,
    stair: null,
    apartments: false,
  },
  duplex: {
    door: { part: 'wing', u: 1.2, front: -0.8, step: 0.16, width: 1.04, height: 2.12 },
    garage: { width: 3.9, height: 2.2 },
    secondFloorY: 3.0,
    stair: { u: -6.0, back: -9.0, front: -5.2 },
    apartments: false,
  },
  colonial: {
    door: { part: 'main', u: -2.6, front: 0, step: 0.3, width: 1.04, height: 2.12 },
    garage: { width: 4.2, height: 2.2 },
    secondFloorY: 2.95,
    stair: { u: -6.6, back: -7.8, front: -4.0 },
    apartments: false,
  },
  apartments: {
    door: { part: 'main', u: 0, front: 0.5, step: 0.16, width: 1.04, height: 2.12 },
    garage: null,
    secondFloorY: null,
    stair: null,
    apartments: true,
  },
};

export interface ResidenceInterior {
  readonly lot: HouseLot;
  readonly lotIndex: number;
  readonly frontDoorTag: string;
  readonly garageDoorTag: string | null;
  readonly interiorDoorTags: readonly string[];
  readonly garagePassW: number | null;
  readonly lobbyElevTag: string | null;
  readonly roofElevTag: string | null;
  readonly lobbyElevPos: { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number } | null;
  readonly roofElevPos: { readonly x: number; readonly y: number; readonly z: number; readonly yaw: number } | null;
  readonly ramps: readonly SlopedRamp[];
}

export interface ResidenceInteriorsPlan {
  readonly byBlock: ReadonlyMap<Block, { readonly solids: readonly BuildingSolid[] }>;
  readonly lots: readonly ResidenceInterior[];
  readonly doors: readonly DoorInput[];
  readonly ramps: readonly SlopedRamp[];
  readonly floors: readonly FloorPad[];
  readonly floorsByBlock: ReadonlyMap<Block, readonly FloorPad[]>;
}

interface LotTransform {
  readonly lot: HouseLot;
  readonly flip: number;
  readonly scale: number;
  readonly cos: number;
  readonly sin: number;
}

interface SideOpening {
  readonly w: number;
  readonly half: number;
  readonly bot: number;
  readonly top: number;
}

function makeTransform(lot: HouseLot): LotTransform {
  return {
    lot,
    flip: lot.mirrored ? -1 : 1,
    scale: lot.scale,
    cos: M.cos(lot.yaw),
    sin: M.sin(lot.yaw),
  };
}

export function lotLocalToWorld(lot: HouseLot, u: number, w: number): { readonly x: number; readonly z: number } {
  const flip = lot.mirrored ? -1 : 1;
  const su = u * flip * lot.scale;
  const sw = w * lot.scale;
  const cos = M.cos(lot.yaw);
  const sin = M.sin(lot.yaw);
  return { x: lot.x + su * cos + sw * sin, z: lot.z - su * sin + sw * cos };
}

function solidLocal(t: LotTransform, u0: number, u1: number, w0: number, w1: number, minY: number, maxY: number): BuildingSolid {
  const su0 = u0 * t.flip * t.scale;
  const su1 = u1 * t.flip * t.scale;
  const sw0 = w0 * t.scale;
  const sw1 = w1 * t.scale;
  const x0 = t.lot.x + su0 * t.cos + sw0 * t.sin;
  const x1 = t.lot.x + su1 * t.cos + sw1 * t.sin;
  const z0 = t.lot.z - su0 * t.sin + sw0 * t.cos;
  const z1 = t.lot.z - su1 * t.sin + sw1 * t.cos;
  return {
    minX: Math.min(x0, x1),
    maxX: Math.max(x0, x1),
    minZ: Math.min(z0, z1),
    maxZ: Math.max(z0, z1),
    minY,
    maxY,
  };
}

function emitWallWithOpening(
  out: BuildingSolid[],
  t: LotTransform,
  u0: number,
  u1: number,
  w0: number,
  w1: number,
  minY: number,
  maxY: number,
  opLo: number,
  opHi: number,
  opBot: number,
  opTop: number,
): void {
  const lo = Math.max(u0, opLo);
  const hi = Math.min(u1, opHi);
  if (lo > u0 + 0.04) out.push(solidLocal(t, u0, lo, w0, w1, minY, maxY));
  if (u1 > hi + 0.04) out.push(solidLocal(t, hi, u1, w0, w1, minY, maxY));
  if (hi > lo + 0.04) {
    if (opBot > minY + 0.04) out.push(solidLocal(t, lo, hi, w0, w1, minY, opBot));
    if (maxY > opTop + 0.04) out.push(solidLocal(t, lo, hi, w0, w1, opTop, maxY));
  }
}

function emitWallAlongW(
  out: BuildingSolid[],
  t: LotTransform,
  u0: number,
  u1: number,
  w0: number,
  w1: number,
  minY: number,
  maxY: number,
  op: SideOpening,
): void {
  const lo = Math.max(w0, op.w - op.half);
  const hi = Math.min(w1, op.w + op.half);
  if (lo > w0 + 0.04) out.push(solidLocal(t, u0, u1, w0, lo, minY, maxY));
  if (w1 > hi + 0.04) out.push(solidLocal(t, u0, u1, hi, w1, minY, maxY));
  if (hi > lo + 0.04) {
    if (op.bot > minY + 0.04) out.push(solidLocal(t, u0, u1, lo, hi, minY, op.bot));
    if (maxY > op.top + 0.04) out.push(solidLocal(t, u0, u1, lo, hi, op.top, maxY));
  }
}

function buildHollowMass(
  out: BuildingSolid[],
  t: LotTransform,
  mass: HouseMass,
  frontOp: { readonly u: number; readonly half: number; readonly bot: number; readonly top: number } | null,
  skipBack = false,
  skipLeft = false,
  skipRight = false,
  minY = 0,
  skipRoof = false,
  leftOp: SideOpening | null = null,
  rightOp: SideOpening | null = null,
): void {
  const wt = RESIDENCE_INTERIOR.wall;
  const { u0, u1, back, front, height } = mass;
  const wStart = skipBack ? back : back + wt;
  if (!skipBack) out.push(solidLocal(t, u0, u1, back, back + wt, minY, height));
  if (!skipLeft) {
    if (leftOp) emitWallAlongW(out, t, u0, u0 + wt, wStart, front - wt, minY, height, leftOp);
    else out.push(solidLocal(t, u0, u0 + wt, wStart, front - wt, minY, height));
  }
  if (!skipRight) {
    if (rightOp) emitWallAlongW(out, t, u1 - wt, u1, wStart, front - wt, minY, height, rightOp);
    else out.push(solidLocal(t, u1 - wt, u1, wStart, front - wt, minY, height));
  }
  if (frontOp) {
    emitWallWithOpening(out, t, u0, u1, front - wt, front, minY, height, frontOp.u - frontOp.half, frontOp.u + frontOp.half, frontOp.bot, frontOp.top);
  } else {
    out.push(solidLocal(t, u0, u1, front - wt, front, minY, height));
  }
  if (!skipRoof) out.push(solidLocal(t, u0, u1, back, front, height - RESIDENCE_INTERIOR.slab, height));
}

function computeGaragePassW(adjoin: HouseMass | undefined, garage: HouseMass | undefined): number | null {
  if (!adjoin || !garage) return null;
  if (Math.abs(adjoin.u1 - garage.u0) > 0.05) return null;
  const wt = RESIDENCE_INTERIOR.wall;
  const wLo = Math.max(adjoin.back + wt + 1.25, garage.back + wt + 1.25);
  const wHi = Math.min(adjoin.front - wt - 0.9, garage.front - wt - 0.9);
  if (wHi - wLo < 1.15) return null;
  return (wLo + wHi) * 0.5;
}

function planSingleHouse(
  lot: HouseLot,
  lotIndex: number,
  lotBlocks: readonly Block[],
  byBlock: Map<Block, { readonly solids: readonly BuildingSolid[] }>,
  floorsByBlock: Map<Block, readonly FloorPad[]>,
  allFloors: FloorPad[],
  doors: DoorInput[],
  allRamps: SlopedRamp[],
): ResidenceInterior {
  const t = makeTransform(lot);
  const plan = HOUSE_PLANS[lot.style];
  const layout = RESIDENCE_LAYOUTS[lot.style];
  const wt = RESIDENCE_INTERIOR.wall;
  const floorY = RESIDENCE_INTERIOR.floorY;

  const blockByPart = new Map<HouseMass['part'], Block>();
  for (const b of lotBlocks) {
    if (b.residence) blockByPart.set(b.residence.part, b);
  }

  const massOf = (part: HouseMass['part']): HouseMass | undefined => plan.masses.find((m) => m.part === part);
  const main = massOf('main');
  const garage = massOf('garage');
  const wing = massOf('wing');
  const upper = massOf('upper');

  const partSolids = new Map<HouseMass['part'], BuildingSolid[]>();
  const getList = (p: HouseMass['part']): BuildingSolid[] => {
    const existing = partSolids.get(p);
    if (existing) return existing;
    const created: BuildingSolid[] = [];
    partSolids.set(p, created);
    return created;
  };

  const frontSpec = layout.door;
  const doorOp = { u: frontSpec.u, half: frontSpec.width * 0.5, bot: 0, top: frontSpec.step + frontSpec.height };

  const adjoinMass = lot.style === 'duplex' ? wing : main;
  const garagePassW = layout.garage ? computeGaragePassW(adjoinMass, garage) : null;
  const garagePassOp: SideOpening | null = garagePassW !== null
    ? { w: garagePassW, half: RESIDENCE_INTERIOR.interiorDoorWidth * 0.5, bot: 0, top: floorY + RESIDENCE_INTERIOR.interiorDoorHeight }
    : null;
  const mainRightOp = lot.style !== 'duplex' ? garagePassOp : null;
  const wingRightOp = lot.style === 'duplex' ? garagePassOp : null;

  const interiorDoorTags: string[] = [];

  if (main) {
    const ms = getList('main');
    if (lot.style === 'apartments') {
      buildHollowMass(ms, t, { ...main, height: 3.0 }, doorOp, false, false, false, 0);
      ms.push(solidLocal(t, -1.7, -0.52, 0, 0.5, 0, 3.0));
      ms.push(solidLocal(t, 0.52, 1.7, 0, 0.5, 0, 3.0));
      ms.push(solidLocal(t, -0.52, 0.52, 0, 0.5, 2.28, 3.0));
      ms.push(solidLocal(t, main.u0, main.u1, main.back, main.front, 3.0, main.height));
      const suiteOp: SideOpening = {
        w: RESIDENCE_INTERIOR.apartmentSuiteDoorW,
        half: RESIDENCE_INTERIOR.interiorDoorWidth * 0.5,
        bot: 0,
        top: floorY + RESIDENCE_INTERIOR.interiorDoorHeight,
      };
      emitWallAlongW(ms, t, -2.0, -1.76, main.back + wt, main.front - wt - 1.6, 0, 2.9, suiteOp);
      emitWallAlongW(ms, t, 1.76, 2.0, main.back + wt, main.front - wt - 1.6, 0, 2.9, suiteOp);
      ms.push(solidLocal(t, -9.8, -6.2, -5.8, -4.8, floorY, floorY + 0.92));
      ms.push(solidLocal(t, 6.2, 9.8, -5.8, -4.8, floorY, floorY + 0.92));
      for (const side of [-1, 1] as const) {
        const tag = `res-int:${lotIndex}:${side < 0 ? 'suite-l' : 'suite-r'}`;
        const p = lotLocalToWorld(lot, side * 1.88, RESIDENCE_INTERIOR.apartmentSuiteDoorW);
        interiorDoorTags.push(tag);
        doors.push({
          tag,
          kind: 'hinged',
          label: side < 0 ? 'West Apartment Door' : 'East Apartment Door',
          x: p.x,
          y: floorY,
          z: p.z,
          yaw: lot.yaw + M.PI * 0.5,
          width: RESIDENCE_INTERIOR.interiorDoorWidth * lot.scale,
          height: RESIDENCE_INTERIOR.interiorDoorHeight,
          thickness: 0.07,
          hingeSide: -1,
          swingDir: (side < 0) !== lot.mirrored ? 1 : -1,
          openSeconds: 0.36,
          interactRadius: 2.5,
          visual: 'external',
          style: 'wood',
        });
      }
    } else if (lot.style === 'cottage' && wing) {
      const mainOp = { u: frontSpec.u, half: frontSpec.width * 0.5, bot: 0, top: frontSpec.step + frontSpec.height };
      ms.push(solidLocal(t, main.u0, main.u1, main.back, main.back + wt, 0, main.height));
      ms.push(solidLocal(t, main.u0, main.u0 + wt, main.back + wt, main.front, 0, main.height));
      ms.push(solidLocal(t, main.u1 - wt, main.u1, main.back + wt, main.front - wt, 0, main.height));
      emitWallWithOpening(ms, t, wing.u1 - wt, main.u1, main.front - wt, main.front, 0, main.height, mainOp.u - mainOp.half, mainOp.u + mainOp.half, 0, mainOp.top);
      ms.push(solidLocal(t, main.u0, main.u1, main.back, main.front, main.height - RESIDENCE_INTERIOR.slab, main.height));
      const ws = getList('wing');
      buildHollowMass(ws, t, wing, null, true, false, false, 0);
    } else if (lot.style === 'spanish' && wing && upper) {
      ms.push(solidLocal(t, main.u0, main.u1, main.back, main.back + wt, 0, main.height));
      ms.push(solidLocal(t, main.u0, main.u0 + wt, main.back + wt, main.front, 0, main.height));
      if (mainRightOp) emitWallAlongW(ms, t, main.u1 - wt, main.u1, main.back + wt, main.front - wt, 0, main.height, mainRightOp);
      else ms.push(solidLocal(t, main.u1 - wt, main.u1, main.back + wt, main.front - wt, 0, main.height));
      emitWallWithOpening(ms, t, wing.u1 - wt, main.u1, main.front - wt, main.front, 0, main.height, upper.u0 + wt, upper.u1 - wt, 0, 2.5);
      ms.push(solidLocal(t, main.u0, main.u1, main.back, main.front, main.height - RESIDENCE_INTERIOR.slab, main.height));
      buildHollowMass(getList('wing'), t, wing, null, true, false, false, 0);
      buildHollowMass(getList('upper'), t, upper, doorOp, true, false, false, 0);
    } else if (lot.style === 'duplex' && wing) {
      buildHollowMass(ms, t, main, null, false, false, true, 0);
      ms.push(solidLocal(t, main.u1 - wt, main.u1, main.back + wt, main.front - wt, 2.6, main.height));
      if (wing.back + wt > main.back + wt) {
        ms.push(solidLocal(t, main.u1 - wt, main.u1, main.back + wt, wing.back + wt, 0, 2.6));
      }
      if (main.front - wt > wing.front - wt) {
        ms.push(solidLocal(t, main.u1 - wt, main.u1, wing.front - wt, main.front - wt, 0, 2.6));
      }
      buildHollowMass(getList('wing'), t, wing, doorOp, false, true, false, 0, false, null, wingRightOp);
    } else if (lot.style === 'modern' && upper) {
      buildHollowMass(ms, t, main, doorOp, false, false, false, 0, true, null, mainRightOp);
      ms.push(solidLocal(t, upper.u1 - wt, main.u1, main.back, main.front, main.height - RESIDENCE_INTERIOR.slab, main.height));
      if (upper.back + wt > main.back + 0.05) {
        ms.push(solidLocal(t, main.u0, upper.u1 - wt, main.back, upper.back + wt, main.height - RESIDENCE_INTERIOR.slab, main.height));
      }
      buildHollowMass(getList('upper'), t, upper, null, false, false, false, 3.1);
    } else {
      buildHollowMass(ms, t, main, frontSpec.part === 'main' ? doorOp : null, false, false, false, 0, false, null, mainRightOp);
    }

    if (!layout.apartments) {
      const uMid = (main.u0 + main.u1) * 0.5;
      const backW = main.back + wt;
      if (main.u1 - main.u0 > 6.5 && main.front - main.back > 6.5) {
        ms.push(solidLocal(t, uMid - 1.4, uMid + 1.4, backW + 0.1, backW + 0.9, floorY, floorY + 0.94));
      }
      if (layout.secondFloorY && layout.stair) {
        const y2 = layout.secondFloorY;
        const st = layout.stair;
        const stHalf = RESIDENCE_INTERIOR.stairWidth * 0.5 + 0.08;
        const slabMass = lot.style === 'modern' && upper ? upper : main;
        const slabOut = lot.style === 'modern' && upper ? getList('upper') : ms;
        const uMin = slabMass.u0 + wt;
        const uMax = slabMass.u1 - wt;
        const wMin = slabMass.back + wt;
        const wMax = slabMass.front - wt;
        const stU0 = Math.max(uMin, st.u - stHalf);
        const stU1 = Math.min(uMax, st.u + stHalf);
        if (stU0 - uMin > 0.2) {
          slabOut.push(solidLocal(t, uMin, stU0, wMin, wMax, y2 - RESIDENCE_INTERIOR.slab, y2));
        }
        if (uMax - stU1 > 0.2) {
          slabOut.push(solidLocal(t, stU1, uMax, wMin, wMax, y2 - RESIDENCE_INTERIOR.slab, y2));
        }
        if (st.back - wMin > 0.2 && stU1 - stU0 > 0.2) {
          slabOut.push(solidLocal(t, stU0, stU1, wMin, st.back, y2 - RESIDENCE_INTERIOR.slab, y2));
        }
        if (wMax - st.front > 0.2 && stU1 - stU0 > 0.2) {
          slabOut.push(solidLocal(t, stU0, stU1, st.front, wMax, y2 - RESIDENCE_INTERIOR.slab, y2));
        }
      }
    }
  }

  if (garage && layout.garage) {
    const gs = getList('garage');
    const gMid = (garage.u0 + garage.u1) * 0.5;
    const gOp = { u: gMid, half: layout.garage.width * 0.5, bot: 0, top: layout.garage.height };
    buildHollowMass(gs, t, garage, gOp, false, false, false, 0, false, garagePassOp, null);
    gs.push(solidLocal(t, garage.u0 + wt + 0.4, garage.u1 - wt - 0.4, garage.back + wt + 0.05, garage.back + wt + 0.72, 0.06, 0.96));
    if (garagePassW !== null) {
      const tag = `res-int:${lotIndex}:garage`;
      const p = lotLocalToWorld(lot, garage.u0, garagePassW);
      interiorDoorTags.push(tag);
      doors.push({
        tag,
        kind: 'hinged',
        label: 'Garage Interior Door',
        x: p.x,
        y: floorY,
        z: p.z,
        yaw: lot.yaw + M.PI * 0.5,
        width: RESIDENCE_INTERIOR.interiorDoorWidth * lot.scale,
        height: RESIDENCE_INTERIOR.interiorDoorHeight,
        thickness: 0.07,
        hingeSide: -1,
        swingDir: lot.mirrored ? -1 : 1,
        openSeconds: 0.36,
        interactRadius: 2.5,
        visual: 'external',
        style: 'wood',
      });
    }
  }

  for (const [part, list] of partSolids) {
    const b = blockByPart.get(part);
    if (b) byBlock.set(b, { solids: list });
  }
  for (const b of lotBlocks) {
    if (!byBlock.has(b)) byBlock.set(b, { solids: [] });
  }
  for (const m of plan.masses) {
    const b = blockByPart.get(m.part);
    if (!b) continue;
    const isGarage = m.part === 'garage';
    const isElevatedOnly = m.part === 'upper' && lot.style === 'modern';
    if (isElevatedOnly) continue;
    const padSolid = solidLocal(t, m.u0, m.u1, m.back, isGarage ? m.front + 0.14 : m.front + 0.06, -0.1, isGarage ? RESIDENCE_INTERIOR.garageFloorTopY : RESIDENCE_INTERIOR.floorTopY);
    const pad: FloorPad = { minX: padSolid.minX, maxX: padSolid.maxX, minZ: padSolid.minZ, maxZ: padSolid.maxZ, topY: padSolid.maxY };
    allFloors.push(pad);
    const existing = floorsByBlock.get(b);
    floorsByBlock.set(b, existing ? [...existing, pad] : [pad]);
  }

  const lotRamps: SlopedRamp[] = [];
  if (layout.secondFloorY && layout.stair) {
    const st = layout.stair;
    const mid = lotLocalToWorld(lot, st.u, (st.back + st.front) * 0.5);
    const ramp = makeSlopedRamp(
      mid.x,
      mid.z,
      lot.yaw + M.PI,
      RESIDENCE_INTERIOR.stairWidth * lot.scale,
      (st.front - st.back) * lot.scale,
      floorY,
      layout.secondFloorY - floorY,
    );
    lotRamps.push(ramp);
    allRamps.push(ramp);
  }

  const frontDoorTag = `res-front:${lotIndex}`;
  const frontPos = lotLocalToWorld(lot, frontSpec.u, frontSpec.front + 0.04);
  doors.push({
    tag: frontDoorTag,
    kind: 'hinged',
    label: lot.style === 'apartments' ? 'Apartment Lobby Door' : 'Front Door',
    x: frontPos.x,
    y: frontSpec.step,
    z: frontPos.z,
    yaw: lot.yaw,
    width: frontSpec.width * lot.scale,
    height: frontSpec.height,
    thickness: 0.08,
    hingeSide: lot.mirrored ? 1 : -1,
    swingDir: -1,
    openSeconds: 0.4,
    interactRadius: 2.6,
    visual: 'external',
    style: 'wood',
  });

  let garageDoorTag: string | null = null;
  if (garage && layout.garage) {
    garageDoorTag = `res-garage:${lotIndex}`;
    const gMid = (garage.u0 + garage.u1) * 0.5;
    const gPos = lotLocalToWorld(lot, gMid, garage.front + 0.02);
    doors.push({
      tag: garageDoorTag,
      kind: 'rollup',
      label: 'Garage Door',
      x: gPos.x,
      y: 0.02,
      z: gPos.z,
      yaw: lot.yaw,
      width: layout.garage.width * lot.scale,
      height: layout.garage.height,
      thickness: 0.09,
      openSeconds: 0.72,
      interactRadius: 3.4,
      visual: 'external',
      style: 'shutter',
    });
  }

  let lobbyElevTag: string | null = null;
  let roofElevTag: string | null = null;
  let lobbyElevPos: ResidenceInterior['lobbyElevPos'] = null;
  let roofElevPos: ResidenceInterior['roofElevPos'] = null;
  if (layout.apartments && main) {
    lobbyElevTag = `res-elev-up:${lotIndex}`;
    roofElevTag = `res-elev-down:${lotIndex}`;
    const lob = lotLocalToWorld(lot, 0, main.back + wt + 0.16);
    const lobStand = lotLocalToWorld(lot, 0, main.back + wt + 1.5);
    const roof = lotLocalToWorld(lot, 0, -7.92);
    const roofStand = lotLocalToWorld(lot, 0, -6.4);
    lobbyElevPos = { x: lob.x, y: floorY, z: lob.z, yaw: lot.yaw };
    roofElevPos = { x: roof.x, y: main.height, z: roof.z, yaw: lot.yaw };
    doors.push(
      {
        tag: lobbyElevTag,
        kind: 'elevator',
        label: 'Take Elevator to Roof',
        x: lob.x,
        y: floorY,
        z: lob.z,
        yaw: lot.yaw,
        width: 1.4,
        height: 2.2,
        thickness: 0.12,
        interactRadius: RESIDENCE_INTERIOR.elevatorInteractRadius,
        visual: 'external',
        style: 'elevator',
        elevatorTarget: { x: roofStand.x, y: main.height + 0.06, z: roofStand.z, yaw: lot.yaw },
      },
      {
        tag: roofElevTag,
        kind: 'elevator',
        label: 'Take Elevator to Lobby',
        x: roof.x,
        y: main.height,
        z: roof.z,
        yaw: lot.yaw,
        width: 1.4,
        height: 2.2,
        thickness: 0.12,
        interactRadius: RESIDENCE_INTERIOR.elevatorInteractRadius,
        visual: 'external',
        style: 'elevator',
        elevatorTarget: { x: lobStand.x, y: floorY + 0.05, z: lobStand.z, yaw: lot.yaw },
      },
    );
  }

  return {
    lot,
    lotIndex,
    frontDoorTag,
    garageDoorTag,
    interiorDoorTags,
    garagePassW,
    lobbyElevTag,
    roofElevTag,
    lobbyElevPos,
    roofElevPos,
    ramps: lotRamps,
  };
}

export function planResidenceInteriors(
  lots: readonly HouseLot[],
  blocks: readonly Block[],
): ResidenceInteriorsPlan {
  const byBlock = new Map<Block, { readonly solids: readonly BuildingSolid[] }>();
  const floorsByBlock = new Map<Block, readonly FloorPad[]>();
  const floors: FloorPad[] = [];
  const planned: ResidenceInterior[] = [];
  const doors: DoorInput[] = [];
  const ramps: SlopedRamp[] = [];

  const resBlocks = blocks.filter((b) => b.residence !== undefined);
  let cursor = 0;
  for (let i = 0; i < lots.length; i++) {
    const lot = lots[i];
    if (!lot) continue;
    const count = lot.solids.length;
    const slice = resBlocks.slice(cursor, cursor + count);
    cursor += count;
    planned.push(planSingleHouse(lot, i, slice, byBlock, floorsByBlock, floors, doors, ramps));
  }

  return { byBlock, lots: planned, doors, ramps, floors, floorsByBlock };
}
