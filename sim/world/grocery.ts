import { M } from '../dmath.ts';
import type { LooseProp, LooseModel } from './loose-props.ts';
import { GROCERY_STORE, type FixtureKind, boxFixture, planStore, type Fixture, type Rect, type StoreLayout } from './grocery-store.ts';
import { nearestRoad, type RoadIndex } from './roads.ts';
import type { StreetObstacle } from './street-scenery.ts';
import type { TreeSpot } from './town-planting.ts';

export const GROCERY = {
  site: { minX: 10, maxX: 86, minZ: 18, maxZ: 110 },
  lot: { minX: 13, maxX: 79.5, minZ: 59, maxZ: 107.5 },
  lotY: 0.04,
  driveLanding: 0.024,
  rows: [
    { minX: 20, maxX: 31, double: true },
    { minX: 38, maxX: 49, double: true },
    { minX: 56, maxX: 67, double: true },
    { minX: 74, maxX: 79.5, double: false },
  ],
  aisles: [16.5, 34.5, 52.5, 70.5],
  aisleWidth: 7,
  fireLane: { minZ: 59, maxZ: 66 },
  rearAisle: { minZ: 100.7, maxZ: 107.5 },
  stall: { width: 2.7, depth: 5.5, count: 11, fromZ: 68.5 },
  islandDepth: 2.5,
  islandInset: 0.35,
  kerb: { width: 0.15, height: 0.15 },
  soilY: 0.12,
  entries: [
    { road: 'avenue-0', x: 11.5, z: 84, halfWidth: 4, across: 'x' },
    { road: 'street-120', x: 52.5, z: 108.75, halfWidth: 4, across: 'z' },
  ],
  accessible: [[1, 1, 0], [2, 0, 0]],
  accessAisles: [[1, 1, 1], [2, 0, 1]],
  corrals: [[1, 0, 6], [2, 1, 4], [0, 1, 8]],
  parked: [
    [0, 1, 0, 'white'], [0, 1, 2, 'silver'], [1, 1, 3, 'red'], [1, 0, 1, 'black'], [2, 0, 2, 'blue'],
    [2, 0, 5, 'cream'], [2, 1, 1, 'silver'], [3, 0, 3, 'white'], [0, 0, 4, 'blue'],
  ],
  looseCarts: [[27.2, 63.4, 0.45], [45.6, 103.2, 1.9], [63.8, 62.6, -0.7]],
  corral: { width: 1.7, length: 4.4, height: 1.05 },
  cart: { width: 0.58, length: 0.95, height: 1.0 },
  pole: { width: 0.64, height: 9.2 },
  pylon: { x: 11.5, z: 104, width: 2.4, depth: 0.5, height: 6.4, post: 0.45 },
  tree: { size: 0.72, canopy: 2.6, offset: 3.1 },
  strips: {
    west: { x: 11.4, zs: [64, 72, 95] },
    east: { x: 82.6, zs: [63, 74, 85, 96, 104] },
    south: { z: 108.85, xs: [25, 37, 66, 75] },
  },
  stripTreeSize: 0.62,
} as const;

export type StallUse = 'open' | 'accessible' | 'access-aisle' | 'corral';

export interface Stall {
  readonly row: number;
  readonly half: number;
  readonly index: number;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly use: StallUse;
}

export interface Island extends Rect {
  readonly row: number;
  readonly light: boolean;
}

export interface GroceryDrive {
  readonly road: string;
  readonly s: number;
  readonly side: number;
  readonly halfWidth: number;
  readonly surface: Rect;
  readonly fromY: number;
}

export interface LotArrow {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}

export interface ParkedCar {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly paint: string;
}

export interface GroceryPlan {
  readonly site: Rect;
  readonly lot: Rect;
  readonly lotY: number;
  readonly store: StoreLayout;
  readonly stalls: readonly Stall[];
  readonly islands: readonly Island[];
  readonly drives: readonly GroceryDrive[];
  readonly arrows: readonly LotArrow[];
  readonly lots: readonly Fixture[];
  readonly trees: readonly TreeSpot[];
  readonly parked: readonly ParkedCar[];
  readonly bodies: ReadonlyMap<Fixture, LooseProp>;
  readonly obstacles: readonly StreetObstacle[];
}

const G = GROCERY;

function planStalls(): Stall[] {
  const stalls: Stall[] = [];
  const { width, depth, count, fromZ } = G.stall;
  G.rows.forEach((row, r) => {
    const halves = row.double ? 2 : 1;
    for (let half = 0; half < halves; half++) {
      const minX = row.minX + half * depth, maxX = minX + depth;
      for (let index = 0; index < count; index++) {
        const minZ = fromZ + index * width, maxZ = minZ + width;
        const match = (list: readonly (readonly number[])[]): boolean => list.some(([a, b, c]) => a === r && b === half && c === index);
        const use: StallUse = match(G.accessible) ? 'accessible' : match(G.accessAisles) ? 'access-aisle' : match(G.corrals) ? 'corral' : 'open';
        stalls.push({ row: r, half, index, x: (minX + maxX) / 2, z: (minZ + maxZ) / 2, yaw: half === 0 ? M.PI / 2 : -M.PI / 2, minX, maxX, minZ, maxZ, use });
      }
    }
  });
  return stalls;
}

