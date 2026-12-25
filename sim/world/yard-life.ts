import { M } from '../dmath.ts';
import { mulberry32 } from '../rng.ts';
import { boundsTouch, type Bounds, type GardenPad, type HouseLot } from './neighborhoods.ts';

export const YARD_LIFE = {
  seedSalt: 0x7a2d,
  leastDepth: 7,
  inset: 1.25,
  gaps: { house: 0.5, wall: 0.45, pool: 0.9, tree: 1.05, piece: 0.8 },
  patioShift: 1.4,
  patioGap: 0.02,
  poolside: 1.5,
  grillFromWall: 0.95,
  slack: 0.05,
  cell: 32,
  reach: 2,
  tries: 14,
  jitter: 0.09,
  extras: [2, 4],
  sparseExtras: 1,
  sparseDepth: 13,
} as const;

export type YardKind = 'patio' | 'grill' | 'loungers' | 'shed' | 'swings' | 'trampoline' | 'beds' | 'line' | 'firepit' | 'playground' | 'picnic';

export interface YardBox {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly length: number;
  readonly height: number;
}

interface YardShape {
  readonly plot: readonly [width: number, length: number];
  readonly solids: readonly YardBox[];
}

const box = (x: number, z: number, width: number, length: number, height: number): YardBox => ({ x, z, width, length, height });
const pair = (x: number, width: number, length: number, height: number): readonly YardBox[] => [box(-x, 0, width, length, height), box(x, 0, width, length, height)];

export const YARD_SHAPES: Readonly<Record<YardKind, YardShape>> = {
  patio: { plot: [5.4, 3.8], solids: [box(0, 0, 1.24, 1.24, 0.75)] },
  grill: { plot: [1.6, 0.8], solids: [box(0, 0, 1.36, 0.58, 1.12)] },
  loungers: { plot: [2.5, 2.1], solids: pair(0.72, 0.68, 1.92, 0.42) },
  shed: { plot: [3, 3], solids: [box(0, -0.3, 2.7, 2.1, 2.5)] },
  swings: { plot: [3.7, 3.4], solids: pair(1.62, 0.16, 1.9, 2.2) },
  trampoline: { plot: [3.5, 3.5], solids: [box(0, 0, 2.6, 2.6, 0.82)] },
  beds: { plot: [2.7, 3.1], solids: [box(0, -0.95, 2.4, 1, 0.4), box(0, 0.95, 2.4, 1, 0.4)] },
  line: { plot: [5.4, 1.4], solids: pair(2.45, 0.12, 0.12, 2) },
  firepit: { plot: [4.5, 4.5], solids: [box(0, 0, 1.24, 1.24, 0.42)] },
  playground: {
    plot: [14, 9.4],
    solids: [
      ...[-6.52, -3.28, -2.92, 0.32].map((x) => box(x, -1.4, 0.16, 1.9, 2.2)),
      box(2.9, -1.2, 1.5, 1.5, 1.38), ...[2.2, 3.6].flatMap((x) => [-1.9, -0.5].map((z) => box(x, z, 0.1, 0.1, 2.5))),
      box(4.1, -1.2, 0.9, 0.6, 1.05), box(4.95, -1.2, 0.8, 0.6, 0.65), box(5.85, -1.2, 1, 0.6, 0.32),
      box(-3.6, 2.7, 3.1, 0.3, 0.5), box(0.3, 2.8, 0.34, 0.8, 0.72), box(2.1, 2.8, 0.34, 0.8, 0.72), box(5, 2.8, 2.4, 2.4, 0.2),
    ],
  },
  picnic: { plot: [3.2, 3], solids: [box(0, 0, 1.8, 0.76, 0.76), box(0, -0.72, 1.8, 0.28, 0.45), box(0, 0.72, 1.8, 0.28, 0.45)] },
};

const EXTRAS = ['shed', 'swings', 'trampoline', 'beds', 'line', 'firepit'] as const satisfies readonly YardKind[];

export interface YardPiece {
  readonly kind: YardKind;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly tone: number;
}

export interface YardPlace {
  readonly blocks: (bounds: Bounds, margin: number) => boolean;
  readonly trees: readonly { readonly x: number; readonly z: number }[];
}

export interface YardFrame {
  readonly yaw: number;
  at(u: number, d: number): { readonly x: number; readonly z: number };
  box(u0: number, u1: number, d0: number, d1: number): Bounds;
  span(bounds: Bounds): { readonly u0: number; readonly u1: number; readonly d0: number; readonly d1: number };
}

