import type { BeachLotLayout } from '../../../sim/world/beach-lots.ts';
import { PORCH, porchLayout } from '../../../sim/world/porches.ts';
import { onAnyRoad, ROADS } from '../../../sim/world/roads.ts';
import type { World } from '../../../sim/world/world.ts';
import type { BoxPlacement } from '../coast/ribbon.ts';
import { seededRandom } from '../random.ts';

export const FRONT_YARD = {
  search: { step: 0.05, reach: 24 },
  meet: 0.12,
  paving: { height: 0.085, joint: 0.022, tints: [0xc8c4bc, 0xcac5ba, 0xc1beb7] },
  drive: { widths: [3.1, 4.05, 4.7], inset: 2.55, panel: 1.77 },
  path: { width: 1.31, slab: 0.79, every: 0.87, tint: 0xd0ccc4 },
  bin: 0.6,
  beds: {
    wall: { depth: 1.2, off: 0.12, inset: 0.4, least: 1.5, most: 30 },
    road: { depth: 1.05, off: 0.95, inset: 0.2, least: 2.2, most: 9 },
  },
  clear: { porch: 0.3, drive: 0.35, path: 0.45 },
  edging: { width: 0.11, height: 0.13, tint: 0xdad6cd },
  mulch: { height: 0.085, tints: [0xb98d68, 0xc09a74, 0xa98663] },
  sink: -0.05,
  plants: {
    every: 0.64, stagger: 0.24, jitter: 0.07, agaveEvery: 3,
    agave: { size: [0.62, 1.1], height: 0.65, width: 1.06 },
    shrub: { size: [0.42, 0.68], across: 1.5, along: 1.3, seat: 0.46 },
    agaves: [0xfff6dd, 0xfffbff, 0xefddab], shrubs: [0xeef2dc, 0xe4f0dd, 0xf4edcf],
  },
} as const;

export type YardBox = BoxPlacement & { readonly tint: number };
export interface Stretch { readonly from: number; readonly to: number }
export interface FrontYard { readonly slabs: readonly YardBox[]; readonly mulch: readonly YardBox[]; readonly agaves: readonly YardBox[]; readonly shrubs: readonly YardBox[] }

const Y = FRONT_YARD;

export function asphaltEdge(world: World, x: number, from: number): number {
  const { step, reach } = Y.search;
  for (let out = 0; out < reach; out += step) if (onAnyRoad(world.index, x, from - out, -ROADS.kerbWidth)) return from - out;
  return from - reach;
}

export function openStretches(whole: Stretch, taken: readonly Stretch[]): Stretch[] {
  return [...taken].sort((a, b) => a.from - b.from).reduce<Stretch[]>((free, cut) => free.flatMap(({ from, to }) => [
    { from, to: Math.min(to, cut.from) }, { from: Math.max(from, cut.to), to },
  ].filter((part) => part.to > part.from)), [whole]);
}

const around = (at: number, width: number, clear: number): Stretch => ({ from: at - width / 2 - clear, to: at + width / 2 + clear });

