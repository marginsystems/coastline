import { M } from '../dmath.ts';
import { mulberry32 } from '../rng.ts';
import { CITY_LOT, cityLotPaved, overlapsRect, type CityLot, type LotAxis } from './city-lots.ts';
import { insideRect } from './grocery.ts';
import type { Rect } from './grocery-store.ts';
import type { LooseProp } from './loose-props.ts';
import { onAnyRoad } from './roads.ts';
import type { TreeSpot } from './town-planting.ts';
import type { Block, WorldLayout } from './world.ts';

export const LOT_LIFE = {
  occupancy: [0.12, 0.52],
  crowding: 0.55,
  mostChance: 0.94,
  backedIn: 0.22,
  drift: { across: 0.13, along: 0.17, yaw: 0.028 },
  compactShare: 0.28,
  cars: { sedan: [1.84, 1.45, 4.9], compact: [1.88, 1.539, 4.43] },
  lift: 0.01,
  pole: { height: 7.4, foot: 0.5, every: 24, edge: 0.9, stagger: 0.25, nudges: [0, 2.4, -2.4, 4.8, -4.8], pathEvery: 21, pathOffset: 2.3, entryNudges: [0, 1.5, -1.5, 3, -3] },
  tree: { median: 13, path: 8.5, pathOffset: 4.4, outer: 11.5, outerShare: 0.72, size: [0.68, 0.94], medianSize: [0.6, 0.76], canopies: [3.9, 3.2, 2.6], wall: 0.5, gap: 6.2, trunk: 0.6, sink: 0.06, jitter: 0.9, bed: 0.8 },
  bench: { every: 17, offset: 0.62, size: [1.74, 0.93, 0.66] },
  leastPath: 12,
  streetEnd: 4.5,
  treeInset: 6,
  seedSalt: 0x51ed,
} as const;

export type LotCarModel = keyof typeof LOT_LIFE.cars;

export interface LotCar { readonly prop: LooseProp; readonly model: LotCarModel; readonly tone: number }

export interface LotLife {
  readonly cars: readonly LotCar[];
  readonly lamps: readonly LooseProp[];
  readonly benches: readonly LooseProp[];
  readonly trees: readonly TreeSpot[];
}

interface Spot { readonly x: number; readonly z: number }

const pointOn = (axis: LotAxis, across: number, along: number): Spot => axis === 'z' ? { x: across, z: along } : { x: along, z: across };
const between = (random: () => number, [low, high]: readonly [number, number]): number => low + (high - low) * random();
const wallGap = (blocks: readonly Block[], { x, z }: Spot): number => blocks.reduce((best, block) => (
  Math.min(best, M.hypot(Math.max(block.minX - x, 0, x - block.maxX), Math.max(block.minZ - z, 0, z - block.maxZ)))), Infinity);

function parkCars(lot: CityLot, random: () => number): LotCar[] {
  const share = between(random, LOT_LIFE.occupancy), middle = lot.axis === 'z' ? (lot.site.minZ + lot.site.maxZ) / 2 : (lot.site.minX + lot.site.maxX) / 2;
  const depths = lot.stalls.map((stall) => Math.abs((lot.axis === 'z' ? stall.z : stall.x) - middle));
  const deepest = Math.max(1, ...depths), cars: LotCar[] = [];
  for (const [i, stall] of lot.stalls.entries()) {
    const nearness = 1 - 2 * (depths[i] ?? 0) / deepest;
    const taken = random() < Math.min(LOT_LIFE.mostChance, share * (1 + LOT_LIFE.crowding * nearness));
    const model: LotCarModel = random() < LOT_LIFE.compactShare ? 'compact' : 'sedan';
    const backed = random() < LOT_LIFE.backedIn, tone = random();
    const { across, along, yaw } = LOT_LIFE.drift;
    const u = (random() * 2 - 1) * across, v = (random() * 2 - 1) * along, turn = (random() * 2 - 1) * yaw;
    if (!taken) continue;
    const sin = M.sin(stall.yaw), cos = M.cos(stall.yaw), [width, height, length] = LOT_LIFE.cars[model];
    cars.push({
      model, tone,
      prop: {
        kind: 'loose', model: 'parked-sedan', x: stall.x + cos * u + sin * v, y: LOT_LIFE.lift, z: stall.z - sin * u + cos * v,
        yaw: stall.yaw + turn + (backed ? M.PI : 0), halfWidth: width / 2, halfLength: length / 2, height,
      },
    });
  }
  return cars;
}

