import { M } from '../dmath.ts';
import type { BeachAccess } from './beach-access.ts';
import { createRng } from '../rng.ts';
import type { LooseModel, LooseProp } from './loose-props.ts';
import { circleOutOfMound } from './push-geometry.ts';
import { onAnyRoad } from './roads.ts';
import type { StreetObstacle } from './street-scenery.ts';
import type { WorldMap } from './malibu.ts';
import type { WorldLayout } from './world.ts';

export const BEACH_CAMP = {
  seed: 6121,
  spacing: [15, 34],
  fromVerge: 13,
  fromShore: 11,
  minBeach: 30,
  edge: 40,
  roadMargin: 7,
  blockMargin: 5,
  reach: 3.4,
  netReach: 7.5,
  netEvery: 9,
  sink: 0.03,
  netSlack: 0.025,
  chairShare: 0.82,
  secondChairShare: 0.6,
  coolerShare: 0.55,
  boardShare: 0.36,
  secondTowelShare: 0.7,
  umbrella: { halfWidth: 0.24, halfLength: 0.24, height: 2.28 },
  chair: { halfWidth: 0.31, halfLength: 0.36, height: 0.78 },
  cooler: { halfWidth: 0.31, halfLength: 0.19, height: 0.42 },
  board: { halfWidth: 0.26, halfLength: 0.07, height: 1.86 },
  net: { halfWidth: 4.55, halfLength: 0.06, height: 2.24, post: 0.09, mesh: 1.06 },
  towel: [0.88, 1.82],
} as const;

export type BeachModel = Extract<LooseModel, 'beach-umbrella' | 'beach-chair' | 'beach-cooler' | 'beach-board' | 'beach-net'>;

export interface BeachItem {
  readonly x: number;
  readonly z: number;
  readonly model: BeachModel;
  readonly shade: number;
  readonly prop: LooseProp;
}

export interface BeachTowel {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly shade: number;
}

export interface BeachCamps {
  readonly items: readonly BeachItem[];
  readonly towels: readonly BeachTowel[];
}

const SIZE = {
  'beach-umbrella': BEACH_CAMP.umbrella, 'beach-chair': BEACH_CAMP.chair, 'beach-cooler': BEACH_CAMP.cooler,
  'beach-board': BEACH_CAMP.board, 'beach-net': BEACH_CAMP.net,
} as const;

const netParts = (): LooseProp['parts'] => {
  const { halfWidth, height, post, mesh } = BEACH_CAMP.net;
  return [
    { x: post / 2 - halfWidth, y: 0, z: 0, size: [post, height, post] },
    { x: halfWidth - post / 2, y: 0, z: 0, size: [post, height, post] },
    { x: 0, y: (height - mesh) / 2, z: 0, size: [halfWidth * 2, mesh, 0.03] },
  ];
};

const obstacleReach = (other: StreetObstacle): number =>
  'radius' in other ? other.radius : 'halfWidth' in other ? M.hypot(other.halfWidth, other.halfLength) : 1;

export interface BeachGround {
  blocksNear(world: WorldLayout, x: number, z: number, radius: number): readonly number[];
  sandStartAt(world: WorldLayout, x: number): number;
  sandSurfaceHeight(world: WorldLayout, x: number, z: number): number;
  shoreAt(map: WorldMap, x: number): number;
}

