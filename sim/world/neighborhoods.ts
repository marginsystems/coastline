import { M } from '../dmath.ts';
import type { RoadLayout, Road, RoadIndex, Point } from './roads.ts';
import { nearestRoad, roadSample } from './roads.ts';
import type { TreeSpot } from './town-planting.ts';

export const NEIGHBORHOOD = {
  halfWidth: 4.6,
  sidewalk: 4,
  cornerClearance: 13,
  sideYard: [3.4, 6.4],
  frontYard: [5.5, 9.5],
  planScale: [0.94, 1.08],
  driveWidth: 5,
  pathWidth: 1.5,
  backYards: [25, 18, 13, 9],
  yardOverlap: 1.8,
  shortYard: 3,
  carShare: 0.46,
  carRoom: 5.6,
  carSize: [1.84, 1.45, 4.9],
  carGap: 0.35,
  flatsBay: 7,
  palmSpacing: 25,
  palmSetback: 1.1,
  palmPadClearance: 3.4,
  aligned: 0.955,
  neighbourGap: 1.4,
  wallClearance: 4.6,
  yardClearance: 4.2,
  moundClearance: 4,
  hedgeShare: 0.5,
  hedgeHeight: [0.7, 1.25],
  hedgeThickness: 0.7,
  wallHeight: 1.75,
  wallThickness: 0.2,
  poolShare: 0.28,
  poolSize: [4.2, 8.4],
  treeShare: [0.8, 0.62, 0.45],
  treeSize: [0.72, 1.15],
  treeClearance: 1.7,
  treeCanopy: [1.6, 4.4],
  treeWallGap: 0.1,
  apartmentShare: 0.2,
  industryReach: 84,
  indexCell: 32,
  seed: 90210,
} as const;

export interface HouseMass {
  readonly part: 'main' | 'upper' | 'wing' | 'garage';
  readonly u0: number;
  readonly u1: number;
  readonly back: number;
  readonly front: number;
  readonly height: number;
}

const mass = (part: HouseMass['part'], u0: number, u1: number, back: number, front: number, height: number): HouseMass => ({ part, u0, u1, back, front, height });

export interface HouseFitting {
  readonly u0: number;
  readonly u1: number;
  readonly back: number;
  readonly front: number;
  readonly height: number;
}

const posts = (front: number, size: number, height: number, ...at: readonly number[]): readonly HouseFitting[] =>
  at.map((u) => ({ u0: u - size / 2, u1: u + size / 2, back: front - size / 2, front: front + size / 2, height }));

const rail = (u0: number, u1: number): HouseFitting => ({ u0, u1, back: 1.95, front: 2.05, height: 1.12 });

export interface HousePlan {
  readonly masses: readonly HouseMass[];
  readonly fittings: readonly HouseFitting[];
  readonly door: number;
  readonly entry: number;
}

export const HOUSE_STYLES = ['stucco', 'craftsman', 'modern', 'cottage', 'spanish', 'ranch', 'duplex', 'colonial', 'apartments'] as const;

export type HouseStyle = typeof HOUSE_STYLES[number];

