import { M } from '../dmath.ts';
import { insideRect } from './grocery.ts';
import type { LooseProp } from './loose-props.ts';
import { LOT_LIFE } from './city-lot-life.ts';
import type { WorldMap } from './malibu.ts';
import { PARK_PATH, type ParkPaths } from './park-paths.ts';
import type { TreeSpot } from './town-planting.ts';
import type { WorldLayout } from './world.ts';
import { YARD_SHAPES, type YardPiece } from './yard-life.ts';

export const PARK_GROUNDS = {
  reach: 72,
  quiet: 22,
  treeGap: 1.6,
  bench: { every: 19, first: 8, offset: 0.72, tree: 1.5, facing: [-3.4, 3.4], fromPad: 1.1 },
  lamp: { every: 24, offset: 0.95, tree: 1.7 },
  nudges: [0, 2.2, -2.2, 4.4, -4.4],
  slope: 0.5,
  sites: [
    { playground: [-11.4, -58, 0.12], picnics: [[-7, -20, 0.3], [-11.4, -14.5, -0.4], [7, -27, 1.2], [7.5, 34, 0.2], [-7.4, 41, -0.5]] },
    { playground: [11.8, 48, 0.26], picnics: [[-7, -58, 0.4], [-12, -52.5, -0.3], [8, -50, 1.3], [7.2, -36, 0.2], [-8, 65, -0.4]] },
  ],
} as const;

const P = PARK_GROUNDS;

export function planParkGrounds(map: WorldMap, trails: ParkPaths): YardPiece[] {
  if (trails.length === 0) return [];
  return trails.flatMap((trail) => {
    const index = map.parks.findIndex(([x, z]) => x === trail.x && z === trail.z), site = P.sites[index];
    if (!site) return [];
    const [lateral, along, yaw] = site.playground;
    return [
      { kind: 'playground' as const, x: trail.at(along) + lateral, z: trail.z + along, yaw, tone: index / P.sites.length },
      ...site.picnics.map(([side, v, turn], i) => ({ kind: 'picnic' as const, x: trail.at(v) + side, z: trail.z + v, yaw: turn, tone: i / site.picnics.length })),
    ];
  });
}

export function onParkGround(grounds: readonly YardPiece[], x: number, z: number, margin = 0): boolean {
  return grounds.some((piece) => {
    const [width, length] = YARD_SHAPES[piece.kind].plot, dx = x - piece.x, dz = z - piece.z, reach = (width + length) / 2 + margin * 2;
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) return false;
    const sin = M.sin(piece.yaw), cos = M.cos(piece.yaw);
    return Math.abs(dx * cos - dz * sin) < width / 2 + margin && Math.abs(dx * sin + dz * cos) < length / 2 + margin;
  });
}

export interface ParkSeating {
  readonly benches: readonly LooseProp[];
  readonly lamps: readonly LooseProp[];
}

export function planParkSeating(world: Pick<WorldLayout, 'trails' | 'parkGrounds' | 'grocery'>, trees: readonly TreeSpot[]): ParkSeating {
  const benches: LooseProp[] = [], lamps: LooseProp[] = [], [width, height, depth] = LOT_LIFE.bench.size, foot = LOT_LIFE.pole.foot / 2;
  const near = trees.filter((tree) => world.trails.some((trail) => Math.max(Math.abs(tree.x - trail.x), Math.abs(tree.z - trail.z)) < PARK_PATH.reach));
  const clear = (x: number, z: number, gap: number): boolean => !near.some((tree) => M.hypot(tree.x - x, tree.z - z) < gap)
    && ![...benches, ...lamps].some((prop) => M.hypot(prop.x - x, prop.z - z) < width)
    && !(world.grocery && insideRect(world.grocery.site, x, z, width))
    && !world.trails.some((trail) => M.hypot(trail.x - x, trail.z - z) < P.quiet);
  const seat = (x: number, z: number, yaw: number): void => {
    benches.push({ kind: 'loose', model: 'bench', x, y: 0, z, yaw, halfWidth: width / 2, halfLength: depth / 2, height });
  };
  for (const { kind, x, z, yaw } of world.parkGrounds) {
    if (kind !== 'playground') continue;
    const sin = M.sin(yaw), cos = M.cos(yaw), out = YARD_SHAPES[kind].plot[1] / 2 + P.bench.fromPad;
    for (const u of P.bench.facing) {
      const spot = { x: x + u * cos + out * sin, z: z - u * sin + out * cos };
      if (clear(spot.x, spot.z, P.bench.tree)) seat(spot.x, spot.z, yaw + M.PI);
    }
  }
  for (const trail of world.trails) {
    const place = (v: number, side: number, offset: number) => {
      const slope = (trail.at(v + P.slope) - trail.at(v - P.slope)) / (2 * P.slope), run = M.hypot(1, slope), across = PARK_PATH.halfWidth + PARK_PATH.shoulder + offset;
      return { x: trail.at(v) + side * across / run, z: trail.z + v - side * across * slope / run, heading: M.atan2(slope, 1) };
    };
    const row = (every: number, first: number, turn: number, offset: number, gap: number, put: (x: number, z: number, heading: number, side: number) => void): void => {
      for (let i = 0; first + i * every <= 2 * P.reach; i++) {
        const side = (i + turn) % 2 ? 1 : -1;
        P.nudges.some((nudge) => {
          const v = first + i * every - P.reach + nudge, { x, z, heading } = place(v, side, offset);
          if (Math.abs(v) > P.reach || !clear(x, z, gap) || onParkGround(world.parkGrounds, x, z, depth)) return false;
          put(x, z, heading, side);
          return true;
        });
      }
    };
    row(P.bench.every, P.bench.first, 0, P.bench.offset, P.bench.tree, (x, z, heading, side) => seat(x, z, heading - side * M.PI / 2));
    row(P.lamp.every, 0, 1, P.lamp.offset, P.lamp.tree, (x, z, heading) => {
      lamps.push({ kind: 'loose', model: 'lot-light', x, y: 0, z, yaw: heading, halfWidth: foot, halfLength: foot, height: LOT_LIFE.pole.height });
    });
  }
  return { benches, lamps };
}