const walks = (lot: CityLot): Rect[] => lot.paved.flatMap(({ surface, rect }) => {
  const wide = lot.axis === 'z' ? rect.maxZ - rect.minZ : rect.maxX - rect.minX, long = lot.axis === 'z' ? rect.maxX - rect.minX : rect.maxZ - rect.minZ;
  return surface === 'paving' && Math.abs(wide - CITY_LOT.path) < 0.01 && long >= LOT_LIFE.leastPath ? [rect] : [];
});

const lamp = ({ x, z }: Spot, yaw: number): LooseProp => ({
  kind: 'loose', model: 'lot-light', x, y: 0, z, yaw, halfWidth: LOT_LIFE.pole.foot / 2, halfLength: LOT_LIFE.pole.foot / 2, height: LOT_LIFE.pole.height,
});

export function planLotLife(world: WorldLayout, sidewalk: number, planted: readonly TreeSpot[]): LotLife {
  const cars: LotCar[] = [], lamps: LooseProp[] = [], benches: LooseProp[] = [], trees: TreeSpot[] = [];
  for (const lot of world.cityLots) {
    const random = mulberry32((Math.round(lot.site.minX * 10) * 73856093) ^ (Math.round(lot.site.minZ * 10) * 19349663) ^ LOT_LIFE.seedSalt);
    const reach = { minX: lot.bounds.minX - 20, maxX: lot.bounds.maxX + 20, minZ: lot.bounds.minZ - 20, maxZ: lot.bounds.maxZ + 20 };
    const blocks = world.blocks.filter((block) => overlapsRect(block, reach));
    const rooted: { x: number; z: number; canopyRadius: number }[] = planted.filter(({ x, z }) => insideRect(reach, x, z)).map(({ x, z, canopyRadius }) => ({ x, z, canopyRadius: canopyRadius ?? 2.4 }));
    const open = (spot: Spot, radius: number, bedded = false): boolean => !onAnyRoad(world.index, spot.x, spot.z, sidewalk + radius)
      && (bedded || !cityLotPaved([lot], spot.x, spot.z, radius)) && wallGap(blocks, spot) > radius;
    const free = (spot: Spot, radius: number): boolean => ![...lamps, ...benches].some((prop) => M.hypot(prop.x - spot.x, prop.z - spot.z) < radius + prop.halfWidth);
    const light = (spot: Spot, yaw: number): boolean => {
      const clear = open(spot, LOT_LIFE.pole.foot / 2) && !rooted.some((tree) => M.hypot(tree.x - spot.x, tree.z - spot.z) < 2);
      if (clear) lamps.push(lamp(spot, yaw));
      return clear;
    };
    const lightRow = (across: number, from: number, to: number, shift: number, yaw: number): void => {
      const lights = Math.max(1, Math.round((to - from) / LOT_LIFE.pole.every)), step = (to - from) / lights;
      for (let i = 0; i < lights; i++) LOT_LIFE.pole.nudges.some((nudge) => light(pointOn(lot.axis, across, from + (i + shift) * step + nudge), yaw));
    };
    const plant = (spot: Spot, size: readonly [number, number], bedded = false): void => {
      const t = LOT_LIFE.tree;
      if (!open(spot, t.trunk, bedded) || !free(spot, 1.6)) return;
      const wall = wallGap(blocks, spot) - t.wall;
      const canopyRadius = t.canopies.find((radius) => radius <= wall && rooted.every((other) => M.hypot(other.x - spot.x, other.z - spot.z) >= Math.min(t.gap, radius + other.canopyRadius)));
      if (canopyRadius === undefined) return;
      const tree: TreeSpot = { ...spot, y: -t.sink, size: between(random, size), kind: random() < 0.5 ? 'broadleaf' : 'broadleaf-compact', canopyRadius };
      trees.push(tree);
      rooted.push({ ...spot, canopyRadius });
    };
    cars.push(...parkCars(lot, random));
    const lanes = [...new Set(lot.modules.map(({ aisle }) => aisle))].sort((a, b) => a - b);
    const [firstLane, secondLane] = lanes, acrossYaw = lot.axis === 'z' ? 0 : M.PI / 2;
    for (const module of lot.modules) {
      const from = module.from, to = module.from + module.count * CITY_LOT.stall.width;
      const outer = CITY_LOT.aisle / 2 + CITY_LOT.stall.depth + LOT_LIFE.pole.edge, { stagger } = LOT_LIFE.pole;
      for (const side of module.sides) {
        const across = module.aisle + side * outer, between = lanes.some((lane) => (lane - module.aisle) * side > 0);
        if (!between) lightRow(across, from, to, side > 0 ? 1 - stagger : stagger, acrossYaw);
      }
      if (firstLane !== undefined && secondLane !== undefined) {
        if (module.aisle !== firstLane) continue;
        const median = (firstLane + secondLane) / 2;
        lightRow(median, from, to, 0.5, acrossYaw);
        const count = Math.floor((to - from) / LOT_LIFE.tree.median);
        for (let i = 0; i <= count; i++) plant(pointOn(lot.axis, median, from + 1.5 + i * (to - from - 3) / Math.max(1, count)), LOT_LIFE.tree.medianSize);
      }
    }
    for (const walk of walks(lot)) {
      const from = lot.axis === 'z' ? walk.minX : walk.minZ, to = lot.axis === 'z' ? walk.maxX : walk.maxZ, middle = lot.axis === 'z' ? (walk.minZ + walk.maxZ) / 2 : (walk.minX + walk.maxX) / 2;
      const at = (along: number, off: number): Spot => lot.axis === 'z' ? { x: along, z: middle + off } : { x: middle + off, z: along };
      const span = to - from, half = CITY_LOT.path / 2, posts = Math.max(1, Math.floor(span / LOT_LIFE.pole.pathEvery));
      for (let i = 0; i < posts; i++) light(at(from + (i + 0.5) * span / posts, (i % 2 ? -1 : 1) * LOT_LIFE.pole.pathOffset), acrossYaw + M.PI / 2);
      const seats = Math.floor((span - LOT_LIFE.streetEnd * 2) / LOT_LIFE.bench.every);
      for (let i = 0; i < seats; i++) {
        const side = i % 2 ? 1 : -1, spot = at(from + LOT_LIFE.streetEnd + (i + 0.35) * LOT_LIFE.bench.every, side * (half + LOT_LIFE.bench.offset));
        const [width, height, depth] = LOT_LIFE.bench.size;
        const yaw = lot.axis === 'z' ? (side > 0 ? M.PI : 0) : (side > 0 ? -M.PI / 2 : M.PI / 2);
        if (!open(spot, depth / 2) || !free(spot, 1.4) || rooted.some((tree) => M.hypot(tree.x - spot.x, tree.z - spot.z) < 2)) continue;
        benches.push({ kind: 'loose', model: 'bench', ...spot, y: 0, yaw, halfWidth: width / 2, halfLength: depth / 2, height });
      }
      const t = LOT_LIFE.tree, first = from + LOT_LIFE.treeInset, row = span - LOT_LIFE.treeInset * 2, steps = Math.floor(row / t.path);
      for (let i = 0; i < steps; i++) {
        const along = first + (i + 0.5) * row / steps;
        for (const side of [-1, 1]) {
          plant(at(along + (random() * 2 - 1) * t.jitter, side * t.pathOffset), t.size);
          if (random() < t.outerShare) plant(at(along + row / steps / 2 + (random() * 2 - 1) * t.jitter * 2, side * (t.outer + random() * t.jitter * 3)), t.size);
        }
      }
    }
    for (const { minX, maxX, minZ, maxZ } of lot.beds) plant({ x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 }, [LOT_LIFE.tree.bed, LOT_LIFE.tree.size[1]], true);
    for (const { aisle, end, from, count } of lot.modules) {
      const along = (spot: Spot): number => lot.axis === 'z' ? spot.z : spot.x, across = (spot: Spot): number => lot.axis === 'z' ? spot.x : spot.z;
      const inner = end < 0 ? from : from + count * CITY_LOT.stall.width;
      const gate = lot.entries.find((entry) => Math.abs(across(entry) - aisle) < 0.01 && (along(entry) - inner) * end > 0);
      if (!gate) continue;
      const outside = lanes.some((lane) => lane > aisle) ? -1 : 1, beside = CITY_LOT.aisle / 2 + LOT_LIFE.pole.edge, middle = (along(gate) + inner) / 2;
      [outside, -outside].some((side) => LOT_LIFE.pole.entryNudges.some((nudge) => {
        const spot = pointOn(lot.axis, aisle + side * beside, middle + nudge);
        return free(spot, LOT_LIFE.pole.foot) && light(spot, acrossYaw);
      }));
    }
  }
  return { cars, lamps, benches, trees };
}