function planIslands(): Island[] {
  const { fromZ, count, width } = G.stall;
  const end = fromZ + count * width;
  return G.rows.flatMap((row, r) => [
    { row: r, light: row.double, minX: row.minX + G.islandInset, maxX: row.maxX - G.islandInset, minZ: fromZ - G.islandDepth, maxZ: fromZ },
    { row: r, light: row.double, minX: row.minX + G.islandInset, maxX: row.maxX - G.islandInset, minZ: end, maxZ: end + G.islandDepth },
  ]);
}

function planDrives(index: RoadIndex): GroceryDrive[] {
  return G.entries.flatMap((entry) => {
    const hit = nearestRoad(index, entry.x, entry.z, 30);
    if (!hit || hit.road.id !== entry.road) return [];
    const sample = hit.road.samples[hit.index];
    if (!sample) return [];
    const surface = entry.across === 'x'
      ? { minX: G.site.minX, maxX: G.lot.minX, minZ: entry.z - entry.halfWidth, maxZ: entry.z + entry.halfWidth }
      : { minX: entry.x - entry.halfWidth, maxX: entry.x + entry.halfWidth, minZ: G.lot.maxZ, maxZ: G.site.maxZ };
    const along = (entry.x - sample.x) * sample.tx + (entry.z - sample.z) * sample.tz;
    return [{ road: entry.road, s: sample.s + along, side: Math.sign(hit.lateral), halfWidth: entry.halfWidth, surface, fromY: G.driveLanding }];
  });
}

function planArrows(): LotArrow[] {
  const arrows: LotArrow[] = [];
  const { fromZ, count, width } = G.stall;
  const mid = fromZ + count * width / 2;
  for (const x of G.aisles) {
    arrows.push({ x: x + 1.6, z: mid + 6, yaw: M.PI });
    arrows.push({ x: x - 1.6, z: mid - 6, yaw: 0 });
  }
  const lane = (G.fireLane.minZ + G.fireLane.maxZ) / 2;
  arrows.push({ x: 26, z: lane + 1.6, yaw: M.PI / 2 }, { x: 62, z: lane - 1.6, yaw: -M.PI / 2 });
  const rear = (G.rearAisle.minZ + G.rearAisle.maxZ) / 2;
  arrows.push({ x: 30, z: rear + 1.6, yaw: M.PI / 2 }, { x: 70, z: rear - 1.6, yaw: -M.PI / 2 });
  return arrows;
}

function lotFixtures(stalls: readonly Stall[], islands: readonly Island[]): Fixture[] {
  const fixtures: Fixture[] = [];
  const k = G.kerb;
  for (const island of islands) {
    fixtures.push(boxFixture('kerb', island.minX, island.maxX, island.minZ, island.maxZ, 0, k.height));
    if (island.light) {
      const x = (island.minX + island.maxX) / 2, z = (island.minZ + island.maxZ) / 2;
      fixtures.push(boxFixture('pole', x - G.pole.width / 2, x + G.pole.width / 2, z - G.pole.width / 2, z + G.pole.width / 2, k.height, G.pole.height - k.height));
    }
  }
  const c = G.corral, cart = G.cart;
  for (const stall of stalls) {
    if (stall.use !== 'corral') continue;
    fixtures.push({ kind: 'corral', x: stall.x, y: G.lotY, z: stall.z, yaw: 0, width: c.length, depth: c.width, height: c.height });
  }
  for (const [x, z, yaw] of G.looseCarts) fixtures.push({ kind: 'cart', x, y: G.lotY, z, yaw, width: cart.width, depth: cart.length, height: cart.height });
  const p = G.pylon;
  fixtures.push({ kind: 'pylon', x: p.x, y: 0, z: p.z, yaw: 0, width: p.width, depth: p.depth, height: p.height });
  return fixtures;
}

function planTrees(islands: readonly Island[]): TreeSpot[] {
  const trees: TreeSpot[] = [];
  const spot = (x: number, z: number, size: number): TreeSpot => ({ x, y: G.soilY - 0.1, z, size, kind: 'broadleaf-compact', canopyRadius: G.tree.canopy });
  for (const island of islands) {
    const x = (island.minX + island.maxX) / 2, z = (island.minZ + island.maxZ) / 2;
    if (island.minZ < G.stall.fromZ) continue;
    if (island.light) trees.push(spot(x - G.tree.offset, z, G.tree.size), spot(x + G.tree.offset, z, G.tree.size));
    else trees.push(spot(x, z, G.tree.size));
  }
  const s = G.strips;
  for (const z of s.west.zs) trees.push(spot(s.west.x, z, G.stripTreeSize));
  for (const z of s.east.zs) trees.push(spot(s.east.x, z, G.stripTreeSize));
  for (const x of s.south.xs) trees.push(spot(x, s.south.z, G.stripTreeSize));
  return trees;
}