export function planBeachCamps(world: WorldLayout, { blocksNear, sandStartAt, sandSurfaceHeight, shoreAt }: BeachGround, access: readonly BeachAccess[], occupied: readonly StreetObstacle[]): BeachCamps {
  const random = createRng(world.map.seed + BEACH_CAMP.seed);
  const items: BeachItem[] = [], towels: BeachTowel[] = [];
  const { minX, maxX } = world.map.bounds;
  const onSand = occupied.filter(({ x, z }) => z > sandStartAt(world, x) - 2);
  const clear = (x: number, z: number, reach: number): boolean => {
    if (onAnyRoad(world.index, x, z, BEACH_CAMP.roadMargin + reach)) return false;
    const margin = BEACH_CAMP.blockMargin + reach;
    for (const index of blocksNear(world, x, z, margin)) {
      const block = world.blocks[index];
      if (block && x > block.minX - margin && x < block.maxX + margin && z > block.minZ - margin && z < block.maxZ + margin) return false;
    }
    if (access.some((path) => Math.abs(x - path.x) < path.width / 2 + reach && z > path.from - reach && z < path.to + reach)) return false;
    if (world.mounds.some((mound) => circleOutOfMound(mound, x, z, reach))) return false;
    return !onSand.some((other) => M.hypot(other.x - x, other.z - z) < obstacleReach(other) + reach + 0.6);
  };
  const add = (model: BeachModel, x: number, z: number, yaw: number): void => {
    const { halfWidth, halfLength, height } = SIZE[model];
    const y = sandSurfaceHeight(world, x, z) - BEACH_CAMP.sink;
    items.push({ x, z, model, shade: random.next(), prop: { kind: 'loose', model, x, y, z, yaw, halfWidth, halfLength, height, ...(model === 'beach-net' ? { parts: netParts() } : {}) } });
  };
  const lay = (x: number, z: number, yaw: number): void => {
    towels.push({ x, y: sandSurfaceHeight(world, x, z), z, yaw, shade: random.next() });
  };
  let camp = 0;
  for (let x = minX + BEACH_CAMP.edge; x < maxX - BEACH_CAMP.edge; x += random.range(...BEACH_CAMP.spacing)) {
    const verge = sandStartAt(world, x), shore = shoreAt(world.map, x);
    const from = verge + BEACH_CAMP.fromVerge, to = shore - BEACH_CAMP.fromShore;
    if (shore - verge < BEACH_CAMP.minBeach || to <= from) continue;
    const across = random.next(), z = from + (to - from) * across;
    const net = ++camp % BEACH_CAMP.netEvery === 0;
    if (!clear(x, z, net ? BEACH_CAMP.netReach : BEACH_CAMP.reach)) continue;
    const facing = random.range(-0.35, 0.35), sin = M.sin(facing), cos = M.cos(facing);
    if (net) {
      const span = BEACH_CAMP.net.halfWidth, middle = sandSurfaceHeight(world, x, z);
      if ([-span, span].some((u) => Math.abs(sandSurfaceHeight(world, x + u * cos, z - u * sin) - middle) > BEACH_CAMP.netSlack)) continue;
      add('beach-net', x, z, facing);
      continue;
    }
    const at = (u: number, v: number): readonly [number, number] => [x + u * cos + v * sin, z - u * sin + v * cos];
    add('beach-umbrella', x, z, random.range(0, M.PI * 2));
    const side = random.next() < 0.5 ? -1 : 1;
    const seat = at(side * 0.95, 0.25), rest = at(-side * 1.05, 0.55), spare = at(-side * 2.15, 0.7), chest = at(side * 0.25, -0.85), stuck = at(side * 2.2, -0.6);
    const seated = random.next() < BEACH_CAMP.chairShare;
    if (seated) add('beach-chair', ...seat, facing + random.range(-0.2, 0.2));
    if (seated && random.next() < BEACH_CAMP.secondChairShare) add('beach-chair', ...rest, facing + random.range(-0.25, 0.25));
    else lay(...rest, facing + random.range(-0.15, 0.15));
    if (random.next() < BEACH_CAMP.secondTowelShare) lay(...spare, facing + random.range(-0.2, 0.2));
    if (random.next() < BEACH_CAMP.coolerShare) add('beach-cooler', ...chest, facing + random.range(-0.5, 0.5));
    if (random.next() < BEACH_CAMP.boardShare) add('beach-board', ...stuck, facing + random.range(-0.4, 0.4));
  }
  return { items, towels };
}
