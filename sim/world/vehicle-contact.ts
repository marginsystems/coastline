import { clamp } from '../math.ts';
import { M } from '../dmath.ts';
import type { Surface } from './world.ts';

export const TYRES = {
  earthGravity: 9.81,
  surfaceGrip: { road: 1, grass: 0.69, sand: 0.66, water: 0.39 },
} as const;

export interface BoxOverlap {
  readonly nx: number;
  readonly nz: number;
  readonly overlap: number;
}

export function obbOverlap(
  ax: number, az: number, aYaw: number, aHalfW: number, aHalfL: number,
  bx: number, bz: number, bYaw: number, bHalfW: number, bHalfL: number,
): BoxOverlap | null {
  const aFx = Math.sin(aYaw), aFz = Math.cos(aYaw), aRx = aFz, aRz = -aFx;
  const bFx = Math.sin(bYaw), bFz = Math.cos(bYaw), bRx = bFz, bRz = -bFx;
  const dx = ax - bx, dz = az - bz;
  let minOverlap = Number.POSITIVE_INFINITY, bestNx = aRx, bestNz = aRz;
  for (let axis = 0; axis < 4; axis++) {
    const ux = axis === 0 ? aRx : axis === 1 ? aFx : axis === 2 ? bRx : bFx;
    const uz = axis === 0 ? aRz : axis === 1 ? aFz : axis === 2 ? bRz : bFz;
    const dist = Math.abs(dx * ux + dz * uz);
    const rA = aHalfW * Math.abs(aRx * ux + aRz * uz) + aHalfL * Math.abs(aFx * ux + aFz * uz);
    const rB = bHalfW * Math.abs(bRx * ux + bRz * uz) + bHalfL * Math.abs(bFx * ux + bFz * uz);
    const gap = rA + rB - dist;
    if (gap <= 1e-6) return null;
    if (gap < minOverlap) {
      minOverlap = gap;
      bestNx = ux;
      bestNz = uz;
    }
  }
  if (dx * bestNx + dz * bestNz < 0) {
    bestNx = -bestNx;
    bestNz = -bestNz;
  }
  return { nx: bestNx, nz: bestNz, overlap: minOverlap };
}

export interface Footprint {
  readonly yaw: number;
  readonly halfWidth: number;
  readonly halfLength: number;
  readonly clearance?: number;
}

export const hullReach = ({ yaw, halfWidth, halfLength }: Footprint, nx: number, nz: number): number => {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  return halfWidth * Math.abs(cos * nx - sin * nz) + halfLength * Math.abs(sin * nx + cos * nz);
};

