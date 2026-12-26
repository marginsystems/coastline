import { boundsTouch, type Bounds } from '../../../sim/world/neighborhoods.ts';

export type Spot = readonly [x: number, z: number];

export const POLYGON_CUT = { minArea: 0.0002, sliver: 0.003 } as const;

export function ringBounds(points: readonly Spot[]): Bounds {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point[0]);
    maxX = Math.max(maxX, point[0]);
    minZ = Math.min(minZ, point[1]);
    maxZ = Math.max(maxZ, point[1]);
  }
  return { minX, maxX, minZ, maxZ };
}

export function earlierOverlaps(bounds: readonly Bounds[], start = 0): number[][] {
  const overlaps: number[][] = bounds.map(() => []);
  const sweep = bounds.map((box, index) => ({ box, index })).sort((a, b) => a.box.minX - b.box.minX);
  for (const [i, entry] of sweep.entries()) {
    for (let j = i + 1; j < sweep.length; j++) {
      const other = sweep[j];
      if (!other || other.box.minX >= entry.box.maxX) break;
      const last = Math.max(entry.index, other.index);
      if (last >= start && boundsTouch(entry.box, other.box, 0)) overlaps[last]?.push(Math.min(entry.index, other.index));
    }
  }
  for (const indices of overlaps) indices.sort((a, b) => a - b);
  return overlaps;
}

export function ringArea(ring: readonly Spot[]): number {
  let twice = 0;
  ring.forEach(([x, z], i) => {
    const next = ring[(i + 1) % ring.length];
    if (next) twice += x * next[1] - next[0] * z;
  });
  return twice / 2;
}

function keep(ring: readonly Spot[], from: Spot, to: Spot, sign: 1 | -1): Spot[] {
  const side = ([x, z]: Spot): number => sign * ((to[0] - from[0]) * (z - from[1]) - (to[1] - from[1]) * (x - from[0]));
  return ring.flatMap((point, i): Spot[] => {
    const next = ring[(i + 1) % ring.length] ?? point, here = side(point), there = side(next);
    const held: Spot[] = here >= 0 ? [point] : [];
    if ((here > 0 && there < 0) || (here < 0 && there > 0)) {
      const t = here / (here - there);
      held.push([point[0] + (next[0] - point[0]) * t, point[1] + (next[1] - point[1]) * t]);
    }
    return held;
  });
}

const real = (ring: readonly Spot[]): boolean => ring.length > 2 && Math.abs(ringArea(ring)) > POLYGON_CUT.minArea;

export function cutAway(ring: readonly Spot[], hole: readonly Spot[]): Spot[][] {
  if (!boundsTouch(ringBounds(ring), ringBounds(hole), 0)) return [[...ring]];
  const inward = ringArea(hole) > 0 ? 1 : -1, outward = inward > 0 ? -1 : 1, pieces: Spot[][] = [];
  let rest: Spot[] = [...ring];
  for (const [i, from] of hole.entries()) {
    const to = hole[(i + 1) % hole.length];
    if (!to || !real(rest)) break;
    const outside = keep(rest, from, to, outward);
    if (real(outside)) pieces.push(outside);
    rest = keep(rest, from, to, inward);
  }
  return pieces;
}

export function fanned(ring: readonly Spot[]): [Spot, Spot, Spot][] {
  const [first, ...rest] = ring;
  return rest.slice(1).flatMap((point, i): [Spot, Spot, Spot][] => {
    const before = rest[i];
    return first && before && Math.abs(ringArea([first, before, point])) > POLYGON_CUT.sliver ? [[first, before, point]] : [];
  });
}
