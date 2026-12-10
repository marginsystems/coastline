import { M } from '../dmath.ts';
import { lerp, smoothstep } from '../math.ts';
import { TOWN } from './town.ts';
import type { Garage } from './world.ts';

export const GARAGE_SITE = {
  back: 9,
  padRadius: 9,
  driveHalfWidth: 5.6,
  apronDoorWidth: 5.05,
  apronWallOverlap: 0.08,
  gradeY: -0.034,
} as const;

export function garageWall(garage: Garage): { x: number; z: number; yaw: number; span: number; depth: number } {
  const { minX, maxX, minZ, maxZ } = garage.building;
  const sx = M.sin(garage.yaw), cz = M.cos(garage.yaw);
  const crosswise = Math.abs(sx) > Math.abs(cz);
  const yaw = crosswise ? Math.sign(sx) * Math.PI / 2 : cz < 0 ? Math.PI : 0;
  return {
    x: crosswise ? (sx > 0 ? maxX : minX) : (minX + maxX) / 2,
    z: crosswise ? (minZ + maxZ) / 2 : cz > 0 ? maxZ : minZ,
    yaw,
    span: crosswise ? maxZ - minZ : maxX - minX,
    depth: crosswise ? maxX - minX : maxZ - minZ,
  };
}

interface ApronFrame { readonly sine: number; readonly cosine: number; readonly back: number; readonly shear: number }
const apronFrames = new WeakMap<Garage, ApronFrame>();

export function apronFrame(garage: Garage): ApronFrame {
  const cached = apronFrames.get(garage);
  if (cached) return cached;
  const wall = garageWall(garage);
  const normalX = M.sin(wall.yaw), normalZ = M.cos(wall.yaw);
  const turn = garage.yaw - wall.yaw;
  const cosine = M.cos(turn);
  const normalGap = (wall.x - garage.x) * normalX + (wall.z - garage.z) * normalZ;
  const frame = {
    sine: M.sin(garage.yaw),
    cosine: M.cos(garage.yaw),
    back: (normalGap - GARAGE_SITE.apronWallOverlap) / cosine,
    shear: M.sin(turn) / cosine,
  };
  apronFrames.set(garage, frame);
  return frame;
}

const apronFront = (): number => GARAGE_SITE.padRadius - TOWN.sidewalkWidth;
export const APRON_BACK = -GARAGE_SITE.back - GARAGE_SITE.apronWallOverlap;

export function apronHalfWidth(along: number): number {
  return lerp(GARAGE_SITE.apronDoorWidth, GARAGE_SITE.driveHalfWidth, smoothstep(APRON_BACK, apronFront(), along));
}

export function garageApronDistance(garage: Garage, x: number, z: number): number {
  const { sine, cosine, back, shear } = apronFrame(garage);
  const dx = x - garage.x, dz = z - garage.z;
  const along = dx * sine + dz * cosine;
  const across = dx * cosine - dz * sine;
  return M.hypot(Math.max(0, Math.abs(across) - apronHalfWidth(along)), Math.max(0, along - apronFront(), back + across * shear - along));
}