export function yardFrame({ x, z, yaw }: Pick<HouseLot, 'x' | 'z' | 'yaw'>): YardFrame {
  const outX = Math.round(-M.sin(yaw)), outZ = Math.round(-M.cos(yaw));
  const at = (u: number, d: number): { x: number; z: number } => ({ x: x + outX * d - outZ * u, z: z + outZ * d + outX * u });
  return {
    yaw: yaw + M.PI, at,
    box(u0, u1, d0, d1) {
      const a = at(u0, d0), b = at(u1, d1);
      return { minX: Math.min(a.x, b.x), maxX: Math.max(a.x, b.x), minZ: Math.min(a.z, b.z), maxZ: Math.max(a.z, b.z) };
    },
    span({ minX, maxX, minZ, maxZ }) {
      const us = [minX, maxX].flatMap((px) => [minZ, maxZ].map((pz) => (pz - z) * outX - (px - x) * outZ));
      const ds = [minX, maxX].flatMap((px) => [minZ, maxZ].map((pz) => (px - x) * outX + (pz - z) * outZ));
      return { u0: Math.min(...us), u1: Math.max(...us), d0: Math.min(...ds), d1: Math.max(...ds) };
    },
  };
}

export function padBounds({ x, z, yaw, width, length }: GardenPad): Bounds {
  const sin = Math.abs(M.sin(yaw)), cos = Math.abs(M.cos(yaw)), w = (width * cos + length * sin) / 2, l = (width * sin + length * cos) / 2;
  return { minX: x - w, maxX: x + w, minZ: z - l, maxZ: z + l };
}

const farFrom = ({ minX, maxX, minZ, maxZ }: Bounds, x: number, z: number): number =>
  M.hypot(Math.max(minX - x, 0, x - maxX), Math.max(minZ - z, 0, z - maxZ));

export function planYard(lot: HouseLot, { blocks, trees }: YardPlace): YardPiece[] {
  const L = YARD_LIFE, frame = yardFrame(lot), garden = frame.span(lot.garden), depth = garden.d1 - garden.d0;
  if (depth < L.leastDepth || lot.walls.length === 0) return [];
  const random = mulberry32((Math.round(lot.x * 10) * 73856093) ^ (Math.round(lot.z * 10) * 19349663) ^ L.seedSalt);
  const inner = { u0: garden.u0 + L.inset, u1: garden.u1 - L.inset, d0: garden.d0, d1: garden.d1 - L.inset };
  const pieces: YardPiece[] = [], taken: Bounds[] = [], pool = lot.pool ? padBounds(lot.pool) : null;
  const put = (kind: YardKind, u: number, d: number, quarter: 0 | 1 | 2 | 3, houseGap: number = L.gaps.house, loose = true): boolean => {
    const [wide, long] = YARD_SHAPES[kind].plot, [w, l] = quarter % 2 ? [long, wide] : [wide, long];
    if (u - w / 2 < inner.u0 || u + w / 2 > inner.u1 || d - l / 2 < inner.d0 || d + l / 2 > inner.d1) return false;
    const plot = frame.box(u - w / 2, u + w / 2, d - l / 2, d + l / 2);
    if (blocks(plot, houseGap) || lot.walls.some((wall) => boundsTouch(plot, wall, L.gaps.wall)) || (pool && boundsTouch(plot, pool, L.gaps.pool))) return false;
    if (taken.some((other) => boundsTouch(plot, other, L.gaps.piece)) || trees.some((tree) => farFrom(plot, tree.x, tree.z) < L.gaps.tree)) return false;
    taken.push(plot);
    pieces.push({ kind, ...frame.at(u, d), yaw: frame.yaw + quarter * M.PI / 2 + (loose ? (random() * 2 - 1) * L.jitter : 0), tone: random() });
    return true;
  };
  const rear = lot.solids.map(({ bounds }) => frame.span(bounds)).reduce((far, span) => span.d1 > far.d1 ? span : far);
  const [patioWide, patioLong] = YARD_SHAPES.patio.plot, middle = (rear.u0 + rear.u1) / 2, start = rear.d1 + patioLong / 2 + L.patioGap;
  const lean = random() < 0.5 ? -1 : 1, shifts = [lean, -lean, 0, lean * 2, -lean * 2].map((step) => middle + step * L.patioShift);
  const seat = shifts.find((u) => put('patio', Math.min(rear.u1 - patioWide / 2, Math.max(rear.u0 + patioWide / 2, u)), start, 0, 0, false));
  const patio = pieces[0];
  if (seat !== undefined && patio) {
    const spot = frame.span({ minX: patio.x, maxX: patio.x, minZ: patio.z, maxZ: patio.z }), beside = patioWide / 2 + YARD_SHAPES.grill.plot[0] / 2 + L.gaps.piece + L.slack;
    [lean, -lean].some((side) => put('grill', spot.u0 + side * beside, rear.d1 + L.grillFromWall, 0));
  }
  if (pool) {
    const { u0, u1, d0, d1 } = frame.span(pool), [, long] = YARD_SHAPES.loungers.plot, away = long / 2 + L.gaps.pool + L.slack;
    [[(u0 + u1) / 2 + L.poolside, d1 + away, 2], [(u0 + u1) / 2 - L.poolside, d1 + away, 2], [(u0 + u1) / 2, d0 - away, 0]].some(([u = 0, d = 0, quarter]) => put('loungers', u, d, quarter === 0 ? 0 : 2));
  }
  const wanted = depth < L.sparseDepth ? L.sparseExtras : L.extras[0] + Math.floor(random() * (L.extras[1] - L.extras[0] + 1));
  const order = EXTRAS.map((kind) => ({ kind, pick: random() })).sort((a, b) => a.pick - b.pick).slice(0, wanted);
  for (const { kind } of order) {
    const [wide, long] = YARD_SHAPES[kind].plot;
    if (kind === 'shed') {
      const spots = [lean, -lean].map((side) => (side < 0 ? inner.u0 + wide / 2 : inner.u1 - wide / 2));
      if (spots.some((u) => put('shed', u, inner.d1 - long / 2, 2, L.gaps.house, false))) continue;
    }
    for (let i = 0; i < L.tries; i++) {
      const quarter = random() < 0.5 ? 0 : 1, [w, l] = quarter ? [long, wide] : [wide, long];
      const u = inner.u0 + w / 2 + random() * (inner.u1 - inner.u0 - w), d = inner.d0 + l / 2 + random() * (inner.d1 - inner.d0 - l);
      if (put(kind, u, d, quarter)) break;
    }
  }
  return pieces;
}