export const HOUSE_PLANS: Record<HouseStyle, HousePlan> = {
  stucco: { door: -1.4, entry: 0, fittings: posts(1.42, 0.42, 2.6, -2.85, 0.05), masses: [mass('main', -8, 2.4, -10, 0, 5.9), mass('garage', 2.4, 8, -8, -1.2, 3)] },
  craftsman: { door: -2.4, entry: 0, fittings: [...posts(2, 0.66, 2.72, -7.05, -3.7, -0.9, 1.65), ...posts(-5, 1, 6.3, -8.35), rail(-7.1, -3.7), rail(-0.9, 1.7)], masses: [mass('main', -8, 2.6, -11, 0, 3.5), mass('garage', 3.2, 8, -11, -5, 2.8)] },
  modern: { door: 0.6, entry: -1.4, fittings: posts(-0.2, 0.2, 3.1, -7.8), masses: [mass('main', -8, 2, -10.5, -1.4, 3.1), mass('upper', -8, -1.2, -9.5, 0, 6.3), mass('garage', 2, 8, -8, -0.6, 2.9)] },
  cottage: { door: 0.4, entry: -1.6, fittings: posts(-0.35, 0.14, 2.5, -0.7, 1.5), masses: [mass('main', -7, 2, -10, -1.6, 3), mass('wing', -7, -2.4, -1.6, 0, 3), mass('garage', 2.5, 7, -9, -3, 2.7)] },
  spanish: { door: -2, entry: -2.2, fittings: [{ u0: -0.5, u1: 3, back: -0.8, front: -0.5, height: 0.9 }], masses: [mass('main', -9, 3, -10.5, -3.4, 3.3), mass('wing', -9, -4.2, -3.4, 0, 3.3), mass('upper', -3.2, -0.8, -3.4, -2.2, 4.7), mass('garage', 3, 9, -9.4, -2.4, 2.9)] },
  ranch: { door: -1, entry: 0, fittings: posts(1.7, 0.15, 2.34, -6.2, -3.6, 0.8), masses: [mass('main', -11, 4.4, -9, 0, 2.8), mass('garage', 4.4, 11, -8, 0.8, 2.8)] },
  duplex: { door: 1.2, entry: -0.8, fittings: [], masses: [mass('main', -7.6, -0.4, -10.5, 0, 6), mass('wing', -0.4, 2.8, -9.5, -0.8, 4.2), mass('garage', 2.8, 7.6, -8, -0.4, 2.8)] },
  colonial: { door: -2.6, entry: 0, fittings: posts(1.15, 0.22, 2.75, -3.67, -1.53), masses: [mass('main', -8.2, 3, -9, 0, 5.8), mass('garage', 3, 8.2, -7.6, -1, 2.8)] },
  apartments: { door: 0, entry: 0, fittings: [{ u0: -1.7, u1: -0.52, back: 0, front: 0.5, height: 9.2 }, { u0: 0.52, u1: 1.7, back: 0, front: 0.5, height: 9.2 }], masses: [mass('main', -12, 12, -12, 0, 9)] },
};

const RESIDENTIAL_CYCLE = HOUSE_STYLES.filter((style) => style !== 'apartments');

export const planWidth = ({ masses }: HousePlan): number => Math.max(...masses.map(({ u1 }) => u1)) - Math.min(...masses.map(({ u0 }) => u0));
export const planDepth = ({ masses }: HousePlan): number => -Math.min(...masses.map(({ back }) => back));

const street = (id: string, name: string, points: readonly Point[]): RoadLayout =>
  ({ id, name, kind: 'street', closed: false, residential: true, halfWidth: NEIGHBORHOOD.halfWidth, points });

export const NEIGHBORHOOD_ROADS: readonly RoadLayout[] = [
  street('seaview', 'Seaview Terrace', [[400, 12], [640, 4], [880, -44], [1100, -96], [1381.6, -110]]),
  street('palm-canyon', 'Palm Canyon Rd', [[400, -104], [640, -112], [880, -158], [1100, -200], [1383, -210]]),
  street('paradise', 'Paradise Cove Dr', [[400, -216], [640, -226], [880, -268], [1100, -304], [1380, -300]]),
  street('bonsall', 'Bonsall Dr', [[400, -330], [640, -338], [880, -374], [1100, -406], [1367.8, -400]]),
  street('cliffside', 'Cliffside Dr', [[400, -446], [640, -450], [880, -482], [1100, -512], [1325.4, -505]]),
  street('overlook', 'Overlook Dr', [[400, -545], [640, -549], [880, -566], [1100, -574]]),
  street('sandpiper', 'Sandpiper St', [[400, 236], [640, 234], [880, 196], [1100, 146], [1382.5, 130]]),
  street('driftwood', 'Driftwood Dr', [[400, 408], [640, 350], [880, 318], [1100, 282], [1382.4, 270]]),
  street('wavecrest', 'Wavecrest Ave', [[640, 442], [880, 436], [1100, 418], [1356.8, 405]]),
  street('dolphin', 'Dolphin Way', [[639.9, 526.9], [640, 442], [640, 350], [640, 234], [640, 120.8], [640, 4], [640, -112], [640, -226], [640, -338], [640, -450], [639.5, -642]]),
  street('pelican', 'Pelican Ln', [[880, 547.4], [880, 436], [880, 318], [880, 196], [880, 72.8], [880, -44], [880, -158], [880, -268], [880, -374], [880, -482], [879.5, -642.7]]),
  street('heron', 'Heron Ave', [[1099.6, 553.9], [1100, 418], [1100, 282], [1100, 146], [1099.7, 20], [1100, -96], [1100, -200], [1100, -304], [1100, -406], [1100, -512], [1100.2, -633.1]]),
  street('las-flores', 'Las Flores Dr', [[-400, 306], [-600, 314], [-820, 286], [-1040, 292], [-1340, 300]]),
  street('carbon-mesa', 'Carbon Mesa Rd', [[-400, 416], [-600, 424], [-820, 408], [-1040, 424], [-1333.4, 429.6]]),
  street('big-rock', 'Big Rock Ln', [[-599.8, 523.7], [-600, 424], [-600, 314]]),
  street('sea-lion', 'Sea Lion Pl', [[-819.6, 533.7], [-820, 408], [-820, 286]]),
  street('mesa-link', 'Mesa Link Rd', [[-1040.1, 547.6], [-1040, 424], [-1040, 292], [-1104, 200], [-1112, 100], [-1099.9, -6.5]]),
];

