import { M } from '../dmath.ts';
import type { Vec3 } from '../vec.ts';
import { circleOutOfBox, pushFromOverlap, pushOutOfOrientedBox, type Push } from './push-geometry.ts';
import { obbOverlap, type Footprint } from './vehicle-contact.ts';

export const ROOF_GEOMETRY = {
  coastalRidgeHalf: 0.23,
  coastalShedLow: 0.24,
  roofSlopeTolerance: 0.08,
  rayMinT: 0.02,
} as const;

export type RoofKind = 'gable' | 'hip' | 'shed';

export interface RoofPrism {
  readonly kind: RoofKind;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly cos: number;
  readonly sin: number;
  readonly halfX: number;
  readonly halfZ: number;
  readonly baseY: number;
  readonly rise: number;
  readonly ridgeHalf: number;
  readonly shedLow: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly maxY: number;
}

export interface OrientedSolid {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly cos: number;
  readonly sin: number;
  readonly halfX: number;
  readonly halfZ: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface SlopedRamp {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly cos: number;
  readonly sin: number;
  readonly width: number;
  readonly length: number;
  readonly baseY: number;
  readonly height: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly maxY: number;
}

export function orientedSolid(x: number, z: number, yaw: number, width: number, depth: number, minY: number, maxY: number): OrientedSolid {
  const cos = M.cos(yaw);
  const sin = M.sin(yaw);
  const halfX = width * 0.5;
  const halfZ = depth * 0.5;
  const rx = Math.abs(cos) * halfX + Math.abs(sin) * halfZ;
  const rz = Math.abs(sin) * halfX + Math.abs(cos) * halfZ;
  return { x, z, yaw, cos, sin, halfX, halfZ, minY, maxY, minX: x - rx, maxX: x + rx, minZ: z - rz, maxZ: z + rz };
}

export function axisSolid(minX: number, maxX: number, minZ: number, maxZ: number, minY: number, maxY: number): OrientedSolid {
  return {
    x: (minX + maxX) * 0.5,
    z: (minZ + maxZ) * 0.5,
    yaw: 0,
    cos: 1,
    sin: 0,
    halfX: (maxX - minX) * 0.5,
    halfZ: (maxZ - minZ) * 0.5,
    minY,
    maxY,
    minX,
    maxX,
    minZ,
    maxZ,
  };
}

export function makeRoofPrism(
  kind: RoofKind,
  x: number,
  z: number,
  yaw: number,
  width: number,
  depth: number,
  baseY: number,
  rise: number,
  ridgeHalf: number = ROOF_GEOMETRY.coastalRidgeHalf,
  shedLow: number = ROOF_GEOMETRY.coastalShedLow,
): RoofPrism {
  const cos = M.cos(yaw);
  const sin = M.sin(yaw);
  const halfX = width * 0.5;
  const halfZ = depth * 0.5;
  const rx = Math.abs(cos) * halfX + Math.abs(sin) * halfZ;
  const rz = Math.abs(sin) * halfX + Math.abs(cos) * halfZ;
  return {
    kind, x, z, yaw, cos, sin, halfX, halfZ, baseY, rise, ridgeHalf, shedLow,
    minX: x - rx, maxX: x + rx, minZ: z - rz, maxZ: z + rz, maxY: baseY + rise,
  };
}

export function makeSlopedRamp(x: number, z: number, yaw: number, width: number, length: number, baseY: number, height: number): SlopedRamp {
  const cos = M.cos(yaw);
  const sin = M.sin(yaw);
  const hx = width * 0.5;
  const hz = length * 0.5;
  const rx = Math.abs(cos) * hx + Math.abs(sin) * hz;
  const rz = Math.abs(sin) * hx + Math.abs(cos) * hz;
  return { x, z, yaw, cos, sin, width, length, baseY, height, minX: x - rx, maxX: x + rx, minZ: z - rz, maxZ: z + rz, maxY: baseY + height };
}

export function roofSurfaceY(roof: RoofPrism, wx: number, wz: number): number | null {
  const dx = wx - roof.x;
  const dz = wz - roof.z;
  const lx = dx * roof.cos - dz * roof.sin;
  const lz = dx * roof.sin + dz * roof.cos;
  if (Math.abs(lx) > roof.halfX || Math.abs(lz) > roof.halfZ) return null;
  const nx = lx / (roof.halfX * 2);
  const nz = lz / (roof.halfZ * 2);
  if (roof.kind === 'gable') {
    return roof.baseY + roof.rise * Math.max(0, 1 - 2 * Math.abs(nx));
  }
  if (roof.kind === 'shed') {
    const t = Math.max(0, Math.min(1, nx + 0.5));
    return roof.baseY + roof.rise * (roof.shedLow + (1 - roof.shedLow) * t);
  }
  const slopeZ = 1 - 2 * Math.abs(nz);
  const endSpan = Math.max(0.01, 0.5 - roof.ridgeHalf);
  const slopeX = (0.5 - Math.abs(nx)) / endSpan;
  return roof.baseY + roof.rise * Math.max(0, Math.min(1, slopeZ, slopeX));
}

export function roofTrimesh(roof: RoofPrism): { readonly vertices: Float32Array; readonly indices: Uint32Array } {
  const hx = roof.halfX;
  const hz = roof.halfZ;
  const y0 = roof.baseY;
  const y1 = roof.baseY + roof.rise;
  let local: readonly (readonly [number, number, number])[];
  let idx: readonly number[];
  if (roof.kind === 'gable') {
    local = [
      [-hx, y0, -hz], [hx, y0, -hz], [hx, y0, hz], [-hx, y0, hz],
      [0, y1, -hz], [0, y1, hz],
    ];
    idx = [
      0, 3, 5, 0, 5, 4,
      1, 4, 5, 1, 5, 2,
      0, 4, 1, 3, 2, 5,
      0, 1, 2, 0, 2, 3,
    ];
  } else if (roof.kind === 'shed') {
    const yLow = y0 + roof.rise * roof.shedLow;
    local = [
      [-hx, y0, -hz], [hx, y0, -hz], [hx, y0, hz], [-hx, y0, hz],
      [-hx, yLow, -hz], [hx, y1, -hz], [hx, y1, hz], [-hx, yLow, hz],
    ];
    idx = [
      4, 7, 6, 4, 6, 5,
      0, 1, 5, 0, 5, 4,
      3, 7, 6, 3, 6, 2,
      0, 4, 7, 0, 7, 3,
      1, 2, 6, 1, 6, 5,
      0, 3, 2, 0, 2, 1,
    ];
  } else {
    const rx = roof.ridgeHalf * hx * 2;
    local = [
      [-hx, y0, -hz], [hx, y0, -hz], [hx, y0, hz], [-hx, y0, hz],
      [-rx, y1, 0], [rx, y1, 0],
    ];
    idx = [
      0, 5, 1, 0, 4, 5,
      1, 5, 2,
      2, 4, 3, 2, 5, 4,
      3, 4, 0,
      3, 1, 2, 3, 0, 1,
    ];
  }
  const vertices = new Float32Array(local.length * 3);
  for (let i = 0; i < local.length; i++) {
    const pt = local[i];
    if (!pt) continue;
    vertices[i * 3] = roof.x + pt[0] * roof.cos + pt[2] * roof.sin;
    vertices[i * 3 + 1] = pt[1];
    vertices[i * 3 + 2] = roof.z - pt[0] * roof.sin + pt[2] * roof.cos;
  }
  return { vertices, indices: new Uint32Array(idx) };
}

export function rampSurfaceY(ramp: SlopedRamp, wx: number, wz: number): number | null {
  const dx = wx - ramp.x;
  const dz = wz - ramp.z;
  const along = dx * ramp.sin + dz * ramp.cos;
  const across = dx * ramp.cos - dz * ramp.sin;
  if (Math.abs(across) > ramp.width * 0.5 || along < -ramp.length * 0.5 || along > ramp.length * 0.5) return null;
  const t = (along + ramp.length * 0.5) / ramp.length;
  return ramp.baseY + t * ramp.height;
}

export function solidSurfaceY(solid: OrientedSolid, wx: number, wz: number): number | null {
  const dx = wx - solid.x;
  const dz = wz - solid.z;
  const lx = dx * solid.cos - dz * solid.sin;
  const lz = dx * solid.sin + dz * solid.cos;
  if (Math.abs(lx) > solid.halfX || Math.abs(lz) > solid.halfZ) return null;
  return solid.maxY;
}

export function solidContainsPoint(solid: OrientedSolid, x: number, y: number, z: number, radius: number, height: number): boolean {
  if (y >= solid.maxY || y + height <= solid.minY) return false;
  if (x + radius <= solid.minX || x - radius >= solid.maxX || z + radius <= solid.minZ || z - radius >= solid.maxZ) return false;
  const dx = x - solid.x;
  const dz = z - solid.z;
  const lx = dx * solid.cos - dz * solid.sin;
  const lz = dx * solid.sin + dz * solid.cos;
  const cx = Math.max(-solid.halfX, Math.min(solid.halfX, lx));
  const cz = Math.max(-solid.halfZ, Math.min(solid.halfZ, lz));
  const ox = lx - cx;
  const oz = lz - cz;
  return ox * ox + oz * oz < radius * radius;
}

export function pushOutOfSolid(solid: OrientedSolid, x: number, z: number, radius: number, bottom: number, height: number, body?: Footprint): Push | null {
  if (bottom >= solid.maxY || bottom + height <= solid.minY) return null;
  if (body) {
    return pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength, solid.x, solid.z, solid.yaw, solid.halfX, solid.halfZ));
  }
  if (solid.yaw === 0) return circleOutOfBox(solid, x, z, radius);
  return pushOutOfOrientedBox(x, z, radius, { x: solid.x, z: solid.z, yaw: solid.yaw, halfWidth: solid.halfX, halfLength: solid.halfZ });
}

