import { obbOverlap } from './vehicle-contact.ts';
import { onParkPath } from './park-paths.ts';
import { onParkGround, PARK_GROUNDS } from './park-grounds.ts';
import { inLoadingLane } from './building-facade.ts';
import { planShopStreet, shopPavingHeight } from './shopfronts.ts';
import { M } from '../dmath.ts';
import { lerp } from '../math.ts';
import { mulberry32 as seededRandom } from '../rng.ts';
import { cityLotPaved } from './city-lots.ts';
import { insideRect } from './grocery.ts';
import { garageApronDistance, garageWall, GARAGE_SITE } from './garage-site.ts';
import { hillsHeightAt } from './mound-height.ts';
import { nearestRoad, onAnyRoad, roadSample, ROADS } from './roads.ts';
import { TOWN, type Crossing } from './town.ts';
import { blocksNear, lampsNear, sandStartAt, type Block, type WorldLayout } from './world.ts';

const between = (random: () => number, low: number, high: number): number => lerp(low, high, random());

export interface TreeSpot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly size: number;
  readonly kind?: 'broadleaf' | 'broadleaf-compact';
  readonly canopyRadius?: number;
  readonly tint?: readonly [number, number, number];
}

export const PLANTING = {
  frontageReach: 58,
  sidewalkBuffer: 0.8,
  sightline: 13,
  lampClearance: 0.9,
  treeRadius: 1.9,
  treeCanopies: [3.6, 3, 2.4],
  tallestTree: 8.1,
  treeHeight: 7.4,
  treeSize: [0.64, 0.92],
  garageTreeSize: [0.70, 0.94],
  treeSpacing: 5.8,
  treeLotReturn: [-1.7, 1.25],
  treeCornerGap: [2.35, 3.2],
  treeLotShare: 0.69,
  groundSink: 0.06,
  bedShare: 0.73,
  bedShoulder: [0.19, 0.32],
  bedWidth: [2.25, 3.4],
  bedDepth: 1.42,
  bedHeight: [0.26, 0.46],
  bedFrame: 0.12,
  mulch: 0x64513f,
  concrete: [0xb4b0a1, 0x97998f, 0x837a67],
  shrubs: [0xf9ffd3, 0xcee8e2, 0xfdeca7, 0xcaf2e5, 0xf4e8cd],
  shrubScale: [0.43, 0.83],
  walkingStrip: 1.5,
  warehouseSetback: 1.78,
  commercialEntrance: 2.1,
  shrubRows: [-0.29, 0.035, 0.29],
  shrubSpread: 0.32,
  shrubWidth: 1.42,
  shrubDepth: 1.39,
  shrubMix: 0.31,
  garageTreeSetback: 5.9,
  garageBedSetback: 2.6,
  garageBedU: 8.45,
  garageBinU: 7.42,
  garageBinSetback: 0.92,
  binShare: 0.44,
  cartClearance: 0.06, cartOffsets: [[0, 0.52], [0, 1.48], [-1.6, 1.48], [1.6, 1.48], [-3.2, 0.52], [3.2, 0.52]],
  binBase: [0.72, 0.99, 0.67],
  binFoot: [0.67, 0.12, 0.59],
  binLid: [0.79, 0.105, 0.73],
  refusePad: [1.07, 0.09, 1.02],
  refresh: 10,
  minimumRange: 48,
  farExtra: 18,
  seedSalt: 69,
  vergeSpacing: [19, 32],
  vergeSetback: [1.65, 2.2],
  vergeCanopy: [2.4, 4.3],
  vergeWallGap: 0.15,
  vergeTrunkRadius: 0.48,
  vergeLotReach: 14,
  vergeSize: [0.82, 1.23],
  vergeGroupGap: 0.16,
  groveSeeds: [73856093, 19349663],
  groveCentres: 7,
  groveOffset: [29, 62],
  groveCandidates: 7,
  groveSpread: [4, 15],
  groveSize: [0.66, 1.03],
  groveCanopy: 3.9,
  groveSpacing: 7.8,
  parkHalfWidth: 75,
  rampRunout: 29,
} as const;

interface GroundPoint { readonly x: number; readonly z: number }
export interface Site extends GroundPoint { readonly yaw: number }
interface Bed extends Site { readonly width: number; readonly height: number; readonly shade: number }
interface Bin extends Site { readonly shade: number }
export interface Yard {
  readonly trees: TreeSpot[];
  readonly beds: Bed[];
  readonly bins: Bin[];
}