export interface Bounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface Residence {
  readonly style: HouseStyle;
  readonly part: HouseMass['part'];
}

export interface GardenStrip extends Bounds {
  readonly height: number;
}

export interface GardenPad {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly width: number;
  readonly length: number;
}

export interface HouseLot {
  readonly style: HouseStyle;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly mirrored: boolean;
  readonly scale: number;
  readonly tone: number;
  readonly garden: Bounds;
  readonly solids: readonly { readonly bounds: Bounds; readonly residence: Residence; readonly height: number }[];
  readonly yard: Bounds;
  readonly lawn: readonly Point[];
  readonly car: GardenPad | null;
  readonly berth: GardenPad | null;
  readonly drive: GardenPad | null;
  readonly path: GardenPad;
  readonly hedges: readonly GardenStrip[];
  readonly walls: readonly GardenStrip[];
  readonly fittings: readonly GardenStrip[];
  readonly pool: GardenPad | null;
  readonly trees: readonly TreeSpot[];
}

export const boundsTouch = (a: Bounds, b: Bounds, margin: number): boolean =>
  a.minX - margin < b.maxX && a.maxX + margin > b.minX && a.minZ - margin < b.maxZ && a.maxZ + margin > b.minZ;

export function inResidentialZone(index: RoadIndex, block: Bounds): boolean {
  const hit = nearestRoad(index, (block.minX + block.maxX) / 2, (block.minZ + block.maxZ) / 2, NEIGHBORHOOD.industryReach);
  return hit?.road.id !== 'harbor';
}

const between = (random: () => number, range: readonly [number, number]): number => range[0] + (range[1] - range[0]) * random();

interface Plot {
  box(u0: number, u1: number, v0: number, v1: number): Bounds;
  pad(u: number, v: number, width: number, length: number): GardenPad;
  readonly yaw: number;
}

function plotAt(x: number, z: number, outX: number, outZ: number): Plot {
  const at = (u: number, v: number): Point => [x + outX * v - outZ * u, z + outZ * v + outX * u];
  const yaw = Math.abs(outX) > 0 ? (outX > 0 ? -Math.PI / 2 : Math.PI / 2) : (outZ > 0 ? Math.PI : 0);
  return {
    yaw,
    box(u0, u1, v0, v1) {
      const a = at(u0, v0), b = at(u1, v1);
      return { minX: Math.min(a[0], b[0]), maxX: Math.max(a[0], b[0]), minZ: Math.min(a[1], b[1]), maxZ: Math.max(a[1], b[1]) };
    },
    pad(u, v, width, length) {
      const [px, pz] = at(u, v);
      return { x: px, z: pz, yaw, width, length };
    },
  };
}