export function planFrontYard(world: World, { block, style, side, bin }: BeachLotLayout, index: number, ground: (x: number, z: number) => number = () => 0): FrontYard {
  const slabs: YardBox[] = [], mulch: YardBox[] = [], agaves: YardBox[] = [], shrubs: YardBox[] = [];
  const home = world.homes.get(block);
  if (!home) return { slabs, mulch, agaves, shrubs };
  const porch = porchLayout(home, world.facades.get(block)?.form ?? 0), front = block.minZ;
  const entry = home.x + home.entry.x * Math.cos(home.yaw) + home.depth / 2 * Math.sin(home.yaw);
  const width = Y.drive.widths[style] ?? Y.drive.widths[0], lane = side > 0 ? block.maxX - Y.drive.inset : block.minX + Y.drive.inset;
  const step = front - porch.depth - PORCH.tread - Y.paving.joint;
  const crosses = Math.abs(lane - entry) < (width + porch.width) / 2, driveTo = crosses ? step : front;
  const { height, joint, tints } = Y.paving, edge = (x: number): number => asphaltEdge(world, x, front);

  const driveFrom = edge(lane) - Y.meet, count = Math.ceil((driveTo - driveFrom) / Y.drive.panel), panel = (driveTo - driveFrom) / count;
  for (let i = 0; i < count; i++) slabs.push({ x: lane, y: height / 2, z: driveTo - panel * (i + 0.5), yaw: 0, size: [width, height, panel - joint], tint: tints[(i + style) % tints.length] ?? tints[0] });

  const shared = Math.max(0, (width + Y.path.width) / 2 - Math.abs(entry - lane)), walk = Y.path.width - (shared > 0 ? shared + joint : 0), at = entry - side * (Y.path.width - walk) / 2;
  const walks = walk > Y.path.width / 3;
  if (walks) {
    const from = edge(at) - Y.meet, slabCount = Math.round((step - from) / Y.path.every), every = (step - from) / slabCount;
    for (let i = 0; i < slabCount; i++) slabs.push({ x: at, y: height / 2, z: step - every * (i + 0.5), yaw: 0, size: [walk, height, every - (Y.path.every - Y.path.slab)], tint: Y.path.tint });
  }

  const random = seededRandom(index + world.map.seed), drive = around(lane, width, Y.clear.drive), path = walks ? [around(at, walk, Y.clear.path)] : [];
  const bed = (stretch: Stretch, depth: number, middle: (x: number) => number): void => {
    const run = stretch.to - stretch.from, centre = (stretch.from + stretch.to) / 2;
    const slope = Math.atan2(middle(stretch.to) - middle(stretch.from), run), z = (middle(stretch.from) + middle(stretch.to)) / 2, long = run / Math.cos(slope);
    const place = (u: number, v: number): readonly [number, number] => [centre + u * Math.cos(slope) - v * Math.sin(slope), z + u * Math.sin(slope) + v * Math.cos(slope)];
    const box = (u: number, v: number, w: number, tall: number, d: number, tint: number): YardBox => {
      const [x, deep] = place(u, v);
      return { x, y: tall / 2, z: deep, yaw: -slope, size: [w, tall, d], tint };
    };
    const { width: rim, height: tall, tint } = Y.edging;
    for (const way of [-1, 1]) {
      slabs.push(box(0, way * (depth - rim) / 2, long, tall, rim, tint));
      slabs.push(box(way * (long - rim) / 2, 0, rim, tall, depth - rim * 2, tint));
    }
    mulch.push(box(0, 0, long - rim * 2, Y.mulch.height, depth - rim * 2, Y.mulch.tints[style] ?? Y.mulch.tints[0]));
    const { every, stagger, jitter, agaveEvery, agave, shrub } = Y.plants, root = Y.mulch.height + Y.sink, planted = Math.floor((long - rim * 2) / every);
    for (let i = 0; i < planted; i++) {
      const [x, deep] = place(((i + 0.5) / planted - 0.5) * (long - rim * 2) + (random() - 0.5) * jitter * 2, (i % 2 ? 1 : -1) * stagger * depth / 2 + (random() - 0.5) * jitter), yaw = random() * Math.PI * 2;
      if ((i + index) % agaveEvery === 0) {
        const size = agave.size[0] + random() * (agave.size[1] - agave.size[0]);
        agaves.push({ x, y: ground(x, deep) + root, z: deep, yaw, size: [size * agave.width, size * agave.height, size * agave.width], tint: Y.plants.agaves[(i + index) % Y.plants.agaves.length] ?? Y.plants.agaves[0] });
      } else {
        const tall = shrub.size[0] + random() * (shrub.size[1] - shrub.size[0]);
        shrubs.push({ x, y: ground(x, deep) + root + tall * shrub.seat, z: deep, yaw, size: [tall * shrub.across, tall, tall * shrub.along], tint: Y.plants.shrubs[i % Y.plants.shrubs.length] ?? Y.plants.shrubs[0] });
      }
    }
  };
  const fill = ({ depth, inset, least, most }: { readonly depth: number; readonly inset: number; readonly least: number; readonly most: number }, taken: readonly Stretch[], middle: (x: number) => number): void => {
    for (const { from, to } of openStretches({ from: block.minX + inset, to: block.maxX - inset }, taken)) {
      if (to - from < least) continue;
      const half = Math.min(to - from, most) / 2, centre = (from + to) / 2;
      bed({ from: centre - half, to: centre + half }, depth, middle);
    }
  };
  const { wall, road } = Y.beds;
  fill(wall, [around(entry, porch.width, Y.clear.porch), ...(crosses ? [] : [drive]), ...(bin ? [around(bin.x, bin.halfWidth * 2, Y.bin / 2)] : [])], () => front - wall.off - wall.depth / 2);
  fill(road, [drive, ...path], (x) => edge(x) + road.off + road.depth / 2);
  return { slabs, mulch, agaves, shrubs };
}
