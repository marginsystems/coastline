export type Spot = readonly [x: number, z: number];

export const POLYGON_CUT = { minArea: 0.0002, sliver: 0.0005 } as const;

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
  const apart = [0, 1].some((axis) => {
    const ours = ring.map((point) => point[axis] ?? 0), theirs = hole.map((point) => point[axis] ?? 0);
    return Math.max(...ours) <= Math.min(...theirs) || Math.min(...ours) >= Math.max(...theirs);
  });
  if (apart) return [[...ring]];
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