export function along(site: Site, u: number, v: number): Site {
  const sx = M.sin(site.yaw), cz = M.cos(site.yaw);
  return { x: site.x + cz * u + sx * v, z: site.z - sx * u + cz * v, yaw: site.yaw };
}

function frontage(world: WorldLayout, block: Block): { face: Site; span: number } | null {
  const x = (block.minX + block.maxX) / 2, z = (block.minZ + block.maxZ) / 2;
  const hit = nearestRoad(world.index, x, z, PLANTING.frontageReach);
  if (!hit || hit.road.kind !== 'street') return null;
  const sample = roadSample(hit.road, hit.index);
  const dx = sample.x - x, dz = sample.z - z;
  const side = Math.abs(dx) > Math.abs(dz);
  const storefront = world.storefronts.get(block);
  const yaw = side ? Math.sign(dx) * M.PI / 2 : dz < 0 ? M.PI : 0;
  if (storefront) {
    return { face: storefront, span: storefront.nx === 0 ? block.maxX - block.minX : block.maxZ - block.minZ };
  }
  return {
    face: { x: side ? dx > 0 ? block.maxX : block.minX : x, z: side ? z : dz > 0 ? block.maxZ : block.minZ, yaw },
    span: side ? block.maxZ - block.minZ : block.maxX - block.minX,
  };
}

function clearSite(world: WorldLayout, crossings: readonly Crossing[], spot: GroundPoint, radius: number, height: number, trunkRadius = radius): boolean {
  const { x, z } = spot;
  if (z + radius >= sandStartAt(world, x)) return false;
  if (onAnyRoad(world.index, x, z, TOWN.sidewalkWidth + PLANTING.sidewalkBuffer + trunkRadius - ROADS.kerbWidth)) return false;
  const sightline = height > 1 ? PLANTING.sightline : PLANTING.sightline / 2;
  if (crossings.some((crossing) => M.hypot(x - crossing.x, z - crossing.z) < sightline + radius)) return false;
  if (world.garages.some((garage) => garageApronDistance(garage, x, z) < radius + PLANTING.sidewalkBuffer)) return false;
  if (world.ramps.some((ramp) => M.hypot(x - ramp.x, z - ramp.z) < M.hypot(ramp.length, ramp.width) / 2 + radius)) return false;
  const lampReach = PLANTING.lampClearance + radius;
  for (const id of lampsNear(world, x, z, lampReach)) {
    const lamp = world.lampPosts[id];
    if (lamp && M.hypot(x - lamp.x, z - lamp.z) < lampReach) return false;
  }
  if (world.grocery && insideRect(world.grocery.site, x, z, radius)) return false;
  if (cityLotPaved(world.cityLots, x, z, radius)) return false;
  for (const id of blocksNear(world, x, z, radius)) {
    const block = world.blocks[id];
    if (!block) continue;
    const dx = Math.max(block.minX - x, 0, x - block.maxX), dz = Math.max(block.minZ - z, 0, z - block.maxZ);
    if (M.hypot(dx, dz) < radius) return false;
  }
  return true;
}

function bedDistance(spot: GroundPoint, bed: Bed): number {
  const dx = spot.x - bed.x, dz = spot.z - bed.z;
  const sine = M.sin(bed.yaw), cosine = M.cos(bed.yaw);
  const u = Math.abs(dx * cosine - dz * sine) - bed.width / 2;
  const v = Math.abs(dx * sine + dz * cosine) - PLANTING.bedDepth / 2;
  return M.hypot(Math.max(u, 0), Math.max(v, 0));
}

export function plantingGrade(world: WorldLayout, x: number, z: number): number {
  const height = hillsHeightAt(world.mounds, x, z);
  return height > 0 ? height : GARAGE_SITE.gradeY;
}

export function binPadGrade(world: WorldLayout, x: number, z: number): number {
  const apron = shopPavingHeight(world, x, z);
  return apron > 0 ? apron : plantingGrade(world, x, z);
}

export function inPark(world: WorldLayout, x: number, z: number, margin = 0): boolean {
  return world.map.parks.some(([cx, cz]) => Math.max(Math.abs(x - cx), Math.abs(z - cz)) <= PLANTING.parkHalfWidth - margin);
}

