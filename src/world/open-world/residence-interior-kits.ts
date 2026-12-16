import * as THREE from 'three';
import type { HouseMass } from '../../../sim/world/neighborhoods.ts';
import { RESIDENCE_INTERIOR, RESIDENCE_LAYOUTS, type ResidenceInterior } from '../../../sim/world/residence-interiors.ts';

export type ResBucket = 'matte' | 'metal' | 'lamps';

export type ResPut = (
  bucket: ResBucket,
  u: number,
  y: number,
  w: number,
  sx: number,
  sy: number,
  sz: number,
  color: number,
  lampFloorY?: number,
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
  marble: 0xe3dfd4,
  steel: 0x9aa4ac,
  darkMetal: 0x33383d,
  toolRed: 0xc43c2e,
  tireBlack: 0x26282b,
  brass: 0xc8a464,
  cushion: 0xdfd5c5,
  tvScreen: 0x1c2128,
  lampWarm: 0xffe4b8,
  plantPot: 0x946a4d,
  plantLeaf: 0x3e6e48,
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

  if (spanU > 6.5 && spanW > 6.5) {
    put('matte', uMid, floorY + 0.46, backW + 0.48, 2.8, 0.9, 0.78, KIT.woodDark);
    put('matte', uMid, floorY + 0.94, backW + 0.48, 2.9, 0.06, 0.84, KIT.marble);
    put('matte', uMid - 0.55, floorY + 1.98, backW + 0.24, 1.7, 0.68, 0.36, KIT.woodMid);
    put('metal', uMid + 0.8, floorY + 0.99, backW + 0.46, 0.76, 0.05, 0.62, KIT.darkMetal);
    put('metal', uMid + 0.8, floorY + 1.98, backW + 0.3, 0.8, 0.42, 0.48, KIT.steel);
    put('metal', uMid + 1.95, floorY + 0.96, backW + 0.48, 0.82, 1.9, 0.78, KIT.steel);
    put('metal', uMid - 1.0, floorY + 0.99, backW + 0.46, 0.56, 0.04, 0.44, KIT.steel);

    const sofaU = uMid - 1.45;
    const sofaW = wMid + 1.35;
    put('matte', sofaU, floorY + 0.038, sofaW - 0.55, 2.9, 0.032, 2.1, rugColor);
    put('matte', sofaU, floorY + 0.26, sofaW, 2.25, 0.42, 0.84, sofaColor);
    put('matte', sofaU, floorY + 0.66, sofaW + 0.34, 2.25, 0.46, 0.16, sofaColor);
    for (const side of [-1, 1]) {
      put('matte', sofaU + side * 1.05, floorY + 0.48, sofaW, 0.16, 0.48, 0.82, sofaColor);
      put('matte', sofaU + side * 0.7, floorY + 0.6, sofaW + 0.18, 0.4, 0.34, 0.14, KIT.cushion);
    }
    put('matte', sofaU, floorY + 0.38, sofaW - 0.95, 1.15, 0.06, 0.62, KIT.woodLight);
    for (const sx of [-0.46, 0.46]) {
      for (const sz of [-0.22, 0.22]) {
        put('metal', sofaU + sx, floorY + 0.18, sofaW - 0.95 + sz, 0.05, 0.34, 0.05, KIT.darkMetal);
      }
    }

    const tvU = sofaU;
    const tvW = sofaW - 2.35;
    if (tvW > backW + 1.4) {
      put('matte', tvU, floorY + 0.3, tvW, 1.65, 0.52, 0.44, KIT.woodDark);
      put('metal', tvU, floorY + 0.94, tvW, 1.32, 0.72, 0.06, KIT.tvScreen);
      put('metal', tvU, floorY + 0.58, tvW, 0.26, 0.08, 0.2, KIT.darkMetal);
    }

    put('metal', sofaU + 1.45, floorY + 0.045, sofaW + 0.15, 0.28, 0.04, 0.28, KIT.brass);
    put('metal', sofaU + 1.45, floorY + 0.755, sofaW + 0.15, 0.04, 1.38, 0.04, KIT.brass);
    put('lamps', sofaU + 1.45, floorY + 1.56, sofaW + 0.15, 0.34, 0.24, 0.34, KIT.lampWarm, floorY);

    if (spanU > 9.5) {
      const dinU = main.u1 - wt - 1.85;
      const dinW = wMid - 0.4;
      put('matte', dinU, floorY + 0.74, dinW, 1.65, 0.06, 0.95, KIT.woodMid);
      for (const cx of [-0.68, 0.68]) {
        for (const cz of [-0.36, 0.36]) {
          put('matte', dinU + cx, floorY + 0.36, dinW + cz, 0.06, 0.72, 0.06, KIT.woodDark);
        }
      }
      for (const side of [-1, 1]) {
        for (const cu of [-0.45, 0.45]) {
          const seatU = dinU + cu;
          const seatW = dinW + side * 0.72;
          put('matte', seatU, floorY + 0.44, seatW, 0.42, 0.06, 0.4, KIT.woodLight);
          put('matte', seatU, floorY + 0.72, dinW + side * 0.9, 0.4, 0.5, 0.06, KIT.woodDark);
          for (const lu of [-0.16, 0.16]) {
            for (const lw of [-0.15, 0.15]) {
              put('matte', seatU + lu, floorY + 0.21, seatW + lw, 0.04, 0.42, 0.04, KIT.woodDark);
            }
          }
        }
      }
    }
  }

  put('matte', main.u0 + wt + 0.12, floorY + 1.68, wMid, 0.04, 0.84, 1.15, KIT.woodDark);
  put('matte', main.u0 + wt + 0.15, floorY + 1.68, wMid, 0.03, 0.72, 1.0, artCol);

  const layout = RESIDENCE_LAYOUTS[entry.lot.style];
  if (!layout.stair) {
    put('matte', main.u0 + wt + 0.55, floorY + 0.26, main.front - wt - 0.55, 0.34, 0.42, 0.34, KIT.plantPot);
    put('matte', main.u0 + wt + 0.55, floorY + 0.74, main.front - wt - 0.55, 0.56, 0.62, 0.56, KIT.plantLeaf);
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
    put('matte', bedU, y2 + 0.042, bedW + 0.4, Math.min(2.7, roomSpanU - 0.25), 0.032, 2.4, rugColor);
    put('matte', bedU, y2 + 0.26, bedW, 2.05, 0.36, 2.15, KIT.woodDark);
    put('matte', bedU, y2 + 0.48, bedW + 0.04, 1.92, 0.22, 2.02, bedColor);
    put('matte', bedU, y2 + 0.72, wMin + 0.32, 2.1, 0.92, 0.14, KIT.woodDark);
    for (const side of [-1, 1]) {
      put('matte', bedU + side * 0.48, y2 + 0.64, wMin + 0.65, 0.62, 0.14, 0.38, KIT.cushion);
      if (roomSpanU > 3.3) {
        put('matte', bedU + side * 1.32, y2 + 0.32, wMin + 0.62, 0.48, 0.54, 0.44, KIT.woodMid);
        put('lamps', bedU + side * 1.32, y2 + 0.74, wMin + 0.62, 0.22, 0.24, 0.22, KIT.lampWarm, y2);
      }
    }
    if (wMax - wMin > 5.2) {
      put('matte', bedU, y2 + 0.46, wMax - 0.48, 1.45, 0.86, 0.48, KIT.woodDark);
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
    put('matte', side * 7.8, floorY + 0.038, -4.4, 3.6, 0.032, 2.4, rugColor);
    put('matte', side * 8.0, floorY + 0.32, -5.3, 3.2, 0.48, 0.88, sofaColor);
    put('matte', side * 8.0, floorY + 0.72, -5.66, 3.2, 0.44, 0.16, sofaColor);
    put('matte', side * 8.0, floorY + 0.28, -3.6, 1.7, 0.42, 0.78, KIT.woodDark);
    put('matte', side * 8.0, floorY + 0.32, -1.5, 1.6, 0.52, 0.42, KIT.woodMid);
    put('metal', side * 8.0, floorY + 0.92, -1.5, 1.28, 0.68, 0.06, KIT.tvScreen);
    put('matte', side * 7.2, floorY + 0.34, -9.2, 2.0, 0.56, 2.1, bedColor);
    put('matte', side * 7.2, floorY + 0.76, -10.22, 2.06, 0.88, 0.14, KIT.woodDark);
    put('matte', side * 5.7, floorY + 0.32, -9.9, 0.48, 0.52, 0.44, KIT.woodMid);
    put('lamps', side * 5.7, floorY + 0.74, -9.9, 0.24, 0.24, 0.24, KIT.lampWarm, floorY);
    put('matte', side * 4.05, floorY + 0.46, -10.8, 1.85, 0.9, 0.68, KIT.woodDark);
    put('matte', side * 4.05, floorY + 0.94, -10.8, 1.93, 0.06, 0.74, KIT.marble);
    put('metal', side * 2.58, floorY + 0.96, -10.8, 0.72, 1.85, 0.72, KIT.steel);
    put('matte', side * 11.6, floorY + 1.56, -5.3, 0.04, 0.82, 1.1, KIT.woodDark);
    put('matte', side * 11.57, floorY + 1.56, -5.3, 0.03, 0.7, 0.96, artCol);
  }
}

export function furnishResidentialGarage(put: ResPut, garage: HouseMass, floorTop: number): void {
  const wt = RESIDENCE_INTERIOR.wall;
  const gMid = (garage.u0 + garage.u1) * 0.5;
  const benchW = garage.u1 - garage.u0 - wt * 2 - 0.8;
  const backW = garage.back + wt;
  put('metal', gMid, floorTop + 0.43, backW + 0.38, benchW, 0.86, 0.64, KIT.darkMetal);
  put('matte', gMid, floorTop + 0.89, backW + 0.38, benchW + 0.08, 0.06, 0.7, KIT.woodLight);
  put('metal', gMid, floorTop + 1.48, backW + 0.025, Math.min(2.2, benchW * 0.7), 0.78, 0.05, 0x4b5359);
  put('metal', garage.u1 - wt - 0.27, floorTop + 0.54, (garage.back + garage.front) * 0.5, 0.54, 1.08, 0.92, KIT.toolRed);
  for (let ty = 0; ty < 3; ty++) {
    put('matte', garage.u1 - wt - 0.3, floorTop + 0.12 + ty * 0.24, backW + 1.35, 0.58, 0.24, 0.58, KIT.tireBlack);
  }
  for (let row = 0; row < 2; row++) {
    put('metal', garage.u1 - wt - 0.22, floorTop + 1.28 + row * 0.55, backW + 1.4, 0.44, 0.05, 1.45, KIT.steel);
    put('matte', garage.u1 - wt - 0.22, floorTop + 1.455 + row * 0.55, backW + 1.4, 0.34, 0.3, 0.95, KIT.books[row % KIT.books.length] ?? 0x2f5f7a);
  }
}
