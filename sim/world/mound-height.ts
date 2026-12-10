import { M } from '../dmath.ts';
import { clamp, lerp, smoothstep } from '../math.ts';
import type { MoundSpec } from './malibu.ts';

const MOUND_PROFILE = { moundSink: 0.35, hillSlopePower: 1.35, ridgeAmplitude: 0.22 } as const;

export const HILL_EROSION = {
  minHeight: 4,
  gullySpacing: 40,
  minGullies: 5,
  depth: 0.085,
  spurLift: 0.3,
  width: 0.38,
  spur: [0.62, 1],
  warp: 0.95,
  depthSpread: [0.25, 1.35],
  bend: 1.4,
  crest: [0.08, 0.3],
  profilePower: 1.5,
  fine: 0.022,
  fineMetres: [13, 9.5],
  fineSeed: 0.7,
  seedX: 0.013,
  seedZ: 0.029,
  warpHarmonics: [
    { order: 2, gain: 1, seed: 1, radial: 0 },
    { order: 3, gain: 0.6, seed: -1.7, radial: 4 },
    { order: 5, gain: 0.35, seed: 2.3, radial: -3 },
  ],
  hashFrequency: 12.9898,
  hashSeedFrequency: 78.233,
  hashScale: 43758.5453,
} as const;

export function gullyCount(mound: MoundSpec): number {
  const radius = (mound.rx + mound.rz) / 2;
  return Math.max(HILL_EROSION.minGullies, Math.round((2 * M.PI * radius) / HILL_EROSION.gullySpacing));
}

export function moundErosion(mound: MoundSpec, x: number, z: number): number {
  if (mound.height < HILL_EROSION.minHeight) return 0;
  const u = (x - mound.x) / mound.rx;
  const v = (z - mound.z) / mound.rz;
  const r = Math.sqrt(u * u + v * v);
  if (r >= 1) return 0;
  const theta = M.atan2(v, u);
  const seed = mound.x * HILL_EROSION.seedX + mound.z * HILL_EROSION.seedZ;
  const [lead, second, third] = HILL_EROSION.warpHarmonics;
  const warp = HILL_EROSION.warp * (
    lead.gain * M.sin(lead.order * theta + seed * lead.seed + r * lead.radial)
    + second.gain * M.sin(second.order * theta + seed * second.seed + r * second.radial)
    + third.gain * M.sin(third.order * theta + seed * third.seed + r * third.radial)
  ) + r * HILL_EROSION.bend * M.sin(seed);
  const count = gullyCount(mound);
  const phase = (count * theta) / 2 + warp;
  const channel = Math.abs(M.sin(phase));
  const index = Math.floor(phase / M.PI + 0.5);
  const which = ((index % count) + count) % count;
  const pick = Math.abs(M.sin(which * HILL_EROSION.hashFrequency + seed * HILL_EROSION.hashSeedFrequency)) * HILL_EROSION.hashScale % 1;
  const [shallow, deep] = HILL_EROSION.depthSpread;
  const gully = (1 - smoothstep(0, HILL_EROSION.width, channel)) * (shallow + (deep - shallow) * pick);
  const spur = smoothstep(HILL_EROSION.spur[0], HILL_EROSION.spur[1], channel);
  const along = M.sin(M.PI * r) ** HILL_EROSION.profilePower * smoothstep(HILL_EROSION.crest[0], HILL_EROSION.crest[1], r);
  const [fineX, fineZ] = HILL_EROSION.fineMetres;
  const fine = M.sin((2 * M.PI * x) / fineX + seed) * M.sin((2 * M.PI * z) / fineZ - seed * HILL_EROSION.fineSeed) * HILL_EROSION.fine;
  return mound.height * along * (HILL_EROSION.depth * (gully - HILL_EROSION.spurLift * spur) + fine);
}

export const HILL_RIDGES = {
  minHeight: 10,
  seed: [0.0173, 0.0311],
  hashScale: 43758.5453,
  crest: [0.12, 0.32],
  axisSpread: 0.7,
  summitDrop: 0.2,
  summitWeights: [0.5, 0.5],
  skew: [0.1, 0.3],
} as const;

const ridgeHash = (mound: MoundSpec, salt: number): number => {
  const value = M.sin(mound.x * HILL_RIDGES.seed[0] + mound.z * HILL_RIDGES.seed[1] + salt * 1.618) * HILL_RIDGES.hashScale;
  return value - Math.floor(value);
};

export function moundRidge(mound: MoundSpec, u: number, v: number): { readonly radius: number; readonly summit: number } {
  const r = M.hypot(u, v);
  if (mound.height < HILL_RIDGES.minHeight || r < 1e-9) return { radius: r, summit: 1 };
  const axis = (mound.rx >= mound.rz ? 0 : M.PI / 2) + (ridgeHash(mound, 1) - 0.5) * 2 * HILL_RIDGES.axisSpread;
  const cosine = M.cos(axis), sine = M.sin(axis);
  const along = u * cosine + v * sine, across = v * cosine - u * sine;
  const crest = lerp(HILL_RIDGES.crest[0], HILL_RIDGES.crest[1], ridgeHash(mound, 2));
  const reach = M.hypot(Math.max(Math.abs(along) - crest, 0), across);
  const rim = M.hypot(Math.max(Math.abs(along) / r - crest, 0), across / r);
  const skewSide = ridgeHash(mound, 3) < 0.5 ? -1 : 1;
  const skew = lerp(HILL_RIDGES.skew[0], HILL_RIDGES.skew[1], ridgeHash(mound, 4)) * skewSide * (across / r);
  const radius = Math.min(1, reach / rim) ** (1 + skew);
  const summitEnd = ridgeHash(mound, 5) < 0.5 ? -1 : 1;
  const t = clamp(along / crest, -1, 1);
  const shoulder = Math.max(0, -t * summitEnd);
  const [linear, quadratic] = HILL_RIDGES.summitWeights;
  const summit = 1 - HILL_RIDGES.summitDrop * shoulder * (linear + quadratic * shoulder);
  return { radius, summit };
}

export function moundSurfaceHeight(mound: MoundSpec, x: number, z: number): number {
  const u = (x - mound.x) / mound.rx;
  const v = (z - mound.z) / mound.rz;
  const r2 = u * u + v * v;
  if (r2 >= 1) return 0;
  const r = Math.sqrt(r2);
  const ridge = moundRidge(mound, u, v);
  const bell = (0.5 + 0.5 * M.cos(ridge.radius * M.PI)) ** MOUND_PROFILE.hillSlopePower * ridge.summit;
  const folds = M.sin(x * 0.015 + z * 0.011) * M.cos(z * 0.019 - x * 0.008)
    + 0.45 * M.sin(x * 0.034 - z * 0.027);
  const contour = 1 + MOUND_PROFILE.ridgeAmplitude * folds * r * (1 - r) * 4;
  return Math.max(0, mound.height * bell * contour - MOUND_PROFILE.moundSink * r - moundErosion(mound, x, z));
}

export function hillsHeightAt(mounds: readonly MoundSpec[], x: number, z: number): number {
  let height = 0;
  for (const mound of mounds) {
    if (Math.abs(x - mound.x) >= mound.rx || Math.abs(z - mound.z) >= mound.rz) continue;
    const h = moundSurfaceHeight(mound, x, z);
    if (h > height) height = h;
  }
  return height;
}