export function inRampApproach(world: WorldLayout, x: number, z: number): boolean {
  return world.ramps.some((ramp) => {
    const dx = x - ramp.x, dz = z - ramp.z;
    const sine = M.sin(ramp.yaw), cosine = M.cos(ramp.yaw);
    return Math.abs(dx * sine + dz * cosine) <= ramp.length / 2 + PLANTING.rampRunout
      && Math.abs(dx * cosine - dz * sine) <= ramp.width / 2 + PLANTING.groveSpacing;
  });
}

function frontageCanopy(world: WorldLayout, x: number, z: number): number {
  let wallDistance: number = PLANTING.vergeLotReach;
  let commercial = false;
  for (const id of blocksNear(world, x, z, PLANTING.vergeLotReach)) {
    const block = world.blocks[id];
    if (!block) continue;
    const dx = Math.max(block.minX - x, 0, x - block.maxX), dz = Math.max(block.minZ - z, 0, z - block.maxZ);
    const distance = M.hypot(dx, dz);
    wallDistance = Math.min(wallDistance, distance);
    if (distance <= PLANTING.vergeLotReach && (block.kind === 'office' || block.kind === 'tower' || block.kind === 'shop')) commercial = true;
  }
  return commercial ? Math.min(wallDistance - PLANTING.vergeWallGap, PLANTING.vergeCanopy[1]) : 0;
}

function plantStreetVerges(world: WorldLayout, crossings: readonly Crossing[], { trees, beds, bins }: Yard, binRadius: number): void {
  const doors = [...world.storefronts.values()];
  for (const road of world.roads) {
    if (road.kind !== 'street') continue;
    const start = roadSample(road, 0);
    for (const side of [-1, 1]) {
      const verge = seededRandom(world.map.seed ^ Math.imul(Math.round(start.x), PLANTING.groveSeeds[0])
        ^ Math.imul(Math.round(start.z), PLANTING.groveSeeds[1]) ^ side);
      for (let s = between(verge, ...PLANTING.vergeSpacing); s < road.length; s += between(verge, ...PLANTING.vergeSpacing)) {
        const sample = roadSample(road, Math.round(s / road.spacing));
        const offset = side * (road.halfWidth + TOWN.sidewalkWidth + between(verge, ...PLANTING.vergeSetback));
        const x = sample.x + sample.nx * offset, z = sample.z + sample.nz * offset;
        if (verge() < PLANTING.vergeGroupGap || inPark(world, x, z) || inRampApproach(world, x, z)) continue;
        const radius = frontageCanopy(world, x, z);
        if (radius < PLANTING.vergeCanopy[0] || !clearSite(world, crossings, { x, z }, radius, PLANTING.treeHeight, PLANTING.vergeTrunkRadius)) continue;
        if (doors.some(door => M.hypot(x - door.x, z - door.z) < door.width / 2 + radius)) continue;
        if (trees.some(other => M.hypot(x - other.x, z - other.z) < radius + (other.canopyRadius ?? PLANTING.treeRadius))) continue;
        if (beds.some(bed => bedDistance({ x, z }, bed) < radius) || bins.some(bin => M.hypot(x - bin.x, z - bin.z) < radius + binRadius)) continue;
        trees.push({ x, z, y: plantingGrade(world, x, z) - PLANTING.groundSink, size: between(verge, ...PLANTING.vergeSize),
          kind: verge() < 0.5 ? 'broadleaf' : 'broadleaf-compact', canopyRadius: radius });
      }
    }
  }
}

type CartObstacle = Site & { readonly y: number; readonly halfWidth: number; readonly halfLength: number };