export const VEHICLES = {
  coupe: { mass: 1380, halfWidth: 0.985, halfLength: 2.27, height: 1.28, wheelbase: 2.5, steerAngle: 0.62, dragArea: 0.70, friction: 1.04, rolling: 0.014, topSpeed: 52, boostTopSpeed: 68, curbScale: 1 },
  vantage: { mass: 1520, halfWidth: 1.09, halfLength: 2.27, height: 1.30, wheelbase: 2.82, steerAngle: 0.64, dragArea: 0.62, friction: 1.18, rolling: 0.012, topSpeed: 60, boostTopSpeed: 76, curbScale: 1.25 },
  gt4rs: { mass: 1415, halfWidth: 1.06, halfLength: 2.23, height: 1.24, wheelbase: 2.47, steerAngle: 0.66, dragArea: 0.59, friction: 1.26, rolling: 0.012, topSpeed: 63, boostTopSpeed: 80, curbScale: 1.30 },
  gts911: { mass: 1470, halfWidth: 0.99, halfLength: 2.26, height: 1.33, wheelbase: 2.43, steerAngle: 0.65, dragArea: 0.61, friction: 1.22, rolling: 0.012, topSpeed: 61, boostTopSpeed: 77, curbScale: 1.25 },
  gt: { mass: 1465, halfWidth: 1.00, halfLength: 2.26, height: 1.33, wheelbase: 2.39, steerAngle: 0.65, dragArea: 0.66, friction: 1.12, rolling: 0.013, topSpeed: 56, boostTopSpeed: 72, curbScale: 1.15 },
  suv: { mass: 2340, halfWidth: 1.07, halfLength: 2.41, height: 1.89, wheelbase: 2.89, steerAngle: 0.56, dragArea: 0.96, friction: 1.06, rolling: 0.016, topSpeed: 48, boostTopSpeed: 62, curbScale: 0.45 },
  supercar: { mass: 1385, halfWidth: 1.06, halfLength: 2.27, height: 1.25, wheelbase: 2.65, steerAngle: 0.63, dragArea: 0.61, friction: 1.22, rolling: 0.012, topSpeed: 62, boostTopSpeed: 78, curbScale: 1.35 },
  sedan: { mass: 1610, halfWidth: 0.98, halfLength: 2.46, height: 1.45, wheelbase: 2.74, steerAngle: 0.56, dragArea: 0.74, friction: 0.94, rolling: 0.016, topSpeed: 44, boostTopSpeed: 56, curbScale: 0.85 },
  ambulance: { mass: 2720, halfWidth: 1.085, halfLength: 2.65, height: 2.55, wheelbase: 3.35, steerAngle: 0.50, dragArea: 1.38, friction: 0.84, rolling: 0.022, topSpeed: 38, boostTopSpeed: 48, curbScale: 0.80 },
  cruiser: { mass: 1870, halfWidth: 0.93, halfLength: 2.55, height: 1.58, wheelbase: 2.82, steerAngle: 0.60, dragArea: 0.78, friction: 1.02, rolling: 0.015, topSpeed: 53, boostTopSpeed: 66, curbScale: 0.72 },
  jet: { mass: 2100, halfWidth: 1.55, halfLength: 3.10, height: 1.85, wheelbase: 3.20, steerAngle: 0.48, dragArea: 0.42, friction: 1.05, rolling: 0.011, topSpeed: 88, boostTopSpeed: 112, curbScale: 0.55 },
  cart: { mass: 420, halfWidth: 0.68, halfLength: 1.08, height: 1.18, wheelbase: 1.25, steerAngle: 0.78, dragArea: 0.56, friction: 0.96, rolling: 0.018, topSpeed: 42, boostTopSpeed: 64, curbScale: 1.10 },
  banana: { mass: 980, halfWidth: 0.86, halfLength: 2.55, height: 1.28, wheelbase: 2.55, steerAngle: 0.68, dragArea: 0.52, friction: 0.92, rolling: 0.012, topSpeed: 54, boostTopSpeed: 72, curbScale: 0.95 },
  duck: { mass: 1550, halfWidth: 1.12, halfLength: 2.18, height: 1.95, wheelbase: 2.25, steerAngle: 0.62, dragArea: 0.92, friction: 1.02, rolling: 0.015, topSpeed: 46, boostTopSpeed: 60, curbScale: 0.50 },
  ufo: { mass: 1850, halfWidth: 1.75, halfLength: 1.75, height: 1.75, wheelbase: 2.40, steerAngle: 0.72, dragArea: 0.40, friction: 1.10, rolling: 0.010, topSpeed: 74, boostTopSpeed: 96, curbScale: 0.35 },
  couch: { mass: 980, halfWidth: 1.18, halfLength: 1.55, height: 1.38, wheelbase: 2.05, steerAngle: 0.66, dragArea: 0.96, friction: 1.06, rolling: 0.016, topSpeed: 44, boostTopSpeed: 62, curbScale: 0.55 },
} as const;

export type VehicleKind = keyof typeof VEHICLES;

export function slideRetention(speed: number, drag: number, tyreAcceleration: number, dt: number): number {
  const scrub = tyreAcceleration * dt;
  return speed <= scrub ? 0 : Math.min(M.exp(-drag * dt), 1 - scrub / speed);
}

export function trafficSlideRetention(kind: 'sedan' | 'ambulance' | 'cruiser', speed: number, drag: number, dt: number, surface: Surface): number {
  return slideRetention(speed, drag, VEHICLES[kind].friction * TYRES.earthGravity * TYRES.surfaceGrip[surface], dt);
}

const CONTACT = { restitution: 0.08, bounceFrom: 3, friction: 0.24 } as const;

interface ContactBody {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

export function exchangeMomentum(a: ContactBody, b: ContactBody, massA: number, massB: number, hit: BoxOverlap): number {
  const { nx, nz, overlap } = hit;
  const shareA = massB / (massA + massB), shareB = massA / (massA + massB);
  a.x += nx * overlap * shareA; a.z += nz * overlap * shareA;
  b.x -= nx * overlap * shareB; b.z -= nz * overlap * shareB;
  const dx = a.vx - b.vx, dz = a.vz - b.vz;
  const closing = -(dx * nx + dz * nz);
  if (closing <= 0) return 0;
  const normal = closing * (closing > CONTACT.bounceFrom ? 1 + CONTACT.restitution : 1);
  const scrape = clamp(-(dx * nz - dz * nx), -CONTACT.friction * normal, CONTACT.friction * normal);
  const x = normal * nx + scrape * nz, z = normal * nz - scrape * nx;
  a.vx += x * shareA; a.vz += z * shareA;
  b.vx -= x * shareB; b.vz -= z * shareB;
  return closing;
}