export function pushOutOfRoof(roof: RoofPrism, x: number, z: number, radius: number, bottom: number, height: number, body?: Footprint): Push | null {
  if (bottom >= roof.maxY || bottom + height <= roof.baseY) return null;
  const surface = roofSurfaceY(roof, x, z);
  if (surface !== null && bottom >= surface - ROOF_GEOMETRY.roofSlopeTolerance) return null;
  const dx = x - roof.x;
  const dz = z - roof.z;
  const lx = dx * roof.cos - dz * roof.sin;
  const lz = dx * roof.sin + dz * roof.cos;
  const cx = Math.max(-roof.halfX, Math.min(roof.halfX, lx));
  const cz = Math.max(-roof.halfZ, Math.min(roof.halfZ, lz));
  const closestX = roof.x + cx * roof.cos + cz * roof.sin;
  const closestZ = roof.z - cx * roof.sin + cz * roof.cos;
  const edgeY = roofSurfaceY(roof, closestX, closestZ);
  if (edgeY !== null && bottom >= edgeY - ROOF_GEOMETRY.roofSlopeTolerance) return null;
  if (body) {
    return pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength, roof.x, roof.z, roof.yaw, roof.halfX, roof.halfZ));
  }
  return pushOutOfOrientedBox(x, z, radius, { x: roof.x, z: roof.z, yaw: roof.yaw, halfWidth: roof.halfX, halfLength: roof.halfZ });
}

