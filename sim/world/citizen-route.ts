import { M } from '../dmath.ts';
import { clamp } from '../math.ts';
import { blocksNear, pushOutOfBlocks, shoreAt, type World } from './world.ts';

export const CITIZEN_ROUTE = {
  cellMetres: 1,
  bodyRadius: 0.55,
  bodyHeight: 1.8,
  shoreBufferMetres: 4,
  marginMetres: 60,
  mostCells: 40000,
  cellsPerTick: 240,
  eagerness: 1.15,
  snapCells: 6,
  finePerCell: 2,
  lookAheadMetres: 1.6,
  openGroundStep: 0.75,
  openGroundSteps: 24,
  wallGap: 0.6,
} as const;

export interface RoutePoint { readonly x: number; readonly z: number }

interface RouteMemory {
  readonly cells: Map<number, boolean>;
  readonly routes: Map<string, readonly RoutePoint[]>;
  readonly searches: Map<string, RouteSearch>;
}

type Cell = readonly [number, number];

interface OpenCell { readonly cx: number; readonly cz: number; readonly cost: number; readonly rank: number }

interface RouteSearch {
  readonly start: RoutePoint;
  readonly end: RoutePoint;
  readonly from: Cell;
  readonly to: Cell;
  readonly open: OpenCell[];
  readonly costs: Map<number, number>;
  readonly parents: Map<number, Cell>;
  readonly closed: Set<number>;
}

const OPEN_GROUND = Array.from({ length: (CITIZEN_ROUTE.openGroundSteps * 2 + 1) ** 2 }, (_, i) => {
  const side = CITIZEN_ROUTE.openGroundSteps * 2 + 1;
  const x = (i % side - CITIZEN_ROUTE.openGroundSteps) * CITIZEN_ROUTE.openGroundStep;
  const z = (Math.floor(i / side) - CITIZEN_ROUTE.openGroundSteps) * CITIZEN_ROUTE.openGroundStep;
  return { x, z, far: x * x + z * z };
}).sort((a, b) => a.far - b.far);
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
const KEY = { offset: 1 << 15, stride: 1 << 16 } as const;
const memories = new WeakMap<World, RouteMemory>();

function memoryOf(world: World): RouteMemory {
  const known = memories.get(world);
  if (known) return known;
  const fresh: RouteMemory = { cells: new Map(), routes: new Map(), searches: new Map() };
  memories.set(world, fresh);
  return fresh;
}

const keyOf = (cx: number, cz: number): number => (cx + KEY.offset) * KEY.stride + cz + KEY.offset;
const centre = (cell: number): number => cell * CITIZEN_ROUTE.cellMetres;
const cellOf = (metres: number): number => Math.round(metres / CITIZEN_ROUTE.cellMetres);

function standsFree(world: World, x: number, z: number): boolean {
  return z < shoreAt(world.map, x) - CITIZEN_ROUTE.shoreBufferMetres &&
    pushOutOfBlocks(world, x, z, CITIZEN_ROUTE.bodyRadius, 0, CITIZEN_ROUTE.bodyHeight) === null;
}

function underRoof(world: World, x: number, z: number, gap: number): boolean {
  return blocksNear(world, x, z, gap).some((index) => {
    const block = world.blocks[index];
    return block !== undefined && x > block.minX - gap && x < block.maxX + gap && z > block.minZ - gap && z < block.maxZ + gap;
  });
}

export function openGround(world: World, x: number, z: number): RoutePoint {
  if (!underRoof(world, x, z, 0)) return { x, z };
  for (const step of OPEN_GROUND) {
    const spotX = x + step.x, spotZ = z + step.z;
    if (!underRoof(world, spotX, spotZ, CITIZEN_ROUTE.wallGap) && standsFree(world, spotX, spotZ)) return { x: spotX, z: spotZ };
  }
  return { x, z };
}

function fineFree(world: World, memory: RouteMemory, fx: number, fz: number): boolean {
  const key = keyOf(fx, fz), known = memory.cells.get(key);
  if (known !== undefined) return known;
  const fine = CITIZEN_ROUTE.cellMetres / CITIZEN_ROUTE.finePerCell, free = standsFree(world, fx * fine, fz * fine);
  memory.cells.set(key, free);
  return free;
}

function cellFree(world: World, memory: RouteMemory, cx: number, cz: number): boolean {
  return fineFree(world, memory, cx * CITIZEN_ROUTE.finePerCell, cz * CITIZEN_ROUTE.finePerCell);
}