function clearOfRoads(index: RoadIndex, box: Bounds, clearance: number): boolean {
  const step = 4;
  for (let x = box.minX; x < box.maxX + step; x += step) {
    for (let z = box.minZ; z < box.maxZ + step; z += step) {
      const hit = nearestRoad(index, Math.min(x, box.maxX), Math.min(z, box.maxZ), 20);
      if (hit && hit.distance < hit.road.halfWidth + clearance) return false;
    }
  }
  return true;
}

function atCorner(road: Road, index: RoadIndex, at: number): boolean {
  const sample = roadSample(road, at);
  return index.roads.some((other) => other !== road && [-1, 0, 1].some((side) => {
    const x = sample.x + sample.nx * side * NEIGHBORHOOD.cornerClearance, z = sample.z + sample.nz * side * NEIGHBORHOOD.cornerClearance;
    const hit = nearestRoad(index, x, z, NEIGHBORHOOD.cornerClearance);
    return hit?.road === other;
  }));
}

function kerbAt(index: RoadIndex, road: Road, plot: Plot, u: number, from: number): number {
  const reach = road.halfWidth + NEIGHBORHOOD.sidewalk;
  let v = from;
  for (let pass = 0; pass < 6; pass++) {
    const { x, z } = plot.pad(u, v, 0, 0), hit = nearestRoad(index, x, z, 24);
    if (!hit) break;
    v -= hit.distance - reach;
  }
  return v;
}

function plantLot(plot: Plot, random: () => number, half: number, side: number, front: number, back: number, depth: number): TreeSpot[] {
  const trees: TreeSpot[] = [];
  const spots = [[-side * half * 0.62, front - 2.8], [side * half * 0.4, back + depth * 0.8], [-side * half * 0.7, back + depth * 0.5]] as const;
  for (const [i, [u, v]] of spots.entries()) {
    const chance = random(), size = between(random, NEIGHBORHOOD.treeSize), kind = random() < 0.5 ? 'broadleaf' : 'broadleaf-compact';
    if (chance > (NEIGHBORHOOD.treeShare[i] ?? 0)) continue;
    const at = plot.pad(u, v, 0, 0);
    trees.push({ x: at.x, y: 0, z: at.z, size, kind });
  }
  return trees;
}

