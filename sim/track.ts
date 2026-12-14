import { mod } from './math.ts';

export interface TrackSample {
  readonly x: number;
  readonly z: number;
  readonly tx: number;
  readonly tz: number;
  readonly nx: number;
  readonly nz: number;
  readonly s: number;
  readonly curvature: number;
}

export interface Track {
  readonly samples: readonly TrackSample[];
  readonly length: number;
  readonly spacing: number;
  readonly halfWidth: number;
  readonly kerbWidth: number;
  readonly wallOffset: number;
}

export interface TrackLocation {
  readonly index: number;
  readonly lateral: number;
  readonly progress: number;
}

export interface TrackLayout {
  readonly points: readonly (readonly [number, number])[];
  readonly halfWidth: number;
  readonly kerbWidth: number;
  readonly wallOffset: number;
  readonly spacing: number;
}

export const DUSK_CIRCUIT: TrackLayout = {
  points: [
    [-150, -150], [-30, -156], [60, -140], [112, -104], [170, -110], [235, -70], [250, 5], [198, 47], [135, 42],
    [93, 76], [114, 137], [190, 160], [225, 225], [170, 285], [90, 270], [58, 203], [2, 184], [-50, 230],
    [-120, 270], [-190, 230], [-180, 150], [-110, 110], [-90, 40], [-150, -5], [-223, 11], [-275, -30], [-250, -110],
  ],
  halfWidth: 8,
  kerbWidth: 1.2,
  wallOffset: 12.5,
  spacing: 1,
};

export const COAST_HIGHWAY: TrackLayout = {
  points: [
    [-1000, 0], [-800, -14], [-600, -26], [-400, -14], [-200, 8], [0, 22], [200, 12],
    [400, -8], [600, -20], [800, -10], [1000, 0], [1100, 0], [1200, 0], [1264.7, 8.5],
    [1325, 33.5], [1376.8, 73.2], [1416.5, 125], [1441.5, 185.3], [1450, 250], [1441.5, 314.7], [1416.5, 375],
    [1376.8, 426.8], [1325, 466.5], [1264.7, 491.5], [1200, 500], [1100, 500], [900, 500], [600, 500],
    [300, 500], [0, 500], [-300, 500], [-600, 500], [-900, 500], [-1100, 500], [-1200, 500],
    [-1264.7, 491.5], [-1325, 466.5], [-1376.8, 426.8], [-1416.5, 375], [-1441.5, 314.7], [-1450, 250], [-1441.5, 185.3],
    [-1416.5, 125], [-1376.8, 73.2], [-1325, 33.5], [-1264.7, 8.5], [-1200, 0], [-1100, 0],
  ],
  halfWidth: 9.2,
  kerbWidth: 1.2,
  wallOffset: 11.2,
  spacing: 1,
};

const DENSE_STEPS_PER_SEGMENT = 96;
const LOCATE_WINDOW = 48;

function pointAt(points: readonly (readonly [number, number])[], i: number): readonly [number, number] {
  const p = points[mod(i, points.length)];
  if (!p) throw new Error('track has no control points');
  return p;
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t3);
}

function densePolyline(points: readonly (readonly [number, number])[]): { xs: number[]; zs: number[] } {
  const xs: number[] = [], zs: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = pointAt(points, i - 1), b = pointAt(points, i), c = pointAt(points, i + 1), d = pointAt(points, i + 2);
    for (let k = 0; k < DENSE_STEPS_PER_SEGMENT; k++) {
      const t = k / DENSE_STEPS_PER_SEGMENT;
      xs.push(catmullRom(a[0], b[0], c[0], d[0], t));
      zs.push(catmullRom(a[1], b[1], c[1], d[1], t));
    }
  }
  return { xs, zs };
}

const at = (values: readonly number[], i: number): number => values[mod(i, values.length)] ?? 0;