export function rayHitsOrientedSolid(origin: Vec3, dir: Vec3, maxDist: number, solid: OrientedSolid): number | null {
  const dx = origin.x - solid.x;
  const dz = origin.z - solid.z;
  const ox = dx * solid.cos - dz * solid.sin;
  const oz = dx * solid.sin + dz * solid.cos;
  const ddx = dir.x * solid.cos - dir.z * solid.sin;
  const ddz = dir.x * solid.sin + dir.z * solid.cos;
  let tMin = 0;
  let tMax = maxDist;
  const axes: readonly (readonly [number, number, number, number])[] = [
    [ox, ddx, -solid.halfX, solid.halfX],
    [origin.y, dir.y, solid.minY, solid.maxY],
    [oz, ddz, -solid.halfZ, solid.halfZ],
  ];
  for (const [o, d, lo, hi] of axes) {
    if (Math.abs(d) < 1e-8) {
      if (o < lo || o > hi) return null;
      continue;
    }
    const inv = 1 / d;
    let t1 = (lo - o) * inv;
    let t2 = (hi - o) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return null;
  }
  return tMin >= ROOF_GEOMETRY.rayMinT && tMin <= maxDist ? tMin : null;
}

export function rayHitsRoof(origin: Vec3, dir: Vec3, maxDist: number, roof: RoofPrism): number | null {
  const boxHit = rayHitsOrientedSolid(origin, dir, maxDist, {
    x: roof.x, z: roof.z, yaw: roof.yaw, cos: roof.cos, sin: roof.sin,
    halfX: roof.halfX, halfZ: roof.halfZ, minY: roof.baseY, maxY: roof.maxY,
    minX: roof.minX, maxX: roof.maxX, minZ: roof.minZ, maxZ: roof.maxZ,
  });
  if (boxHit === null) return null;
  const span = Math.min(maxDist - boxHit, M.hypot(roof.halfX * 2, roof.rise, roof.halfZ * 2));
  const step = Math.max(0.15, span / 12);
  for (let t = boxHit; t <= Math.min(maxDist, boxHit + span + step); t += step) {
    const px = origin.x + dir.x * t;
    const py = origin.y + dir.y * t;
    const pz = origin.z + dir.z * t;
    const sy = roofSurfaceY(roof, px, pz);
    if (sy !== null && py >= roof.baseY && py <= sy + 0.04) return t;
  }
  return null;
}