export function planHouseLots(index: RoadIndex, seeded: (seed: number) => () => number, taken: readonly Bounds[], mounds: readonly Bounds[]): HouseLot[] {
  const look = NEIGHBORHOOD;
  const lots: HouseLot[] = [];
  const built: Bounds[] = [...taken];
  const random = seeded(look.seed);
  let turn = 0;
  const isAvenue = (road: Road): boolean => Math.abs(roadSample(road, 0).tz) > Math.abs(roadSample(road, 0).tx);
  const streets = index.roads.filter((road) => road.residential);
  for (const road of [...streets.filter(isAvenue), ...streets.filter((road) => !isAvenue(road))]) {
    const avenue = isAvenue(road);
    for (const side of [-1, 1]) {
      for (let s = 12; s < road.length - 12;) {
        const flats = random() < look.apartmentShare && avenue;
        const style: HouseStyle = flats ? 'apartments' : RESIDENTIAL_CYCLE[(turn * 3 + Math.floor(random() * 3)) % RESIDENTIAL_CYCLE.length] ?? 'stucco';
        const plan = HOUSE_PLANS[style], scale = between(random, look.planScale);
        const width = planWidth(plan) * scale, depth = planDepth(plan), step = width + between(random, look.sideYard);
        turn++;
        const at = Math.round((s + step / 2) / road.spacing);
        const sample = roadSample(road, at);
        const outX = sample.nx * side, outZ = sample.nz * side;
        const alongX = Math.abs(outX) > Math.abs(outZ);
        const yard = between(random, look.frontYard), tone = random(), mirrored = random() < 0.5, wing = mirrored ? -1 : 1;
        const hedged = random() < look.hedgeShare, hedge = between(random, look.hedgeHeight), swims = random() < look.poolShare;
        const blocked = Math.max(Math.abs(outX), Math.abs(outZ)) < look.aligned || atCorner(road, index, at);
        const plot = plotAt(sample.x, sample.z, alongX ? Math.sign(outX) : 0, alongX ? 0 : Math.sign(outZ));
        const kerb = road.halfWidth + look.sidewalk, front = kerb + yard, back = front + depth;
        const whole = plot.box(-width / 2, width / 2, front, back + look.shortYard);
        if (blocked || built.some((other) => boundsTouch(whole, other, look.neighbourGap))
          || lots.some(({ garden }) => boundsTouch(whole, garden, -look.yardOverlap))
          || mounds.some((mound) => boundsTouch(whole, mound, look.moundClearance))
          || !clearOfRoads(index, plot.box(-width / 2, width / 2, front, back), look.wallClearance)) {
          s += look.sideYard[1];
          continue;
        }
        s += step;
        built.push(whole);
        const deep = look.backYards.find((reach) => {
          const garden = plot.box(-step / 2, step / 2, back, back + reach);
          return clearOfRoads(index, garden, look.yardClearance) && !built.some((other) => other !== whole && boundsTouch(garden, other, 0.2))
            && !mounds.some((mound) => boundsTouch(garden, mound, 0)) && !lots.some(({ garden: taken }) => boundsTouch(garden, taken, -look.yardOverlap));
        });
        const roomy = deep !== undefined, reach = deep ?? look.shortYard, end = back + reach;
        const garden = plot.box(-step / 2, step / 2, front + depth * scale, end), verge = (value: number): number => kerbAt(index, road, plot, value, kerb);
        const u = (value: number): number => value * wing * scale, deepAt = (value: number): number => front - value * scale;
        const solids = plan.masses.map(({ part, u0, u1, back: rear, front: face, height }) => ({
          bounds: plot.box(Math.min(u(u0), u(u1)), Math.max(u(u0), u(u1)), deepAt(face), deepAt(rear)), residence: { style, part }, height,
        }));
        const fittings = plan.fittings.map(({ u0, u1, back: rear, front: face, height }) => ({ ...plot.box(Math.min(u(u0), u(u1)), Math.max(u(u0), u(u1)), deepAt(face), deepAt(rear)), height }));
        const garage = plan.masses.find(({ part }) => part === 'garage');
        const paved = garage !== undefined || style === 'apartments', bay = garage ? u((garage.u0 + garage.u1) / 2) : u(look.flatsBay);
        const face = deepAt(garage?.front ?? 0), gateway = paved ? verge(bay) : kerb, run = paved ? face - gateway : 0;
        const walk = verge(u(plan.door)), stroll = deepAt(plan.entry) - walk, wanted = random() < look.carShare, nose = random() < 0.8 ? 0 : Math.PI;
        const berth = run > look.carRoom ? { ...plot.pad(bay, face - look.carGap - look.carSize[2] / 2, look.carSize[0], look.carSize[2]), yaw: plot.yaw + Math.PI + nose } : null;
        const left = verge(-step / 2), right = verge(step / 2), corner = (value: number, depth: number): Point => { const { x, z } = plot.pad(value, depth, 0, 0); return [x, z]; };
        const edge = -wing * (step / 2 - 0.3), t = look.hedgeThickness / 2, w = look.wallThickness / 2;
        const gate = u(plan.door) - wing * 1.6;
        const origin = plot.pad(0, front, 0, 0);
        lots.push({
          style, x: origin.x, z: origin.z, yaw: plot.yaw, mirrored, scale, tone, solids, fittings,
          garden, yard: plot.box(-step / 2, step / 2, Math.min(left, right), end), lawn: [corner(-step / 2, left), corner(step / 2, right), corner(step / 2, end), corner(-step / 2, end)],
          car: wanted ? berth : null, berth,
          drive: paved ? plot.pad(bay, gateway + run / 2, look.driveWidth, run) : null,
          path: plot.pad(u(plan.door), walk + stroll / 2, look.pathWidth, stroll),
          hedges: hedged ? [
            { ...plot.box(edge - t, edge + t, Math.max(left, right) + 0.5, front + 0.5), height: hedge },
            { ...plot.box(Math.min(edge, gate), Math.max(edge, gate), Math.max(left, right) + 0.5, Math.max(left, right) + 0.5 + t * 2), height: hedge },
          ] : [],
          walls: roomy ? [
            { ...plot.box(edge - w, edge + w, front + 1, end - 0.3), height: look.wallHeight },
            { ...plot.box(-step / 2 + 0.3, step / 2 - 0.3, end - 0.3 - w * 2, end - 0.3), height: look.wallHeight },
          ] : [],
          pool: swims && roomy && style !== 'apartments' ? plot.pad(wing, back + reach * 0.5, look.poolSize[1], look.poolSize[0]) : null,
          trees: plantLot(plot, random, step / 2, wing, front, back, reach),
        });
      }
    }
  }
  const houses = lots.flatMap(({ solids }) => solids.map(({ bounds }) => bounds));
  return lots.map((lot) => ({
    ...lot,
    hedges: lot.hedges.filter((strip) => !houses.some((house) => boundsTouch(strip, house, 0.15))),
    walls: lot.walls.filter((strip) => !houses.some((house) => boundsTouch(strip, house, 0.15))),
    trees: lot.trees.flatMap((tree) => {
      const { x, z } = tree;
      if (houses.some((house) => boundsTouch({ minX: x, maxX: x, minZ: z, maxZ: z }, house, look.treeClearance)) || !clearOfRoads(index, { minX: x, maxX: x, minZ: z, maxZ: z }, look.sidewalk)) return [];
      const room = houses.reduce((least, house) => Math.min(least, M.hypot(Math.max(house.minX - x, 0, x - house.maxX), Math.max(house.minZ - z, 0, z - house.maxZ))), Infinity);
      return [{ ...tree, canopyRadius: Math.min(Math.max(room - look.treeWallGap, look.treeCanopy[0]), look.treeCanopy[1]) }];
    }),
  }));
}