export function buildTrack(layout: TrackLayout): Track {
  const { xs, zs } = densePolyline(layout.points);
  const n = xs.length;
  const cumulative: number[] = [0];
  for (let i = 0; i < n; i++) cumulative.push(at(cumulative, i) + Math.hypot(at(xs, i + 1) - at(xs, i), at(zs, i + 1) - at(zs, i)));
  const length = at(cumulative, n);
  const count = Math.round(length / layout.spacing);
  const spacing = length / count;
  const px: number[] = [], pz: number[] = [];
  let segment = 0;
  for (let i = 0; i < count; i++) {
    const s = i * spacing;
    while (segment < n - 1 && at(cumulative, segment + 1) < s) segment++;
    const span = at(cumulative, segment + 1) - at(cumulative, segment);
    const t = span > 0 ? (s - at(cumulative, segment)) / span : 0;
    px.push(at(xs, segment) + (at(xs, segment + 1) - at(xs, segment)) * t);
    pz.push(at(zs, segment) + (at(zs, segment + 1) - at(zs, segment)) * t);
  }
  const tangents: { x: number; z: number }[] = [];
  for (let i = 0; i < count; i++) {
    const dx = at(px, i + 1) - at(px, i - 1), dz = at(pz, i + 1) - at(pz, i - 1);
    const len = Math.hypot(dx, dz) || 1;
    tangents.push({ x: dx / len, z: dz / len });
  }
  const samples: TrackSample[] = [];
  for (let i = 0; i < count; i++) {
    const t = tangents[i], before = tangents[mod(i - 1, count)], after = tangents[mod(i + 1, count)];
    if (!t || !before || !after) throw new Error('track tangent missing');
    const curvature = (before.z * after.x - before.x * after.z) / (2 * spacing);
    samples.push({ x: at(px, i), z: at(pz, i), tx: t.x, tz: t.z, nx: t.z, nz: -t.x, s: i * spacing, curvature });
  }
  return { samples, length, spacing, halfWidth: layout.halfWidth, kerbWidth: layout.kerbWidth, wallOffset: layout.wallOffset };
}

export function sampleAt(track: Track, index: number): TrackSample {
  const sample = track.samples[mod(index, track.samples.length)];
  if (!sample) throw new Error('track has no samples');
  return sample;
}

export interface TrackFrame {
  x: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
}

export function frameAlong(track: Track, distance: number, into: TrackFrame): TrackFrame {
  const at = distance / track.spacing;
  const index = Math.floor(at), t = at - index;
  const a = sampleAt(track, index), b = sampleAt(track, index + 1);
  into.x = a.x + (b.x - a.x) * t;
  into.z = a.z + (b.z - a.z) * t;
  const tx = a.tx + (b.tx - a.tx) * t, tz = a.tz + (b.tz - a.tz) * t;
  const n = Math.hypot(tx, tz) || 1;
  into.tx = tx / n;
  into.tz = tz / n;
  into.nx = into.tz;
  into.nz = -into.tx;
  return into;
}

const TRACK_CHUNKS = {
  stride: 32,
} as const;

interface TrackLookup {
  readonly xs: Float64Array;
  readonly zs: Float64Array;
  readonly chunkCount: number;
  readonly minX: Float64Array;
  readonly maxX: Float64Array;
  readonly minZ: Float64Array;
  readonly maxZ: Float64Array;
  readonly scratchD2: Float64Array;
}

const trackLookups = new WeakMap<Track, TrackLookup>();

function lookupFor(track: Track): TrackLookup {
  const existing = trackLookups.get(track);
  if (existing) return existing;
  const samples = track.samples;
  const n = samples.length;
  const xs = new Float64Array(n);
  const zs = new Float64Array(n);
  const stride = TRACK_CHUNKS.stride;
  const chunkCount = Math.ceil(n / stride);
  const minX = new Float64Array(chunkCount);
  const maxX = new Float64Array(chunkCount);
  const minZ = new Float64Array(chunkCount);
  const maxZ = new Float64Array(chunkCount);
  for (let c = 0; c < chunkCount; c++) {
    const start = c * stride;
    const end = Math.min(n, start + stride);
    let lx = Number.POSITIVE_INFINITY, hx = Number.NEGATIVE_INFINITY;
    let lz = Number.POSITIVE_INFINITY, hz = Number.NEGATIVE_INFINITY;
    for (let i = start; i < end; i++) {
      const s = samples[i];
      if (!s) continue;
      xs[i] = s.x;
      zs[i] = s.z;
      if (s.x < lx) lx = s.x;
      if (s.x > hx) hx = s.x;
      if (s.z < lz) lz = s.z;
      if (s.z > hz) hz = s.z;
    }
    minX[c] = lx;
    maxX[c] = hx;
    minZ[c] = lz;
    maxZ[c] = hz;
  }
  const built: TrackLookup = { xs, zs, chunkCount, minX, maxX, minZ, maxZ, scratchD2: new Float64Array(chunkCount) };
  trackLookups.set(track, built);
  return built;
}