export function rayHitsRamp(origin: Vec3, dir: Vec3, maxDist: number, ramp: SlopedRamp): number | null {
  const boxHit = rayHitsOrientedSolid(origin, dir, maxDist, {
    x: ramp.x, z: ramp.z, yaw: ramp.yaw, cos: ramp.cos, sin: ramp.sin,
    halfX: ramp.width * 0.5, halfZ: ramp.length * 0.5, minY: ramp.baseY, maxY: ramp.maxY,
    minX: ramp.minX, maxX: ramp.maxX, minZ: ramp.minZ, maxZ: ramp.maxZ,
  });
  if (boxHit === null) return null;
  const inside = (t: number): boolean => {
    const px = origin.x + dir.x * t;
    const py = origin.y + dir.y * t;
    const pz = origin.z + dir.z * t;
    const sy = rampSurfaceY(ramp, px, pz);
    return sy !== null && py >= ramp.baseY && py <= sy + 0.04;
  };
  if (inside(boxHit)) return boxHit;
  const span = Math.min(maxDist - boxHit, M.hypot(ramp.width, ramp.height, ramp.length));
  const step = Math.max(0.12, span / 24);
  let prev = boxHit;
  for (let t = boxHit + step; t <= Math.min(maxDist, boxHit + span + step); t += step) {
    const clamped = Math.min(maxDist, t);
    if (inside(clamped)) {
      let lo = prev;
      let hi = clamped;
      for (let i = 0; i < 8; i++) {
        const mid = (lo + hi) * 0.5;
        if (inside(mid)) hi = mid;
        else lo = mid;
      }
      return hi;
    }
    prev = clamped;
  }
  return null;
}
