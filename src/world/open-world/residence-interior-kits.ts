import * as THREE from 'three';
import type { HouseMass } from '../../../sim/world/neighborhoods.ts';
import type { FurnitureFinish } from './furniture-form.ts';
import { bed, cabinet, chair, drawers, fridge, kitchen, PIECE, plant, sofa, table, television } from './furniture-pieces.ts';
import { RESIDENCE_INTERIOR, RESIDENCE_LAYOUTS, type ResidenceInterior } from '../../../sim/world/residence-interiors.ts';

export type ResBucket = 'matte' | 'metal' | 'lamps' | FurnitureFinish;

export interface ResTurn {
  readonly yaw?: number;
  readonly pitch?: number;
}

export type ResPut = (
  bucket: ResBucket,
  u: number,
  y: number,
  w: number,
  sx: number,
  sy: number,
  sz: number,
  color: number,
  extra?: number | ResTurn,
) => void;

export interface ResRoomBox {
  readonly bucket: ResBucket;
  readonly matrix: THREE.Matrix4;
  readonly color: number;
}

const KIT = {
  woodDark: 0x4b3526,
  woodMid: 0x7d593d,
  woodLight: 0xba956b,
  steel: 0x9aa4ac,
  darkMetal: 0x33383d,
  toolRed: 0xc43c2e,
  garageDoors: 0x6c7478,
  pegboard: 0x4b5359,
  tireBlack: 0x26282b,
  brass: 0xc8a464,
  lampWarm: 0xffe4b8,
  artPalette: [0xc95a42, 0x2e6d88, 0xdba948, 0x4c735a, 0x8a5b72],
  books: [0x9e3b33, 0x2f5f7a, 0x4b7752, 0xc9963a],
} as const;

const pos = new THREE.Vector3();
const quat = new THREE.Quaternion();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const scl = new THREE.Vector3();
const mat4 = new THREE.Matrix4();

function composeStepped(x: number, y: number, z: number, yaw: number, w: number, h: number, d: number, pitch = 0): THREE.Matrix4 {
  pos.set(x, y, z);
  quat.setFromEuler(euler.set(pitch, yaw, 0));
  scl.set(w, h, d);
  return mat4.compose(pos, quat, scl).clone();
}

export function emitResidenceSteppedStairs(entry: ResidenceInterior, boxes: ResRoomBox[]): void {
  const steps = 12;
  for (const r of entry.ramps) {
    const stepRise = r.height / steps;
    const stepRun = r.length / steps;
    for (let i = 0; i < steps; i++) {
      const frac = (i + 0.5) / steps - 0.5;
      const along = frac * r.length;
      const sx = r.x + along * r.sin;
      const sz = r.z + along * r.cos;
      const sy = r.baseY + (i + 1) * stepRise - 0.025;
      boxes.push({
        bucket: 'matte',
        matrix: composeStepped(sx, sy, sz, r.yaw, r.width, 0.05, stepRun + 0.04),
        color: KIT.woodLight,
      });
      boxes.push({
        bucket: 'matte',
        matrix: composeStepped(sx - stepRun * 0.45 * r.sin, sy - stepRise * 0.5, sz - stepRun * 0.45 * r.cos, r.yaw, r.width - 0.04, stepRise, 0.03),
        color: KIT.woodDark,
      });
    }
    const pitch = Math.atan2(r.height, r.length);
    const len = Math.hypot(r.length, r.height);
    for (const side of [-1, 1]) {
      const off = side * (r.width * 0.5 + 0.03);
      const ux = off * r.cos;
      const uz = -off * r.sin;
      boxes.push({
        bucket: 'matte',
        matrix: composeStepped(r.x + ux, r.baseY + r.height * 0.5 - 0.06, r.z + uz, r.yaw, 0.06, 0.2, len, -pitch),
        color: KIT.woodDark,
      });
      boxes.push({
        bucket: 'matte',
        matrix: composeStepped(r.x + ux, r.baseY + r.height * 0.5 + 0.88, r.z + uz, r.yaw, 0.05, 0.05, len, -pitch),
        color: KIT.woodMid,
      });
      for (const pf of [-0.45, 0, 0.45]) {
        const px = r.x + ux + pf * r.length * r.sin;
        const pz = r.z + uz + pf * r.length * r.cos;
        const py = r.baseY + (pf + 0.5) * r.height + 0.44;
        boxes.push({
          bucket: 'metal',
          matrix: composeStepped(px, py, pz, r.yaw, 0.032, 0.88, 0.032),
          color: KIT.darkMetal,
        });
      }
    }
  }
}