const FIXTURE_MODELS = {
  wall: null, glass: null, kerb: null, cooler: null,
  shelf: 'gondola', produce: 'produce-stand', checkout: 'checkout', freezer: 'ice-chest', water: 'water-pallet',
  firewood: 'wood-pallet', 'cart-bay': 'cart-bay', bollard: 'bollard', corral: 'cart-return', cart: 'trolley',
  pole: 'lot-light', pylon: 'market-sign',
} as const satisfies Record<FixtureKind, LooseModel | null>;

export function fixtureObstacle(fixture: Fixture): StreetObstacle {
  const { x, y, z, yaw, width, depth, height } = fixture;
  const model = FIXTURE_MODELS[fixture.kind];
  const pose = { x, y, z, yaw, halfWidth: width / 2, halfLength: depth / 2, height };
  if (fixture.kind === 'kerb') return { kind: 'fixture', mountable: true, ...pose };
  return model ? { kind: 'loose', model, ...pose } : { kind: 'fixture', ...pose };
}

export function planGrocery(index: RoadIndex): GroceryPlan {
  const store = planStore();
  const stalls = planStalls();
  const islands = planIslands();
  const lots = lotFixtures(stalls, islands);
  const byKey = new Map(stalls.map((stall) => [`${stall.row}:${stall.half}:${stall.index}`, stall]));
  const parked = G.parked.flatMap(([row, half, at, paint]) => {
    const stall = byKey.get(`${row}:${half}:${at}`);
    return stall && stall.use === 'open' ? [{ x: stall.x, z: stall.z, yaw: stall.yaw, paint }] : [];
  });
  const bodies = new Map<Fixture, LooseProp>();
  const obstacles = [...store.fixtures, ...lots].map((fixture) => {
    const body = fixtureObstacle(fixture);
    if (body.kind === 'loose') bodies.set(fixture, body);
    return body;
  });
  return {
    site: G.site, lot: G.lot, lotY: G.lotY, store, stalls, islands, drives: planDrives(index), arrows: planArrows(),
    lots, trees: planTrees(islands), parked, bodies, obstacles,
  };
}

export const insideRect = (rect: Rect, x: number, z: number, margin = 0): boolean =>
  x >= rect.minX - margin && x <= rect.maxX + margin && z >= rect.minZ - margin && z <= rect.maxZ + margin;

export function marketGrade(plan: GroceryPlan, x: number, z: number): number {
  if (!insideRect(plan.site, x, z)) return 0;
  if (z > plan.store.apron.maxZ && z < plan.lot.minZ && x >= plan.store.apron.minX && x <= plan.store.apron.maxX) {
    if (Math.abs(x - plan.store.door.x) >= GROCERY_STORE.apron.crossingHalf) return GROCERY_STORE.apron.kerbHeight;
    const t = (z - plan.store.apron.maxZ) / (plan.lot.minZ - plan.store.apron.maxZ);
    return GROCERY_STORE.floorY + (plan.lotY - GROCERY_STORE.floorY) * t;
  }
  if (insideRect(plan.store.footprint, x, z) || insideRect(plan.store.apron, x, z)) return GROCERY_STORE.floorY;
  if (plan.islands.some((island) => insideRect(island, x, z))) return G.kerb.height;
  if (insideRect(plan.lot, x, z)) return plan.lotY;
  const entry = plan.drives.find((drive) => insideRect(drive.surface, x, z));
  if (!entry) return 0;
  const r = entry.surface;
  const t = entry.road === G.entries[0].road ? (r.maxX - x) / (r.maxX - r.minX) : (z - r.minZ) / (r.maxZ - r.minZ);
  return plan.lotY + (entry.fromY - plan.lotY) * t;
}

export function groceryPaved(plan: GroceryPlan, x: number, z: number, margin = 0): boolean {
  if (insideRect(plan.lot, x, z, margin) || insideRect(plan.store.footprint, x, z, margin) || insideRect(plan.store.apron, x, z, margin)) return true;
  return plan.drives.some((drive) => insideRect(drive.surface, x, z, margin));
}

export function groceryLawnCut(plan: GroceryPlan, x: number, z: number, margin = 0): boolean {
  return groceryPaved(plan, x, z, margin) || insideRect(GROCERY_STORE.deliveryPad, x, z, margin);
}

export function groceryDriveNear(plan: GroceryPlan, x: number, z: number, reach: number): boolean {
  return plan.drives.some(({ surface }) => insideRect(surface, x, z, reach));
}