function opensOut(world: World, memory: RouteMemory, cx: number, cz: number): boolean {
  return cellFree(world, memory, cx, cz) &&
    NEIGHBOURS.some(([dx, dz]) => (dx === 0 || dz === 0) && cellFree(world, memory, cx + dx, cz + dz));
}

function nearestFreeCell(world: World, memory: RouteMemory, x: number, z: number): Cell | null {
  const cx = cellOf(x), cz = cellOf(z);
  let best: Cell | null = null, bestDist = Number.POSITIVE_INFINITY;
  for (let dx = -CITIZEN_ROUTE.snapCells; dx <= CITIZEN_ROUTE.snapCells; dx++) {
    for (let dz = -CITIZEN_ROUTE.snapCells; dz <= CITIZEN_ROUTE.snapCells; dz++) {
      const dist = M.hypot(centre(cx + dx) - x, centre(cz + dz) - z);
      if (dist < bestDist && opensOut(world, memory, cx + dx, cz + dz)) {
        best = [cx + dx, cz + dz];
        bestDist = dist;
      }
    }
  }
  return best;
}

function pushOpen(heap: OpenCell[], cell: OpenCell): void {
  let i = heap.length;
  heap.push(cell);
  while (i > 0) {
    const up = (i - 1) >> 1, parent = heap[up];
    if (!parent || parent.rank <= cell.rank) break;
    heap[i] = parent;
    i = up;
  }
  heap[i] = cell;
}

function popOpen(heap: OpenCell[]): OpenCell | undefined {
  const top = heap[0], last = heap.pop();
  if (!last || heap.length === 0) return top;
  let i = 0;
  for (;;) {
    let child = i * 2 + 1;
    const left = heap[child], right = heap[child + 1];
    if (!left) break;
    if (right && right.rank < left.rank) child++;
    const next = heap[child];
    if (!next || next.rank >= last.rank) break;
    heap[i] = next;
    i = child;
  }
  heap[i] = last;
  return top;
}

const headingRank = (to: Cell, cx: number, cz: number): number => M.hypot(cx - to[0], cz - to[1]) * CITIZEN_ROUTE.eagerness;

function beginSearch(start: RoutePoint, end: RoutePoint, from: Cell, to: Cell): RouteSearch {
  return {
    start, end, from, to, open: [{ cx: from[0], cz: from[1], cost: 0, rank: headingRank(to, from[0], from[1]) }],
    costs: new Map([[keyOf(from[0], from[1]), 0]]), parents: new Map(), closed: new Set(),
  };
}

function tracePath({ to, parents }: RouteSearch): RoutePoint[] {
  const path: RoutePoint[] = [];
  for (let at: Cell | undefined = to; at; at = parents.get(keyOf(at[0], at[1]))) path.push({ x: centre(at[0]), z: centre(at[1]) });
  return path.reverse();
}

function openNeighbours(world: World, memory: RouteMemory, search: RouteSearch, { cx, cz, cost }: OpenCell): void {
  const { from, to, closed, costs, parents, open } = search, margin = Math.ceil(CITIZEN_ROUTE.marginMetres / CITIZEN_ROUTE.cellMetres);
  for (const [dx, dz] of NEIGHBOURS) {
    const nx = cx + dx, nz = cz + dz, next = keyOf(nx, nz);
    if (nx < Math.min(from[0], to[0]) - margin || nx > Math.max(from[0], to[0]) + margin) continue;
    if (nz < Math.min(from[1], to[1]) - margin || nz > Math.max(from[1], to[1]) + margin) continue;
    if (closed.has(next) || !cellFree(world, memory, nx, nz)) continue;
    if (dx !== 0 && dz !== 0 && !(cellFree(world, memory, nx, cz) && cellFree(world, memory, cx, nz))) continue;
    const total = cost + M.hypot(dx, dz);
    if (total >= (costs.get(next) ?? Number.POSITIVE_INFINITY)) continue;
    costs.set(next, total);
    parents.set(next, [cx, cz]);
    pushOpen(open, { cx: nx, cz: nz, cost: total, rank: total + headingRank(to, nx, nz) });
  }
}

function runSearch(world: World, memory: RouteMemory, search: RouteSearch, most: number): { readonly used: number; readonly route: readonly RoutePoint[] | null } {
  const { start, end, to, open, closed } = search;
  for (let used = 0; used < most; used++) {
    const cell = popOpen(open);
    if (!cell || closed.size >= CITIZEN_ROUTE.mostCells) return { used, route: [start, end] };
    const key = keyOf(cell.cx, cell.cz);
    if (closed.has(key)) continue;
    closed.add(key);
    if (cell.cx === to[0] && cell.cz === to[1]) return { used, route: [start, ...straighten(world, memory, tracePath(search)), end] };
    openNeighbours(world, memory, search, cell);
  }
  return { used: most, route: null };
}