export function furnishMainFloor(
  put: ResPut,
  main: HouseMass,
  entry: ResidenceInterior,
  sofaColor: number,
  rugColor: number,
  pick: number,
): void {
  const wt = RESIDENCE_INTERIOR.wall;
  const floorY = RESIDENCE_INTERIOR.floorY;
  const uMid = (main.u0 + main.u1) * 0.5;
  const wMid = (main.back + main.front) * 0.5;
  const spanU = main.u1 - main.u0;
  const spanW = main.front - main.back;
  const backW = main.back + wt;
  const artCol = KIT.artPalette[pick % KIT.artPalette.length] ?? KIT.artPalette[0];

  const cabinets = PIECE.kitchens[pick % PIECE.kitchens.length] ?? PIECE.kitchens[0];

  if (spanU > 6.5 && spanW > 6.5) {
    kitchen(put, { u: uMid, w: backW + 0.42, floor: floorY, facing: 1 }, 2.8, cabinets, true);
    fridge(put, { u: uMid + 1.95, w: backW + 0.48, floor: floorY, facing: 1 }, 0.82, 0.78, 1.9);

    const sofaU = uMid - 1.45;
    const sofaW = wMid + 1.35;
    put('fabric', sofaU, floorY + 0.038, sofaW - 0.55, 2.9, 0.026, 2.1, rugColor);
    sofa(put, { u: sofaU, w: sofaW, floor: floorY, facing: -1 }, 2.25, 0.84, sofaColor, rugColor);
    table(put, { u: sofaU, w: sofaW - 0.95, floor: floorY, facing: 1 }, 1.15, 0.62, 0.41, KIT.woodLight);

    const tvW = sofaW - 2.35;
    if (tvW > backW + 1.4) television(put, { u: sofaU, w: tvW, floor: floorY, facing: 1 }, 1.32, 1.65, KIT.woodMid);

    put('metal', sofaU + 1.45, floorY + 0.045, sofaW + 0.15, 0.28, 0.04, 0.28, KIT.brass);
    put('metal', sofaU + 1.45, floorY + 0.755, sofaW + 0.15, 0.04, 1.38, 0.04, KIT.brass);
    put('lamps', sofaU + 1.45, floorY + 1.56, sofaW + 0.15, 0.34, 0.24, 0.34, KIT.lampWarm, floorY);

    if (spanU > 9.5) {
      const dinU = main.u1 - wt - 1.85;
      const dinW = wMid - 0.4;
      table(put, { u: dinU, w: dinW, floor: floorY, facing: 1 }, 1.65, 0.95, 0.77, KIT.woodMid);
      for (const facing of [-1, 1] as const) {
        for (const cu of [-0.45, 0.45]) chair(put, { u: dinU + cu, w: dinW - facing * 0.72, floor: floorY, facing }, KIT.woodDark, sofaColor);
      }
    }
  }

  put('matte', main.u0 + wt + 0.12, floorY + 1.68, wMid, 0.04, 0.84, 1.15, KIT.woodDark);
  put('matte', main.u0 + wt + 0.15, floorY + 1.68, wMid, 0.03, 0.72, 1.0, artCol);

  const layout = RESIDENCE_LAYOUTS[entry.lot.style];
  if (!layout.stair) {
    plant(put, { u: main.u0 + wt + 0.55, w: main.front - wt - 0.55, floor: floorY, facing: 1 });
  }
}

export function furnishUpperFloor(
  put: ResPut,
  m2: HouseMass,
  y2: number,
  stU0: number,
  stU1: number,
  stairBack: number,
  stairFront: number,
  bedColor: number,
  rugColor: number,
  pick: number,
): void {
  const wt = RESIDENCE_INTERIOR.wall;
  const uMax = m2.u1 - wt;
  const wMin = m2.back + wt;
  const wMax = m2.front - wt;

  put('matte', stU1 + 0.04, y2 + 0.5, (stairBack + stairFront) * 0.5, 0.06, 0.96, stairFront - stairBack, KIT.woodDark);
  put('matte', (stU0 + stU1) * 0.5, y2 + 0.5, stairFront + 0.04, stU1 - stU0, 0.96, 0.06, KIT.woodDark);

  if (uMax - stU1 > 2.6) {
    const bedU = (stU1 + uMax) * 0.5;
    const bedW = wMin + 1.45;
    const roomSpanU = uMax - stU1;
    put('fabric', bedU, y2 + 0.042, bedW + 0.4, Math.min(2.7, roomSpanU - 0.25), 0.026, 2.4, rugColor);
    bed(put, { u: bedU, w: bedW, floor: y2, facing: 1 }, 2, 2.2, bedColor, rugColor);
    if (roomSpanU > 3.3) {
      for (const side of [-1, 1]) {
        drawers(put, { u: bedU + side * 1.32, w: wMin + 0.62, floor: y2, facing: 1 }, 0.48, 0.44, 0.58, 2, KIT.woodMid);
        put('metal', bedU + side * 1.32, y2 + 0.605, wMin + 0.62, 0.08, 0.05, 0.08, KIT.brass);
        put('lamps', bedU + side * 1.32, y2 + 0.74, wMin + 0.62, 0.22, 0.24, 0.22, KIT.lampWarm, y2);
      }
    }
    if (wMax - wMin > 5.2) {
      drawers(put, { u: bedU, w: wMax - 0.48, floor: y2, facing: -1 }, 1.45, 0.48, 0.88, 3, KIT.woodMid);
      const artCol = KIT.artPalette[(pick + 2) % KIT.artPalette.length] ?? KIT.artPalette[0];
      put('matte', uMax - 0.1, y2 + 1.62, (wMin + wMax) * 0.5, 0.04, 0.78, 1.05, KIT.woodDark);
      put('matte', uMax - 0.13, y2 + 1.62, (wMin + wMax) * 0.5, 0.03, 0.66, 0.92, artCol);
    }
  }
}

