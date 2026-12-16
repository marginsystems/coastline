export interface ReliefHill {
  readonly x: number;
  readonly z: number;
  readonly rx: number;
  readonly rz: number;
  readonly height: number;
}

export interface Slope {
  readonly x: number;
  readonly z: number;
}

export const RELIEF_HILLS: readonly ReliefHill[] = [
  { x: -40, z: -90, rx: 430, rz: 400, height: 11 },
  { x: 250, z: -560, rx: 400, rz: 360, height: 10 },
  { x: -420, z: -520, rx: 380, rz: 360, height: 12 },
  { x: -760, z: -60, rx: 330, rz: 330, height: 16 },
  { x: -1150, z: 60, rx: 320, rz: 380, height: 18 },
  { x: -700, z: 280, rx: 360, rz: 220, height: 9 },
  { x: -1080, z: -560, rx: 400, rz: 360, height: 14 },
  { x: 700, z: -40, rx: 330, rz: 320, height: 15 },
  { x: 1120, z: 180, rx: 340, rz: 270, height: 13 },
  { x: 760, z: -520, rx: 340, rz: 330, height: 14 },
  { x: 1240, z: -330, rx: 340, rz: 330, height: 17 },
];

export const RELIEF_LIMITS = { slope: 0.12, sampleMetres: 0.5 } as const;

const HILL_COUNT = RELIEF_HILLS.length;
const HILL_X = new Float64Array(HILL_COUNT);
const HILL_Z = new Float64Array(HILL_COUNT);
const HILL_RX = new Float64Array(HILL_COUNT);
const HILL_RZ = new Float64Array(HILL_COUNT);
const HILL_INV_RX = new Float64Array(HILL_COUNT);
const HILL_INV_RZ = new Float64Array(HILL_COUNT);
const HILL_H = new Float64Array(HILL_COUNT);
for (let i = 0; i < HILL_COUNT; i++) {
  const hill = RELIEF_HILLS[i];
  if (!hill) continue;
  HILL_X[i] = hill.x;
  HILL_Z[i] = hill.z;
  HILL_RX[i] = hill.rx;
  HILL_RZ[i] = hill.rz;
  HILL_INV_RX[i] = 1 / hill.rx;
  HILL_INV_RZ[i] = 1 / hill.rz;
  HILL_H[i] = hill.height;
}

export function reliefAt(x: number, z: number): number {
  let height = 0;
  for (let i = 0; i < HILL_COUNT; i++) {
    const dx = x - (HILL_X[i] ?? 0);
    const rx = HILL_RX[i] ?? 1;
    if (dx <= -rx || dx >= rx) continue;
    const dz = z - (HILL_Z[i] ?? 0);
    const rz = HILL_RZ[i] ?? 1;
    if (dz <= -rz || dz >= rz) continue;
    const u = dx * (HILL_INV_RX[i] ?? 0);
    const v = dz * (HILL_INV_RZ[i] ?? 0);
    const q = 1 - u * u - v * v;
    if (q > 0) height += (HILL_H[i] ?? 0) * q * q * q;
  }
  return height;
}

export function reliefSlope(x: number, z: number): Slope {
  let sx = 0, sz = 0;
  for (let i = 0; i < HILL_COUNT; i++) {
    const dx = x - (HILL_X[i] ?? 0);
    const rx = HILL_RX[i] ?? 1;
    if (dx <= -rx || dx >= rx) continue;
    const dz = z - (HILL_Z[i] ?? 0);
    const rz = HILL_RZ[i] ?? 1;
    if (dz <= -rz || dz >= rz) continue;
    const invRx = HILL_INV_RX[i] ?? 0;
    const invRz = HILL_INV_RZ[i] ?? 0;
    const u = dx * invRx;
    const v = dz * invRz;
    const q = 1 - u * u - v * v;
    if (q <= 0) continue;
    const pull = -6 * (HILL_H[i] ?? 0) * q * q;
    sx += pull * u * invRx;
    sz += pull * v * invRz;
  }
  return { x: sx, z: sz };
}

export function gradeAlong(x: number, z: number, dirX: number, dirZ: number): number {
  const length = Math.sqrt(dirX * dirX + dirZ * dirZ);
  if (length === 0) return 0;
  const slope = reliefSlope(x, z);
  return (slope.x * dirX + slope.z * dirZ) / length;
}

export interface Ray {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface SightLeg {
  readonly origin: Ray;
  readonly dir: Ray;
  readonly length: number;
}

export const SIGHT = { legMetres: 20 } as const;

export function sightLegs(origin: Ray, dir: Ray, range: number): SightLeg[] {
  const legs: SightLeg[] = [];
  const base = reliefAt(origin.x, origin.z);
  const count = Math.max(1, Math.ceil(range / SIGHT.legMetres));
  let from = origin, bends = false;
  for (let i = 1; i <= count; i++) {
    const along = range * i / count;
    const x = origin.x + dir.x * along, z = origin.z + dir.z * along;
    const lift = reliefAt(x, z) - base;
    if (lift !== 0) bends = true;
    const to = { x, y: origin.y + dir.y * along - lift, z };
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (length > 0) legs.push({ origin: from, dir: { x: dx / length, y: dy / length, z: dz / length }, length });
    from = to;
  }
  return bends ? legs : [{ origin, dir, length: range }];
}