export function locate(track: Track, x: number, z: number, hint: number | null): TrackLocation {
  const n = track.samples.length;
  const lookup = lookupFor(track);
  const { xs, zs } = lookup;
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  if (hint === null) {
    const { chunkCount, minX, maxX, minZ, maxZ, scratchD2 } = lookup;
    const stride = TRACK_CHUNKS.stride;
    let seedChunk = 0;
    let seedBoxD2 = Number.POSITIVE_INFINITY;
    for (let c = 0; c < chunkCount; c++) {
      const lx = minX[c] ?? 0, hx = maxX[c] ?? 0;
      const lz = minZ[c] ?? 0, hz = maxZ[c] ?? 0;
      const dx = x < lx ? lx - x : x > hx ? x - hx : 0;
      const dz = z < lz ? lz - z : z > hz ? z - hz : 0;
      const d2 = dx * dx + dz * dz;
      scratchD2[c] = d2;
      if (d2 < seedBoxD2) {
        seedBoxD2 = d2;
        seedChunk = c;
      }
    }
    let bound = Number.POSITIVE_INFINITY;
    const seedStart = seedChunk * stride;
    const seedEnd = Math.min(n, seedStart + stride);
    for (let i = seedStart; i < seedEnd; i++) {
      const dx = x - (xs[i] ?? 0);
      const dz = z - (zs[i] ?? 0);
      const d = dx * dx + dz * dz;
      if (d < bound) bound = d;
    }
    for (let c = 0; c < chunkCount; c++) {
      const boxD2 = scratchD2[c] ?? 0;
      if (boxD2 > bound || boxD2 > bestDistance) continue;
      const start = c * stride;
      const end = Math.min(n, start + stride);
      for (let i = start; i < end; i++) {
        const dx = x - (xs[i] ?? 0);
        const dz = z - (zs[i] ?? 0);
        const d = dx * dx + dz * dz;
        if (d < bestDistance) {
          bestDistance = d;
          best = i;
        }
      }
    }
  } else {
    let idx = (hint - LOCATE_WINDOW) % n;
    if (idx < 0) idx += n;
    const span = LOCATE_WINDOW * 2 + 1;
    for (let k = 0; k < span; k++) {
      const dx = x - (xs[idx] ?? 0);
      const dz = z - (zs[idx] ?? 0);
      const d = dx * dx + dz * dz;
      if (d < bestDistance) {
        bestDistance = d;
        best = idx;
      }
      idx += 1;
      if (idx === n) idx = 0;
    }
  }
  const sample = sampleAt(track, best);
  const dx = x - sample.x, dz = z - sample.z;
  return { index: best, lateral: dx * sample.nx + dz * sample.nz, progress: mod(sample.s + dx * sample.tx + dz * sample.tz, track.length) };
}

export function pointOnTrack(track: Track, index: number, lateral: number): { x: number; z: number } {
  const sample = sampleAt(track, index);
  return { x: sample.x + sample.nx * lateral, z: sample.z + sample.nz * lateral };
}

export function minimumRadius(track: Track): number {
  let tightest = 0;
  for (const sample of track.samples) tightest = Math.max(tightest, Math.abs(sample.curvature));
  return tightest > 0 ? 1 / tightest : Number.POSITIVE_INFINITY;
}