export function furnishApartmentSuites(
  put: ResPut,
  sofaColor: number,
  bedColor: number,
  rugColor: number,
  pick: number,
): void {
  const floorY = RESIDENCE_INTERIOR.floorY;
  const artCol = KIT.artPalette[(pick + 1) % KIT.artPalette.length] ?? KIT.artPalette[0];
  for (const side of [-1, 1]) {
    put('fabric', side * 7.8, floorY + 0.038, -4.4, 3.6, 0.026, 2.4, rugColor);
    sofa(put, { u: side * 8, w: -5.3, floor: floorY, facing: 1 }, 3.2, 0.88, sofaColor, rugColor);
    table(put, { u: side * 8, w: -3.6, floor: floorY, facing: 1 }, 1.7, 0.78, 0.49, KIT.woodDark);
    television(put, { u: side * 8, w: -1.5, floor: floorY, facing: -1 }, 1.28, 1.6, KIT.woodMid);
    bed(put, { u: side * 7.2, w: -9.2, floor: floorY, facing: 1 }, 2, 2.1, bedColor, rugColor);
    drawers(put, { u: side * 5.7, w: -9.9, floor: floorY, facing: 1 }, 0.48, 0.44, 0.58, 2, KIT.woodMid);
    put('metal', side * 5.7, floorY + 0.605, -9.9, 0.08, 0.05, 0.08, KIT.brass);
    put('lamps', side * 5.7, floorY + 0.74, -9.9, 0.24, 0.24, 0.24, KIT.lampWarm, floorY);
    kitchen(put, { u: side * 4.05, w: -10.8, floor: floorY, facing: 1 }, 1.85, PIECE.kitchens[pick % PIECE.kitchens.length] ?? PIECE.kitchens[0], false);
    fridge(put, { u: side * 2.58, w: -10.8, floor: floorY, facing: 1 }, 0.72, 0.72, 1.85);
    put('matte', side * 11.6, floorY + 1.56, -5.3, 0.04, 0.82, 1.1, KIT.woodDark);
    put('matte', side * 11.57, floorY + 1.56, -5.3, 0.03, 0.7, 0.96, artCol);
  }
}

export function furnishResidentialGarage(put: ResPut, garage: HouseMass, floorTop: number): void {
  const wt = RESIDENCE_INTERIOR.wall;
  const gMid = (garage.u0 + garage.u1) * 0.5;
  const benchW = garage.u1 - garage.u0 - wt * 2 - 0.8;
  const backW = garage.back + wt;
  cabinet(put, { u: gMid, w: backW + 0.38, floor: floorTop, facing: 1 }, benchW, 0.64, 0.86, KIT.garageDoors);
  put('joinery', gMid, floorTop + 0.89, backW + 0.38, benchW + 0.08, 0.06, 0.7, KIT.woodLight);
  put('metal', gMid, floorTop + 1.48, backW + 0.025, Math.min(2.2, benchW * 0.7), 0.78, 0.05, KIT.pegboard);
  const chestU = garage.u1 - wt - 0.27, chestW = (garage.back + garage.front) * 0.5;
  put('metal', chestU, floorTop + 0.56, chestW, 0.52, 0.96, 0.92, KIT.toolRed);
  for (let row = 0; row < 5; row++) {
    put('metal', chestU - 0.265, floorTop + 0.2 + row * 0.18, chestW, 0.026, 0.165, 0.86, KIT.toolRed);
    put('metal', chestU - 0.288, floorTop + 0.24 + row * 0.18, chestW, 0.02, 0.02, 0.7, KIT.steel);
  }
  for (const end of [-1, 1]) put('metal', chestU, floorTop + 0.04, chestW + end * 0.36, 0.36, 0.08, 0.08, KIT.darkMetal);
  for (let ty = 0; ty < 3; ty++) {
    put('fabric', garage.u1 - wt - 0.3, floorTop + 0.12 + ty * 0.24, backW + 1.35, 0.58, 0.24, 0.58, KIT.tireBlack);
  }
  for (let row = 0; row < 2; row++) {
    const shelfU = garage.u1 - wt - 0.22, shelfY = floorTop + 1.28 + row * 0.55;
    put('metal', shelfU, shelfY, backW + 1.4, 0.44, 0.05, 1.45, KIT.steel);
    for (let bin = 0; bin < 3; bin++) {
      const tall = 0.22 + ((bin + row) % 3) * 0.05;
      put('joinery', shelfU, shelfY + 0.025 + tall / 2, backW + 0.95 + bin * 0.45, 0.34, tall, 0.38, KIT.books[(bin + row) % KIT.books.length] ?? KIT.steel);
      put('joinery', shelfU, shelfY + 0.035 + tall, backW + 0.95 + bin * 0.45, 0.36, 0.03, 0.4, KIT.darkMetal);
    }
  }
}