const lotCells = new WeakMap<readonly HouseLot[], ReadonlyMap<string, readonly HouseLot[]>>();

function indexLots(lots: readonly HouseLot[]): ReadonlyMap<string, readonly HouseLot[]> {
  const ready = lotCells.get(lots);
  if (ready) return ready;
  const cells = new Map<string, HouseLot[]>(), size = NEIGHBORHOOD.indexCell;
  for (const lot of lots) {
    for (let i = Math.floor(lot.yard.minX / size); i <= Math.floor(lot.yard.maxX / size); i++) {
      for (let j = Math.floor(lot.yard.minZ / size); j <= Math.floor(lot.yard.maxZ / size); j++) {
        const key = `${i},${j}`, held = cells.get(key);
        if (held) held.push(lot);
        else cells.set(key, [lot]);
      }
    }
  }
  lotCells.set(lots, cells);
  return cells;
}

function lotsAt(lots: readonly HouseLot[], x: number, z: number, margin: number): HouseLot[] {
  const size = NEIGHBORHOOD.indexCell, cells = indexLots(lots), found = new Set<HouseLot>();
  for (let i = Math.floor((x - margin) / size); i <= Math.floor((x + margin) / size); i++) {
    for (let j = Math.floor((z - margin) / size); j <= Math.floor((z + margin) / size); j++) {
      for (const lot of cells.get(`${i},${j}`) ?? []) {
        const { yard } = lot;
        if (x > yard.minX - margin && x < yard.maxX + margin && z > yard.minZ - margin && z < yard.maxZ + margin) found.add(lot);
      }
    }
  }
  return [...found];
}

export function houseLotAt(lots: readonly HouseLot[], x: number, z: number, margin = 0): HouseLot | null {
  return lotsAt(lots, x, z, margin)[0] ?? null;
}

const onPad = (pad: GardenPad | null, x: number, z: number, margin: number): boolean => {
  if (!pad) return false;
  const across = Math.abs(Math.sin(pad.yaw)) > 0.5, halfX = (across ? pad.length : pad.width) / 2, halfZ = (across ? pad.width : pad.length) / 2;
  return Math.abs(x - pad.x) < halfX + margin && Math.abs(z - pad.z) < halfZ + margin;
};

export function onHousePaving(lots: readonly HouseLot[], x: number, z: number, margin = 0): boolean {
  return lotsAt(lots, x, z, margin).some((lot) => onPad(lot.drive, x, z, margin) || onPad(lot.path, x, z, margin) || onPad(lot.pool, x, z, margin));
}