export function planTownPlanting(world: WorldLayout, crossings: readonly Crossing[], trim: readonly CartObstacle[]): Yard {
  const trees: TreeSpot[] = [], beds: Bed[] = [], bins: Bin[] = [];
  const random = seededRandom(world.map.seed + PLANTING.seedSalt);
  const binRadius = M.hypot(PLANTING.refusePad[0], PLANTING.refusePad[2]) / 2;
  const tree = (spot: Site, preferred?: TreeSpot['kind']): void => {
    if (!clearSite(world, crossings, spot, PLANTING.treeRadius, PLANTING.treeHeight)) return;
    if (trees.some((at) => M.hypot(at.x - spot.x, at.z - spot.z) < PLANTING.treeSpacing)) return;
    if (beds.some((bed) => bedDistance(spot, bed) < PLANTING.treeRadius)) return;
    if (bins.some((bin) => M.hypot(bin.x - spot.x, bin.z - spot.z) < PLANTING.treeRadius + binRadius)) return;
    const [smallest, tallest] = preferred ? PLANTING.garageTreeSize : PLANTING.treeSize;
    const size = between(random, smallest, tallest);
    const cultivar = random() < 0.5 ? 'broadleaf' : 'broadleaf-compact';
    const kind = preferred ?? cultivar;
    const canopyRadius = PLANTING.treeCanopies.find((radius) => clearSite(world, crossings, spot, radius, PLANTING.tallestTree)
      && !trees.some((at) => M.hypot(at.x - spot.x, at.z - spot.z) < radius + (at.canopyRadius ?? PLANTING.treeRadius)));
    trees.push({ x: spot.x, z: spot.z, y: plantingGrade(world, spot.x, spot.z) - PLANTING.groundSink, size, kind, ...(canopyRadius ? { canopyRadius } : {}) });
  };
  const bed = (spot: Site): void => {
    const width = between(random, ...PLANTING.bedWidth), height = between(random, ...PLANTING.bedHeight);
    const reach = M.hypot(width, PLANTING.bedDepth) / 2;
    if (!clearSite(world, crossings, spot, reach, height)) return;
    if (beds.some((at) => M.hypot(at.x - spot.x, at.z - spot.z) < (at.width + width) / 2)) return;
    const bed = { ...spot, width, height, shade: random() };
    if (trees.some((tree) => bedDistance(tree, bed) < PLANTING.treeRadius)) return;
    if (bins.some((bin) => bedDistance(bin, bed) < binRadius)) return;
    beds.push(bed);
  };
  const bin = (spot: Site): void => {
    if (!clearSite(world, crossings, spot, binRadius, PLANTING.refusePad[1] + PLANTING.binFoot[1] + PLANTING.binBase[1] + PLANTING.binLid[1])) return;
    if (beds.some((bed) => bedDistance(spot, bed) < binRadius)) return;
    if (trees.some((tree) => M.hypot(tree.x - spot.x, tree.z - spot.z) < PLANTING.treeRadius + binRadius)) return;
    bins.push({ ...spot, shade: random() });
  };
  for (const garage of world.garages) {
    const face = garageWall(garage);
    for (const side of [-1, 1]) {
      bed(along(face, side * PLANTING.garageBedU, PLANTING.garageBedSetback));
      const kind = side < 0 ? 'broadleaf' : 'broadleaf-compact';
      tree(along(face, side * (face.span / 2 + PLANTING.treeRadius), PLANTING.garageTreeSetback), kind);
    }
    bin(along(face, -PLANTING.garageBinU, PLANTING.garageBinSetback));
  }
  for (const block of world.blocks) {
    if (block.kind === 'garage' || block.kind === 'house' || block.kind === 'cafe') continue;
    const front = frontage(world, block);
    if (!front) continue;
    const { face, span } = front;
    const side = random() < 0.5 ? -1 : 1;
    const position = side * span * between(random, ...PLANTING.bedShoulder);
    const setback = block.kind === 'warehouse' ? PLANTING.warehouseSetback : PLANTING.walkingStrip;
    if (random() < PLANTING.bedShare) bed(along(face, position, setback + PLANTING.bedDepth / 2));
    if (random() < PLANTING.treeLotShare) {
      const gap = between(random, ...PLANTING.treeCornerGap);
      const offset = between(random, ...PLANTING.treeLotReturn);
      tree(along(face, -side * (span / 2 + gap), offset));
    }
    if (random() < PLANTING.binShare) {
      const nearEntry = Math.max(PLANTING.walkingStrip, (world.storefronts.get(block)?.width ?? PLANTING.commercialEntrance) / 2 + PLANTING.walkingStrip);
      bin(along(face, side * nearEntry, PLANTING.garageBinSetback));
    }
  }
  for (const [px, pz] of world.map.parks) {
    const grove = seededRandom(world.map.seed ^ Math.imul(px, PLANTING.groveSeeds[0]) ^ Math.imul(pz, PLANTING.groveSeeds[1]));
    const phase = grove() * M.PI * 2;
    for (let cluster = 0; cluster < PLANTING.groveCentres; cluster++) {
      const bearing = phase + (cluster + grove() * 0.5) * M.PI * 2 / PLANTING.groveCentres;
      const offset = between(grove, ...PLANTING.groveOffset);
      const cx = px + M.sin(bearing) * offset, cz = pz + M.cos(bearing) * offset;
      for (let i = 0; i < PLANTING.groveCandidates; i++) {
        const angle = grove() * M.PI * 2, radius = between(grove, ...PLANTING.groveSpread);
        const x = cx + M.sin(angle) * radius, z = cz + M.cos(angle) * radius;
        if (!inPark(world, x, z, PLANTING.groveCanopy) || inRampApproach(world, x, z)) continue;
        if (!clearSite(world, crossings, { x, z }, PLANTING.groveCanopy, PLANTING.treeHeight)) continue;
        if (trees.some((other) => M.hypot(other.x - x, other.z - z) < PLANTING.groveSpacing)) continue;
        trees.push({
          x, y: plantingGrade(world, x, z) - PLANTING.groundSink, z, size: between(grove, ...PLANTING.groveSize),
          kind: grove() < 0.5 ? 'broadleaf' : 'broadleaf-compact', canopyRadius: PLANTING.groveCanopy,
        });
      }
    }
  }
  plantStreetVerges(world, crossings, { trees, beds, bins }, binRadius);
  const offTrail = (tree: TreeSpot) => !onParkPath(world.trails, tree.x, tree.z, PLANTING.treeRadius)
    && !onParkGround(world.parkGrounds, tree.x, tree.z, PARK_GROUNDS.treeGap);
  const shops = planShopStreet(world);
  const lanes = [...world.loadingLanes, ...shops.aisles];
  const patio = shops.patio.map(({ prop }) => prop);
  const parked: Bin[] = [];
  const cartHeight = PLANTING.refusePad[1] + PLANTING.binFoot[1] + PLANTING.binBase[1] + PLANTING.binLid[1];
  const clearLane = (b: Site) => !inLoadingLane(lanes, b, binRadius)
    && !patio.some((p) => M.hypot(b.x - p.x, b.z - p.z) < binRadius + M.hypot(p.halfWidth, p.halfLength));
  const padWidth = PLANTING.refusePad[0] / 2 + PLANTING.cartClearance;
  const padDepth = PLANTING.refusePad[2] / 2 + PLANTING.cartClearance;
  const clearance = M.hypot(padWidth, padDepth);
  const clearTrim = (b: Site) => {
    const top = binPadGrade(world, b.x, b.z) + cartHeight + PLANTING.cartClearance;
    return !trim.some(t => t.y < top && Math.abs(t.x - b.x) <= t.halfWidth + t.halfLength + clearance
      && Math.abs(t.z - b.z) <= t.halfWidth + t.halfLength + clearance
      && obbOverlap(b.x, b.z, b.yaw, padWidth, padDepth, t.x, t.z, t.yaw, t.halfWidth, t.halfLength));
  };
  for (const bin of bins) {
    if (!clearLane(bin)) continue;
    if (clearTrim(bin)) {
      parked.push(bin);
      continue;
    }
    for (const [u, v] of PLANTING.cartOffsets) {
      const spot = along(bin, u, v);
      if (!clearLane(spot) || !clearSite(world, crossings, spot, binRadius, cartHeight)) continue;
      if (beds.some(bed => bedDistance(spot, bed) < binRadius)) continue;
      if (trees.some(t => M.hypot(t.x - spot.x, t.z - spot.z) < PLANTING.treeRadius + binRadius)) continue;
      if (bins.some(b => b !== bin && M.hypot(b.x - spot.x, b.z - spot.z) < 2 * binRadius)) continue;
      if (parked.some(b => M.hypot(b.x - spot.x, b.z - spot.z) < 2 * binRadius) || !clearTrim(spot)) continue;
      parked.push({ ...spot, shade: bin.shade });
      break;
    }
  }
  return {
    trees: trees.filter((t) => offTrail(t) && !inLoadingLane(lanes, t, PLANTING.treeRadius) && !patio.some((p) => M.hypot(t.x - p.x, t.z - p.z) < PLANTING.treeRadius + M.hypot(p.halfWidth, p.halfLength))),
    beds: beds.filter((b) => !inLoadingLane(lanes, b, M.hypot(b.width, PLANTING.bedDepth) / 2) && !patio.some((p) => bedDistance(p, b) < M.hypot(p.halfWidth, p.halfLength) + PLANTING.groundSink)),
    bins: parked,
  };
}