function sees(world: World, memory: RouteMemory, a: RoutePoint, b: RoutePoint): boolean {
  const fine = CITIZEN_ROUTE.finePerCell / CITIZEN_ROUTE.cellMetres, steps = Math.ceil(M.hypot(b.x - a.x, b.z - a.z) * fine);
  for (let i = 1; i < steps; i++) {
    if (!fineFree(world, memory, Math.round((a.x + (b.x - a.x) * i / steps) * fine), Math.round((a.z + (b.z - a.z) * i / steps) * fine))) return false;
  }
  return true;
}

function straighten(world: World, memory: RouteMemory, path: readonly RoutePoint[]): RoutePoint[] {
  const first = path[0], corners = path.filter((p, i) => {
    const before = path[i - 1], after = path[i + 1];
    return !before || !after || after.x - p.x !== p.x - before.x || after.z - p.z !== p.z - before.z;
  });
  if (!first) return [];
  const out: RoutePoint[] = [first];
  let anchor = first, last = first;
  for (const point of corners) {
    if (!sees(world, memory, anchor, point)) {
      out.push(last);
      anchor = last;
    }
    last = point;
  }
  out.push(last);
  return out;
}

export function walkRoute(world: World, startX: number, startZ: number, endX: number, endZ: number): readonly RoutePoint[] | null {
  const memory = memoryOf(world), name = `${startX},${startZ},${endX},${endZ}`, known = memory.routes.get(name);
  if (known) return known;
  if (memory.searches.has(name)) return null;
  const start = { x: startX, z: startZ }, end = { x: endX, z: endZ }, direct = [start, end];
  if (!sees(world, memory, start, end)) {
    const from = nearestFreeCell(world, memory, startX, startZ), to = nearestFreeCell(world, memory, endX, endZ);
    if (from && to) {
      memory.searches.set(name, beginSearch(start, end, from, to));
      return null;
    }
  }
  memory.routes.set(name, direct);
  return direct;
}

export function planRoutes(world: World, cells: number = CITIZEN_ROUTE.cellsPerTick): boolean {
  const memory = memoryOf(world);
  let left = cells;
  for (const [name, search] of memory.searches) {
    if (left <= 0) break;
    const { used, route } = runSearch(world, memory, search, left);
    left -= used + 1;
    if (!route) break;
    memory.routes.set(name, route);
    memory.searches.delete(name);
  }
  return memory.searches.size === 0;
}

export function aheadOnRoute(route: readonly RoutePoint[], x: number, z: number): RoutePoint {
  let best = Number.POSITIVE_INFINITY, leg = 0, along = 0;
  for (let i = 0; i + 1 < route.length; i++) {
    const a = route[i], b = route[i + 1];
    if (!a || !b) continue;
    const dx = b.x - a.x, dz = b.z - a.z, length = M.hypot(dx, dz);
    const t = length > 1e-6 ? clamp(((x - a.x) * dx + (z - a.z) * dz) / (length * length), 0, 1) : 1;
    const off = M.hypot(a.x + dx * t - x, a.z + dz * t - z);
    if (off <= best) {
      best = off;
      leg = i;
      along = t * length;
    }
  }
  let left = along + CITIZEN_ROUTE.lookAheadMetres;
  for (let i = leg; i + 1 < route.length; i++) {
    const a = route[i], b = route[i + 1];
    if (!a || !b) break;
    const length = M.hypot(b.x - a.x, b.z - a.z);
    if (left < length) return { x: a.x + (b.x - a.x) * left / length, z: a.z + (b.z - a.z) * left / length };
    left -= length;
  }
  return route[route.length - 1] ?? { x, z };
}

const legLengths = (route: readonly RoutePoint[]): number[] =>
  route.slice(1).map((b, i) => M.hypot(b.x - (route[i]?.x ?? b.x), b.z - (route[i]?.z ?? b.z)));

export const routeLength = (route: readonly RoutePoint[]): number => legLengths(route).reduce((sum, length) => sum + length, 0);

export function alongRoute(route: readonly RoutePoint[], share: number): RoutePoint {
  const lengths = legLengths(route);
  let left = clamp(share, 0, 1) * routeLength(route);
  for (const [i, length] of lengths.entries()) {
    const a = route[i], b = route[i + 1];
    if (a && b && left <= length) {
      const t = length > 1e-6 ? left / length : 1;
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    }
    left -= length;
  }
  return route[route.length - 1] ?? { x: 0, z: 0 };
}