export interface YardSolid {
  readonly kind: 'fixture';
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly halfWidth: number;
  readonly halfLength: number;
  readonly height: number;
}

export function yardSolids({ kind, x, z, yaw }: YardPiece): YardSolid[] {
  const sin = M.sin(yaw), cos = M.cos(yaw);
  return YARD_SHAPES[kind].solids.map((part) => ({
    kind: 'fixture', x: x + part.x * cos + part.z * sin, y: 0, z: z - part.x * sin + part.z * cos, yaw, halfWidth: part.width / 2, halfLength: part.length / 2, height: part.height,
  }));
}

export function planYards(world: { readonly houseLots: readonly HouseLot[]; readonly blocks: readonly Bounds[] }, trees: YardPlace['trees'], obstacles: readonly Bounds[]): YardPiece[] {
  const { cell, reach } = YARD_LIFE, cells = new Map<string, { readonly standing: Bounds[]; readonly trees: { readonly x: number; readonly z: number }[] }>();
  const visit = ({ minX, maxX, minZ, maxZ }: Bounds, use: (key: string) => void): void => {
    for (let i = Math.floor(minX / cell); i <= Math.floor(maxX / cell); i++) for (let j = Math.floor(minZ / cell); j <= Math.floor(maxZ / cell); j++) use(`${i},${j}`);
  };
  const bucket = (key: string) => {
    const found = cells.get(key) ?? { standing: [], trees: [] };
    cells.set(key, found);
    return found;
  };
  for (const block of [...world.blocks, ...world.houseLots.flatMap(({ solids, pool }) => [...solids.map(({ bounds }) => bounds), ...pool ? [padBounds(pool)] : []]), ...obstacles]) visit(block, (key) => bucket(key).standing.push(block));
  for (const tree of trees) bucket(`${Math.floor(tree.x / cell)},${Math.floor(tree.z / cell)}`).trees.push(tree);
  return world.houseLots.flatMap((lot) => {
    const { minX, maxX, minZ, maxZ } = lot.garden, near = new Set<Bounds>(), rooted: { readonly x: number; readonly z: number }[] = [];
    visit({ minX: minX - reach, maxX: maxX + reach, minZ: minZ - reach, maxZ: maxZ + reach }, (key) => {
      const found = cells.get(key);
      for (const block of found?.standing ?? []) near.add(block);
      rooted.push(...found?.trees ?? []);
    });
    return planYard(lot, { trees: rooted, blocks: (bounds, margin) => [...near].some((block) => boundsTouch(bounds, block, margin)) });
  });
}
