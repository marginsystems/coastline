import { blockSolidsFor, buildWorldStructures, pushOutOfStructures, structureSurfaceBelow, type WorldStructures } from './building-colliders.ts';
import { pushOutOfDoors } from './doors.ts';
import { pushOutOfInteriorGlass } from './interior-glass.ts';
import { planTowerGeometry } from './tower-tiers.ts';
import { attachStandDoors, buildWorldInteriors, interiorRoomFor, isDoorSkipped, type WorldInteriorData } from './world-doors.ts';
import { inResidentialZone, NEIGHBORHOOD_ROADS, planHouseLots, type Bounds, type HouseLot, type Residence } from './neighborhoods.ts';
import { parkPaths, type ParkPaths } from './park-paths.ts';
import { planShopStreet } from './shopfronts.ts';
import { inLoadingLane, loadingAccess } from './building-facade.ts';
import { planHospitals, type Hospital } from './hospital.ts';
import { DETACHED, type Breakaway } from './detached.ts';
import { BARREL_FALL, fallenBarrelBounds, type BarrelFall, type BeachBarrel } from './beach-barrels.ts';
import { SIGN_FALL, beachSignBoxes, beachSignFootprint, type BeachSign, type BeachSignBox, type BeachSignFall } from './beach-signs.ts';
import { beachRelief } from './beach-profile.ts';
import { clamp, lerp } from '../math.ts';
import { GARAGE_SITE } from './garage-site.ts';
import { groceryPaved, planGrocery, type GroceryPlan } from './grocery.ts';
import { stepLampFalls, type LampFall } from './lamp-fall.ts';
import { stepLooseContacts } from './loose-contact.ts';
import { looseShapes, LOOSE_PROPS, type Knockable, type LooseMotion, type LooseProp } from './loose-props.ts';
import { fallenHydrantBounds, HYDRANT_FALL, type HydrantFall } from './hydrant-fall.ts';
import { horizontalFootprint, type OrientedBox } from './oriented-box.ts';
import { obstacleBounds, obstacleIndexBounds, planStreetScenery, type Hydrant, type StreetObstacle, type StreetScenery } from './street-scenery.ts';
import type { Track } from '../track.ts';
import { hullReach, obbOverlap, type Footprint } from './vehicle-contact.ts';
import { passesUnder } from './roll-over.ts';
import { circleInsideBounds, circleOutOfBox, circleOutOfMound, pushFromOverlap, pushOutOfObstacle, pushOutOfOrientedBox, type Push } from './push-geometry.ts';

export { circleOutOfBox, type Push };
import { highwaySignSample, HIGHWAY_GUIDES, planTownLamps, TOWN_LAMPS, type LampRow, type TownLamp } from './town-fixtures.ts';
import { TOWN, townBridge, townCrossings } from './town.ts';
import { SIGNAL_MAST, signalBoxes, type SignalFall, type SignalMast } from './traffic-signals.ts';
import { brickEntry } from './brick-shop.ts';
import { layoutHome, type HomeLayout } from './home-layout.ts';
import type { OpeningLot } from './latigo-opening.ts';
import { planFacades, roadsidePairs, type FacadeIdentity } from './street-variety.ts';
import { planStorefronts, type BuildingSolid, type Storefront } from './storefront.ts';
import { planPavement, potholeDepth, type Pavement } from './town-pavement.ts';
import { MALIBU, MALIBU_OVERPASS, type GarageSpec, type MoundSpec, type RampSpec, type StreetBuilding, type WorldMap } from './malibu.ts';
import { buildRoad, indexRoads, nearestRoad, onAnyRoad, roadAsTrack, roadIndexAt, roadSample, type Road, type RoadHit, type RoadIndex } from './roads.ts';

export type BlockKind = 'tower' | 'office' | 'shop' | 'cafe' | 'house' | 'warehouse' | 'garage' | 'roadside';

export interface Block {
  readonly residence?: Residence;
  readonly streetBuilding?: StreetBuilding;
  readonly brickEntry?: ReturnType<typeof brickEntry>;
  readonly openingLot?: OpeningLot;
  readonly kind: BlockKind;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly height: number;
  readonly tone: number;
}

export interface Garage {
  readonly id: string;
  readonly name: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly exitX: number;
  readonly exitZ: number;
  readonly exitYaw: number;
  readonly building: Block;
}

interface OverpassSupport {
  readonly x: number; readonly z: number; readonly sine: number; readonly cosine: number;
  readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

export type Surface = 'road' | 'sand' | 'grass' | 'water';

export interface WorldLayout extends WorldInteriorData {
  readonly map: WorldMap;
  readonly roads: readonly Road[];
  readonly index: RoadIndex;
  readonly loop: Road;
  readonly loopTrack: Track;
  readonly blocks: readonly Block[];
  readonly facades: ReadonlyMap<Block, FacadeIdentity>;
  readonly hospitals: ReadonlyMap<Block, Hospital>;
  readonly homes: ReadonlyMap<Block, HomeLayout>;
  readonly storefronts: ReadonlyMap<Block, Storefront>;
  readonly garages: readonly Garage[];
  readonly ramps: readonly RampSpec[];
  readonly mounds: readonly MoundSpec[];
  readonly overpassSupports: readonly OverpassSupport[];
  readonly pavement: Pavement;
  readonly trails: ParkPaths;
  readonly loadingLanes: ReturnType<typeof loadingAccess>;
  readonly lampRows: readonly LampRow[];
  readonly lampPosts: readonly TownLamp[];
  readonly lampCells: ReadonlyMap<number, readonly number[]>;
  readonly blockCells: ReadonlyMap<number, readonly number[]>;
  readonly beachLine: readonly number[];
  readonly beachFromX: number;
  readonly grocery?: GroceryPlan;
  readonly houseLots: readonly HouseLot[];
  readonly structures: WorldStructures;
}

export type PlacementWorld = WorldLayout & { readonly scenery: Pick<StreetScenery, 'trees' | 'cafePatios' | 'beachSigns' | 'beachBarrels'> };

export interface World extends WorldLayout {
  readonly scenery: StreetScenery;
  readonly obstacleCells: Map<number, number[]>;
  readonly lampFalls: Map<TownLamp, LampFall>;
  readonly hydrantFalls: Map<Hydrant, HydrantFall>;
  readonly barrelFalls: Map<BeachBarrel, BarrelFall>;
  readonly signFalls: Map<BeachSign, BeachSignFall>;
  readonly signalFalls: Map<SignalMast, SignalFall>;
  readonly released: Map<Breakaway | StreetObstacle, LooseProp>;
  readonly looseMotions: Map<Knockable, LooseMotion>;
}

export function stepBreakableProps(world: World, dt: number): void {
  stepLampFalls(world.lampFalls.values(), dt);
  stepLampFalls(world.signalFalls.values(), dt);
  for (const fall of world.hydrantFalls.values()) fall.elapsed = Math.min(fall.elapsed + dt, HYDRANT_FALL.seconds);
  for (const fall of world.barrelFalls.values()) fall.elapsed = Math.min(fall.elapsed + dt, BARREL_FALL.seconds);
  for (const fall of world.signFalls.values()) fall.elapsed = Math.min(fall.elapsed + dt, SIGN_FALL.seconds);
  stepLooseContacts(world, dt);
}

export const WORLD = {
  streetSetback: 15,
  highwaySetback: 17,
  alley: 7,
  lotsPerSide: 2,
  lotFill: [0.62, 0.9],
  towerHeights: [55, 150],
  officeHeights: [22, 48],
  shopHeights: [7, 16],
  houseHeights: [6, 10],
  warehouseHeights: [9, 15],
  coreRadius: 330,
  beachHouseRow: [8, 26],
  beachHouseWidth: [16, 26],
  beachHouseGap: [8, 18],
  warehouseSize: [40, 80],
  warehouseGap: 22,
  roadClearance: 3,
  garageSize: [16, 8, 18],
  get garageBack() { return GARAGE_SITE.back; },
  get garagePadRadius() { return GARAGE_SITE.padRadius; },
  exitLane: 0.45,
  garageClearance: 30,
  parkClearance: 95,
  cellMetres: 40,
  beachStepMetres: 4,
  sandBeyondRoad: 1.5,
  waterDepth: 0.55,
} as const;

const SAND_SURFACE = {
  reachFromVerge: 4,
  reachFromShore: 12,
  wetMetres: 6,
  dryDrop: [0.015, 0.025],
  seaLevel: -0.32,
} as const;

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = (random: () => number, range: readonly [number, number]): number => range[0] + (range[1] - range[0]) * random();

export function shoreAt(map: WorldMap, x: number): number {
  let z = map.shoreZ + map.shoreWave[0] * Math.sin(x / map.shoreWave[1]);
  for (const [centre, reach, recession] of map.shoreBays ?? []) {
    const distance = Math.abs(x - centre) / reach;
    if (distance < 1) z -= recession * (0.5 + 0.5 * Math.cos(distance * Math.PI));
  }
  return z;
}

function roadById(roads: readonly Road[], id: string): Road {
  const road = roads.find((candidate) => candidate.id === id);
  if (!road) throw new Error(`no road ${id}`);
  return road;
}

const overlaps = (a: Block, b: { minX: number; maxX: number; minZ: number; maxZ: number }, margin: number): boolean =>
  a.minX - margin < b.maxX && a.maxX + margin > b.minX && a.minZ - margin < b.maxZ && a.maxZ + margin > b.minZ;

const moundBounds = (mound: MoundSpec): Bounds => ({ minX: mound.x - mound.rx, maxX: mound.x + mound.rx, minZ: mound.z - mound.rz, maxZ: mound.z + mound.rz });

function touchesRoad(index: RoadIndex, block: Block): boolean {
  const step = 4;
  for (let x = block.minX; x <= block.maxX + step - 0.01; x += step) {
    for (let z = block.minZ; z <= block.maxZ + step - 0.01; z += step) {
      const px = Math.min(x, block.maxX), pz = Math.min(z, block.maxZ);
      const hit = nearestRoad(index, px, pz, 16);
      if (hit && hit.distance < hit.road.halfWidth + WORLD.roadClearance) return true;
    }
  }
  return false;
}

function placeGarage(roads: readonly Road[], spec: GarageSpec): Garage {
  const road = roadById(roads, spec.road);
  const sample = roadSample(road, roadIndexAt(road, spec.at));
  const out = road.halfWidth + WORLD.garagePadRadius;
  const x = sample.x + sample.nx * spec.side * out, z = sample.z + sample.nz * spec.side * out;
  const [width, height, depth] = WORLD.garageSize;
  const bx = x + sample.nx * spec.side * (WORLD.garageBack + depth / 2), bz = z + sample.nz * spec.side * (WORLD.garageBack + depth / 2);
  const alongX = Math.abs(sample.nx) > Math.abs(sample.nz);
  const halfX = alongX ? depth / 2 : width / 2, halfZ = alongX ? width / 2 : depth / 2;
  return {
    id: spec.id,
    name: spec.name,
    x,
    z,
    yaw: Math.atan2(-sample.nx * spec.side, -sample.nz * spec.side),
    exitX: sample.x + sample.nx * spec.side * road.halfWidth * WORLD.exitLane,
    exitZ: sample.z + sample.nz * spec.side * road.halfWidth * WORLD.exitLane,
    exitYaw: Math.atan2(-sample.tx * spec.side, -sample.tz * spec.side),
    building: { kind: 'garage', minX: bx - halfX, maxX: bx + halfX, minZ: bz - halfZ, maxZ: bz + halfZ, height, tone: 0.5 },
  };
}

function downtownBlocks(map: WorldMap, random: () => number): Block[] {
  const blocks: Block[] = [];
  const xs = [...map.avenues].sort((a, b) => a - b);
  const zEdges = [-640, ...[...map.streets].sort((a, b) => a - b), 520];
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < zEdges.length - 1; j++) {
      const x0 = xs[i], x1 = xs[i + 1], z0 = zEdges[j], z1 = zEdges[j + 1];
      if (x0 === undefined || x1 === undefined || z0 === undefined || z1 === undefined) continue;
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      if (map.parks.some(([px, pz]) => Math.abs(px - cx) < 1 && Math.abs(pz - cz) < 1)) continue;
      const minX = x0 + WORLD.streetSetback, maxX = x1 - WORLD.streetSetback;
      const minZ = z0 + (j === 0 ? WORLD.highwaySetback : WORLD.streetSetback), maxZ = z1 - (j === zEdges.length - 2 ? WORLD.highwaySetback : WORLD.streetSetback);
      const lotW = (maxX - minX - WORLD.alley) / WORLD.lotsPerSide, lotD = (maxZ - minZ - WORLD.alley) / WORLD.lotsPerSide;
      const fromCore = Math.hypot(cx, cz + 80);
      const nearBeach = z1 >= 520;
      for (let a = 0; a < WORLD.lotsPerSide; a++) {
        for (let b = 0; b < WORLD.lotsPerSide; b++) {
          const lx = minX + a * (lotW + WORLD.alley), lz = minZ + b * (lotD + WORLD.alley);
          const w = lotW * between(random, WORLD.lotFill), d = lotD * between(random, WORLD.lotFill);
          const ox = a === 0 ? 0 : lotW - w, oz = b === 0 ? 0 : lotD - d;
          const core = fromCore < WORLD.coreRadius;
          const kind: BlockKind = nearBeach ? 'shop' : core ? (random() < 0.65 ? 'tower' : 'office') : random() < 0.5 ? 'office' : 'shop';
          const heights = kind === 'tower' ? WORLD.towerHeights : kind === 'office' ? WORLD.officeHeights : WORLD.shopHeights;
          const height = between(random, heights) * (core ? 1 : 0.8);
          blocks.push({ kind, minX: lx + ox, maxX: lx + ox + w, minZ: lz + oz, maxZ: lz + oz + d, height, tone: random() });
        }
      }
    }
  }
  return blocks;
}

function beachHouses(map: WorldMap, loop: Road, pchSamples: readonly Road['samples'][number][], random: () => number, fromX: number, toX: number): Block[] {
  const blocks: Block[] = [];
  let x = fromX;
  while (x < toX) {
    const width = between(random, WORLD.beachHouseWidth);
    const centre = x + width / 2;
    const roadZ = pchZ(pchSamples, centre);
    const minZ = roadZ + loop.halfWidth + WORLD.beachHouseRow[0], maxZ = roadZ + loop.halfWidth + WORLD.beachHouseRow[1] + random() * 6;
    if (maxZ < shoreAt(map, centre) - 30) blocks.push({ kind: 'house', minX: x, maxX: x + width, minZ, maxZ, height: between(random, WORLD.houseHeights), tone: random() });
    x += width + between(random, WORLD.beachHouseGap);
  }
  return blocks;
}

function harborBlocks(district: { minX: number; maxX: number; minZ: number; maxZ: number }, random: () => number): Block[] {
  const blocks: Block[] = [];
  for (let x = district.minX; x < district.maxX; ) {
    const width = between(random, WORLD.warehouseSize);
    for (let z = district.minZ; z < district.maxZ; ) {
      const depth = between(random, WORLD.warehouseSize);
      const tall = random() < 0.15;
      blocks.push({ kind: tall ? 'office' : 'warehouse', minX: x, maxX: Math.min(x + width, district.maxX), minZ: z, maxZ: Math.min(z + depth, district.maxZ), height: between(random, tall ? WORLD.officeHeights : WORLD.warehouseHeights), tone: random() });
      z += depth + WORLD.warehouseGap;
    }
    x += width + WORLD.warehouseGap;
  }
  return blocks;
}

function pchZ(samples: readonly Road['samples'][number][], x: number): number {
  let best = Number.POSITIVE_INFINITY, z = 0;
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i];
    if (!sample) continue;
    const d = Math.abs(sample.x - x);
    if (d < best) { best = d; z = sample.z; }
  }
  return z;
}

const blockCellKey = (cx: number, cz: number): number => (cx + 2048) * 4096 + (cz + 2048);

const movedCells = new WeakMap<World, Map<Knockable, { i: number; x: number; z: number }>>();

export function indexLoose(world: World, prop: Knockable, motion: LooseMotion) {
  if (prop.kind === 'loose' && prop.release) return;
  let moved = movedCells.get(world);
  const prior = moved?.get(prop);
  const from = prior ?? prop;
  if (Math.abs(motion.x - from.x) < LOOSE_PROPS.indexPadding && Math.abs(motion.z - from.z) < LOOSE_PROPS.indexPadding) return;
  const i = prior?.i ?? world.scenery.obstacles.indexOf(prop);
  if (i < 0) return;
  if (!moved) {
    moved = new Map();
    movedCells.set(world, moved);
  }
  const keysAt = ({ x, z }: { x: number; z: number }) => {
    const b = obstacleIndexBounds({ ...prop, x, z });
    return indexBlocks([b]);
  };
  const oldKeys = keysAt(from), newKeys = keysAt(motion);
  const cells = world.obstacleCells;
  for (const key of oldKeys.keys()) {
    if (newKeys.has(key)) continue;
    const list = cells.get(key);
    const at = list?.indexOf(i) ?? -1;
    if (list && at >= 0) list.splice(at, 1);
    if (!list?.length) cells.delete(key);
  }
  for (const key of newKeys.keys()) {
    if (oldKeys.has(key)) continue;
    const list = cells.get(key);
    if (!list) cells.set(key, [i]);
    else list.push(i);
  }
  moved.set(prop, { i, x: motion.x, z: motion.z });
}

function indexBlocks(blocks: readonly Pick<Block, 'minX' | 'maxX' | 'minZ' | 'maxZ'>[]): Map<number, number[]> {
  const cells = new Map<number, number[]>();
  blocks.forEach((block, i) => {
    for (let cx = Math.floor(block.minX / WORLD.cellMetres); cx <= Math.floor(block.maxX / WORLD.cellMetres); cx++) {
      for (let cz = Math.floor(block.minZ / WORLD.cellMetres); cz <= Math.floor(block.maxZ / WORLD.cellMetres); cz++) {
        const key = blockCellKey(cx, cz);
        const list = cells.get(key) ?? [];
        list.push(i);
        cells.set(key, list);
      }
    }
  });
  return cells;
}

export function buildWorld(map: WorldMap): World {
  const roads = map.roads.map(buildRoad);
  const index = indexRoads(roads);
  const loop = roadById(roads, map.loop);
  const pchSamples = loop.samples.filter((sample) => sample.z >= 300);
  const random = seeded(map.seed);
  const garages = map.garages.map((spec) => placeGarage(roads, spec));
  const clearings = [
    ...garages.map((garage) => ({ minX: garage.x - WORLD.garageClearance, maxX: garage.x + WORLD.garageClearance, minZ: garage.z - WORLD.garageClearance, maxZ: garage.z + WORLD.garageClearance })),
    ...map.ramps.map((ramp) => ({ minX: ramp.x - ramp.length, maxX: ramp.x + ramp.length, minZ: ramp.z - ramp.length, maxZ: ramp.z + ramp.length })),
  ];
  const settled = map.roads.some((road) => road.id === NEIGHBORHOOD_ROADS[0]?.id);
  const candidates: Block[] = [];
  for (const district of map.districts) {
    if (district.kind === 'downtown') candidates.push(...downtownBlocks(map, random));
    else if (district.kind === 'harbor') candidates.push(...harborBlocks(district, random).filter((block) => !settled || !inResidentialZone(index, block)));
    else candidates.push(...beachHouses(map, loop, pchSamples, random, district.minX, district.maxX));
  }
  for (const { x, z, width, depth, height, tone } of map.shoreCafes ?? []) {
    candidates.push({ kind: 'cafe', minX: x - width / 2, maxX: x + width / 2, minZ: z - depth / 2, maxZ: z + depth / 2, height, tone });
  }
  for (const building of map.streetBuildings ?? []) {
    const { x, z, width, depth, height, model } = building;
    candidates.push({ kind: model === 'brick-shop' ? 'shop' : 'warehouse', streetBuilding: building, brickEntry: brickEntry(building),
      minX: x - width / 2, maxX: x + width / 2, minZ: z - depth / 2, maxZ: z + depth / 2, height, tone: 0.5 });
  }
  for (const lot of map.openingLots ?? []) {
    const { x, z, depth, width, wallHeight, roofRise } = lot;
    candidates.push({ kind: 'roadside', openingLot: lot,
      minX: x - depth / 2, maxX: x + depth / 2, minZ: z - width / 2, maxZ: z + width / 2, height: wallHeight + roofRise, tone: 0.5 });
  }
  const blocks: Block[] = garages.map((garage) => garage.building);
  for (const block of candidates) {
    if (clearings.some((area) => overlaps(block, area, 0))) continue;
    if (map.mounds.some((mound) => overlaps(block, moundBounds(mound), 4))) continue;
    if (touchesRoad(index, block)) continue;
    if ((block.streetBuilding || block.openingLot) && blocks.some((existing) => overlaps(block, existing, WORLD.roadClearance))) continue;
    blocks.push(block);
  }
  const lots = settled ? planHouseLots(index, seeded, [...blocks, ...clearings], map.mounds.map(moundBounds)) : [];
  for (const { solids, tone } of lots) for (const { bounds, height, residence } of solids) blocks.push({ kind: 'house', ...bounds, height, tone, residence });
  const overpass = map.id === MALIBU.id ? roads.find((road) => road.id === MALIBU_OVERPASS.road) : undefined;
  const overpassSupports: OverpassSupport[] = [];
  if (overpass) {
    const frame = roadSample(overpass, roadIndexAt(overpass, MALIBU_OVERPASS.at));
    for (const [offset, width, depth] of MALIBU_OVERPASS.supports) {
      for (const side of [-1, 1]) {
        const lateral = (overpass.halfWidth + offset) * side;
        overpassSupports.push({
          x: frame.x + frame.nx * lateral, z: frame.z + frame.nz * lateral, sine: frame.tx, cosine: frame.tz,
          bounds: { minX: -width / 2, maxX: width / 2, minZ: -depth / 2, maxZ: depth / 2 },
        });
      }
    }
  }
  const beachFromX = map.bounds.minX;
  const beachLine: number[] = [];
  for (let x = beachFromX; x <= map.bounds.maxX; x += WORLD.beachStepMetres) beachLine.push(pchZ(pchSamples, x) + loop.halfWidth + WORLD.sandBeyondRoad);
  const bridge = townBridge({ roads });
  const crossings = townCrossings({ roads });
  const rows = map.id === MALIBU.id ? planTownLamps(roads, [
    ...crossings, ...(bridge ? [bridge] : []),
    ...HIGHWAY_GUIDES.positions.map(([at, direction]) => ({ road: loop, s: highwaySignSample(loop, at, direction).s })),
  ], TOWN.sidewalkWidth, index) : [];
  const styled = blocks.filter((block) => !block.residence);
  const facades = planFacades(styled, roadsidePairs(styled, index));
  const homes = new Map<Block, HomeLayout>();
  for (const block of styled) if (block.kind === 'house') homes.set(block, layoutHome(block, index, facades.get(block)?.form ?? 0));
  const sites = map.id === MALIBU.id ? blocks : [];
  const frontage = { index, blocks, facades, homes, hospitals: planHospitals(sites), storefronts: planStorefronts(sites) };
  const loadingLanes = loadingAccess(frontage);
  const paths = [...loadingLanes, ...planShopStreet(frontage).aisles];
  const lampRows = rows.map(({ road, lamps }) => ({ road, lamps: lamps.filter(lamp => !inLoadingLane(paths, lamp, TOWN_LAMPS.baseWidth / 2)) }));
  const lampPosts = lampRows.flatMap((row) => row.lamps);
  const baseLayout = {
    houseLots: lots, map, roads, loop, loopTrack: roadAsTrack(loop), ...frontage, loadingLanes, trails: parkPaths(map),
    garages, ramps: map.ramps, mounds: map.mounds, overpassSupports, pavement: planPavement(roads, map.id === MALIBU.id), lampRows, lampPosts,
    lampCells: indexBlocks(lampPosts), blockCells: indexBlocks(blocks), beachLine, beachFromX,
    ...(map.id === MALIBU.id ? { grocery: planGrocery(index) } : {}),
  };
  const towers = planTowerGeometry(baseLayout);
  const interiors = buildWorldInteriors(baseLayout, towers);
  const layout: WorldLayout = { ...baseLayout, ...interiors, structures: buildWorldStructures(baseLayout, interiors.interiorRamps, interiors.interiorSolids, towers) };
  const scenery = planStreetScenery(layout, crossings);
  return {
    ...layout, doors: attachStandDoors(layout.doors, scenery.stands), scenery, obstacleCells: indexBlocks(scenery.obstacles.map(obstacleIndexBounds)),
    released: new Map(), lampFalls: new Map(), hydrantFalls: new Map(), barrelFalls: new Map(), signFalls: new Map(), signalFalls: new Map(), looseMotions: new Map(),
  };
}

export function sandStartAt(world: WorldLayout, x: number): number {
  const at = clamp(Math.round((x - world.beachFromX) / WORLD.beachStepMetres), 0, world.beachLine.length - 1);
  return world.beachLine[at] ?? world.map.shoreZ;
}

export function surfaceAt(world: World, x: number, z: number): Surface {
  if (onAnyRoad(world.index, x, z) || (world.grocery && groceryPaved(world.grocery, x, z))) return 'road';
  if (z > shoreAt(world.map, x)) return 'water';
  if (z > sandStartAt(world, x)) return 'sand';
  return 'grass';
}

export function rampHeight(ramp: RampSpec, x: number, z: number): number {
  const dx = x - ramp.x, dz = z - ramp.z;
  const reach = (ramp.width + ramp.length) * 0.5;
  if (Math.abs(dx) > reach || Math.abs(dz) > reach) return 0;
  const fx = Math.sin(ramp.yaw), fz = Math.cos(ramp.yaw);
  const along = dx * fx + dz * fz, across = dx * fz - dz * fx;
  if (Math.abs(across) > ramp.width / 2 || along < -ramp.length / 2 || along > ramp.length / 2) return 0;
  return ramp.height * (along / ramp.length + 0.5);
}

export function beachHeightAt(world: WorldLayout, x: number, z: number, verge = sandStartAt(world, x), shore = shoreAt(world.map, x)): number {
  if (z <= verge || z >= shore) return 0;
  let strength = 0;
  for (const [centre, reach] of world.map.shoreBays ?? []) {
    const distance = Math.abs(x - centre) / reach;
    if (distance < 1) strength = Math.max(strength, (0.5 + 0.5 * Math.cos(distance * Math.PI)));
  }
  return strength > 0 ? strength * beachRelief(x, z, verge, shore) : 0;
}

export function sandSurfaceHeight(world: WorldLayout, x: number, z: number): number {
  const verge = sandStartAt(world, x);
  const shore = shoreAt(world.map, x);
  const from = Math.min(verge - SAND_SURFACE.reachFromVerge, shore - SAND_SURFACE.reachFromShore);
  const dryEnd = shore - SAND_SURFACE.wetMetres;
  const dry = (at: number): number => {
    const t = (at - from) / (dryEnd - from);
    return -SAND_SURFACE.dryDrop[0] - t * SAND_SURFACE.dryDrop[1] + beachHeightAt(world, x, at, verge, shore);
  };
  if (z <= dryEnd) return dry(z);
  return lerp(dry(dryEnd), SAND_SURFACE.seaLevel, Math.min((z - dryEnd) / SAND_SURFACE.wetMetres, 1));
}

export function groundHeight(world: PlacementWorld, x: number, z: number): number {
  let height = 0;
  for (const ramp of world.ramps) height = Math.max(height, rampHeight(ramp, x, z));
  const deck = cafeDeckAt(world, x, z);
  if (deck) return Math.max(height, deck.maxY, beachHeightAt(world, x, z));
  if (height > 0) return height;
  if (z > shoreAt(world.map, x) && !onAnyRoad(world.index, x, z)) return -WORLD.waterDepth;
  const pothole = potholeDepth(world.pavement, x, z);
  if (pothole > 0) return -pothole;
  const sandHeight = beachHeightAt(world, x, z);
  return sandHeight > 0 && !onAnyRoad(world.index, x, z) ? sandHeight : 0;
}

export function surfaceBelow(world: World, x: number, y: number, z: number, maxDepth = 300): number | null {
  const g = groundHeight(world, x, z);
  const surf = structureSurfaceBelow(world, cellsNear(world.blockCells, x, z, 1), x, y, z, maxDepth);
  const gValid = g <= y + 0.14 && g >= y - maxDepth ? g : null;
  if (surf !== null && (gValid === null || surf > gValid)) return surf;
  return gValid;
}

export function cafeDeckAt(world: PlacementWorld, x: number, z: number): BuildingSolid | undefined {
  for (const { deck } of world.scenery.cafePatios) {
    if (x >= deck.minX && x <= deck.maxX && z >= deck.minZ && z <= deck.maxZ) return deck;
  }
  return undefined;
}

export function obstaclesNear(world: World, x: number, z: number, radius: number): readonly number[] {
  return cellsNear(world.obstacleCells, x, z, radius);
}

export function blocksNear(world: WorldLayout, x: number, z: number, radius = 0): readonly number[] {
  return cellsNear(world.blockCells, x, z, radius);
}

export function lampsNear(world: WorldLayout, x: number, z: number, radius = 0): readonly number[] {
  return cellsNear(world.lampCells, x, z, radius);
}


function* releasedNear(world: World, x: number, z: number, radius: number) {
  const reach = radius + DETACHED.reach;
  for (const prop of world.released.values()) {
    const m = world.looseMotions.get(prop);
    if (m && Math.abs(x - m.x) <= reach && Math.abs(z - m.z) <= reach) yield prop;
  }
}

export function* exteriorSolidsNear(world: World, x: number, z: number, radius: number): Iterable<BuildingSolid & { readonly oriented?: OrientedBox }> {
  for (const { deck } of world.scenery.cafePatios) {
    if (x + radius >= deck.minX && x - radius <= deck.maxX && z + radius >= deck.minZ && z - radius <= deck.maxZ) yield deck;
  }
  for (const prop of releasedNear(world, x, z, radius)) {
    for (const oriented of looseShapes(prop)) yield { ...oriented.bounds, oriented };
  }
  for (const index of cellsNear(world.obstacleCells, x, z, radius)) {
    const obstacle = world.scenery.obstacles[index];
    if (obstacle && world.released.has(obstacle)) {
      if (obstacle.kind === 'signal-mast') {
        const base = signalBoxes(obstacle)[0];
        if (base) yield { ...base.bounds, oriented: base };
      }
      continue;
    }
    if (obstacle?.kind === 'beach-sign') {
      for (const oriented of beachSignBoxes(obstacle, world.signFalls.get(obstacle))) yield { ...oriented.bounds, oriented };
      continue;
    }
    if (obstacle?.kind === 'signal-mast') {
      for (const oriented of signalBoxes(obstacle, world.signalFalls.get(obstacle))) yield { ...oriented.bounds, oriented };
      continue;
    }
    if (obstacle?.kind === 'beach-barrel') {
      const barrelFall = world.barrelFalls.get(obstacle);
      yield barrelFall ? fallenBarrelBounds(obstacle, barrelFall)
        : { ...obstacleBounds(obstacle), minY: obstacle.y, maxY: obstacle.y + obstacle.height };
      continue;
    }
    if (obstacle?.kind === 'loose' && obstacle.parts) {
      for (const oriented of looseShapes(obstacle, world.looseMotions.get(obstacle))) yield { ...oriented.bounds, oriented };
      continue;
    }
    if (obstacle?.kind !== 'building-trim' && obstacle?.kind !== 'fixture' && obstacle?.kind !== 'hydrant') continue;
    const hydrantFall = obstacle.kind === 'hydrant' && world.hydrantFalls.get(obstacle);
    if (obstacle.kind === 'hydrant' && hydrantFall) {
      yield fallenHydrantBounds(obstacle, hydrantFall);
      continue;
    }
    yield { ...obstacleBounds(obstacle), minY: obstacle.y, maxY: obstacle.y + obstacle.height };
  }
}

function cellsNear(cells: ReadonlyMap<number, readonly number[]>, x: number, z: number, radius: number): readonly number[] {
  const minCx = Math.floor((x - radius) / WORLD.cellMetres), maxCx = Math.floor((x + radius) / WORLD.cellMetres);
  const minCz = Math.floor((z - radius) / WORLD.cellMetres), maxCz = Math.floor((z + radius) / WORLD.cellMetres);
  if (minCx === maxCx && minCz === maxCz) return cells.get(blockCellKey(minCx, minCz)) ?? [];
  const found = new Set<number>();
  for (let cx = minCx; cx <= maxCx; cx++) {
    for (let cz = minCz; cz <= maxCz; cz++) {
      for (const i of cells.get(blockCellKey(cx, cz)) ?? []) found.add(i);
    }
  }
  return [...found];
}

const ROAD_SEARCH_REACHES: readonly number[] = [40, 160, 600, 3000];
const seenBlocks = new Set<number>();

export function pushOutOfBlocks(world: World, x: number, z: number, radius: number, bottom = 0, height = 0, body?: Footprint, ignore?: StreetObstacle, skipStaticSolids = false): Push | null {
  let best: Push | null = null;
  const consider = (push: Push | null): void => {
    if (push && (!best || push.depth > best.depth)) best = push;
  };
  const box = (bounds: Pick<Block, 'minX' | 'maxX' | 'minZ' | 'maxZ'>): Push | null => {
    if (!body) return circleOutOfBox(bounds, x, z, radius);
    return pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength,
      (bounds.minX + bounds.maxX) / 2, (bounds.minZ + bounds.maxZ) / 2, 0, (bounds.maxX - bounds.minX) / 2, (bounds.maxZ - bounds.minZ) / 2));
  };
  const considerBlock = (i: number): void => {
    const block = world.blocks[i];
    if (!block || block.height <= bottom) return;
    const storefront = world.storefronts.get(block);
    const interior = interiorRoomFor(world, block);
    const upper = world.structures.towers.upperSolids.get(block);
    if (!interior && !upper) {
      consider(box(block));
      return;
    }
    const solids = blockSolidsFor(block, interior, world.structures);
    const top = bottom + height;
    for (const solid of solids) {
      if (bottom < solid.maxY && top > solid.minY) consider(box(solid));
    }
    if (storefront && !storefront.impact) {
      for (const pane of storefront.panes) {
        if (bottom < pane.maxY && top > pane.minY) consider(box(pane));
      }
    }
  };
  const minCx = Math.floor((x - radius) / WORLD.cellMetres), maxCx = Math.floor((x + radius) / WORLD.cellMetres);
  const minCz = Math.floor((z - radius) / WORLD.cellMetres), maxCz = Math.floor((z + radius) / WORLD.cellMetres);
  const visit = (cells: ReadonlyMap<number, readonly number[]>, use: (i: number) => void): void => {
    const singleCell = minCx === maxCx && minCz === maxCz;
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const list = cells.get(blockCellKey(cx, cz));
        if (!list) continue;
        for (const i of list) {
          if (!singleCell) {
            if (seenBlocks.has(i)) continue;
            seenBlocks.add(i);
          }
          use(i);
        }
      }
    }
    if (!singleCell) seenBlocks.clear();
  };
  const movingContact = (prop: Knockable, solid: OrientedBox) => {
    if (bottom >= solid.bounds.maxY || bottom + height < solid.bounds.minY) return;
    if (body?.clearance && passesUnder(prop, world.looseMotions.get(prop), solid, bottom, body.clearance)) return;
    const footprint = horizontalFootprint(solid);
    const push = body
      ? pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength,
        footprint.x, footprint.z, footprint.yaw, footprint.halfWidth, footprint.halfLength))
      : pushOutOfOrientedBox(x, z, radius, footprint);
    if (push) consider(body ? { ...push, loose: prop } : push);
  };
  if (world.released.size > 0) for (const prop of releasedNear(world, x, z, radius)) {
    if (prop !== ignore) for (const solid of looseShapes(prop)) movingContact(prop, solid);
  }
  if (!skipStaticSolids) {
    visit(world.blockCells, considerBlock);
    consider(pushOutOfStructures(world.structures, x, z, radius, bottom, height, body));
    consider(pushOutOfDoors(world.doors, x, z, radius, bottom, height, body, (door) => isDoorSkipped(world.storefronts, world.looseMotions, door, ignore, world.doors)));
    consider(pushOutOfInteriorGlass(world.interiorGlass, x, z, radius, bottom, height));
  }
  visit(world.obstacleCells, (i) => {
    const obstacle = world.scenery.obstacles[i];
    if (!obstacle || obstacle === ignore) return;
    const released = world.released.get(obstacle);
    if (released && (obstacle.kind !== 'signal-mast' || released === ignore || body?.clearance)) return;
    if (obstacle.kind === 'beach-sign') {
      if (Math.abs(obstacle.x - x) > radius + SIGN_FALL.reach || Math.abs(obstacle.z - z) > radius + SIGN_FALL.reach) return;
      const fall = world.signFalls.get(obstacle);
      if (body && fall) return;
      for (const signBox of beachSignBoxes(obstacle, fall)) {
        const { bounds, right, up } = signBox;
        if (bottom >= bounds.maxY || bottom + height < bounds.minY) continue;
        const ground = Math.hypot(up.x, up.z) > Math.hypot(right.x, right.z) ? up : right;
        const footprint = beachSignFootprint(signBox, Math.atan2(-ground.z, ground.x));
        const push = body
          ? pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength,
            footprint.x, footprint.z, footprint.yaw, footprint.halfWidth, footprint.halfLength))
          : pushOutOfOrientedBox(x, z, radius, footprint);
        if (push) consider(body ? { ...push, sign: obstacle } : push);
      }
      return;
    }
    if (obstacle.kind === 'signal-mast') {
      if (Math.abs(obstacle.x - x) > radius + SIGNAL_MAST.fallReach || Math.abs(obstacle.z - z) > radius + SIGNAL_MAST.fallReach) return;
      const fall = world.signalFalls.get(obstacle);
      for (const solid of released ? signalBoxes(obstacle).slice(0, 1) : signalBoxes(obstacle, fall)) {
        if (bottom >= solid.bounds.maxY || bottom + height < solid.bounds.minY) continue;
        const footprint = horizontalFootprint(solid);
        const push = body
          ? pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength,
            footprint.x, footprint.z, footprint.yaw, footprint.halfWidth, footprint.halfLength))
          : pushOutOfOrientedBox(x, z, radius, footprint);
        if (push) consider(body && !released && !fall ? { ...push, mast: obstacle } : push);
      }
      return;
    }
    if (obstacle.kind === 'beach-barrel') {
      const barrelFall = world.barrelFalls.get(obstacle);
      if (barrelFall) {
        if (!body) {
          const bounds = fallenBarrelBounds(obstacle, barrelFall);
          if (bottom < bounds.maxY && bottom + height >= bounds.minY) consider(box(bounds));
        }
        return;
      }
    }
    const loose = (obstacle.kind === 'loose' || obstacle.kind === 'bin') && world.looseMotions.get(obstacle);
    if (obstacle.kind === 'loose' || obstacle.kind === 'bin') {
      const span = obstacle.halfWidth + obstacle.halfLength;
      const reach = radius + (obstacle.kind === 'loose' && obstacle.sweepRadius || span + (loose ? obstacle.height + span : 0));
      if (Math.abs((loose ? loose.x : obstacle.x) - x) > reach || Math.abs((loose ? loose.z : obstacle.z) - z) > reach) return;
    }
    if (loose || (obstacle.kind === 'loose' && obstacle.parts)) {
      for (const solid of looseShapes(obstacle, loose || undefined)) movingContact(obstacle, solid);
      return;
    }
    const hydrantFall = obstacle.kind === 'hydrant' && world.hydrantFalls.get(obstacle);
    if (obstacle.kind === 'hydrant' && hydrantFall) {
      if (body) return;
      const bounds = fallenHydrantBounds(obstacle, hydrantFall);
      if (bottom < bounds.maxY && bottom + height >= bounds.minY) consider(box(bounds));
      return;
    }
    if (bottom >= obstacle.y + obstacle.height || bottom + height < obstacle.y) return;
    if (body && obstacle.kind === 'fixture' && 'mountable' in obstacle && obstacle.mountable) return;
    const push = pushOutOfObstacle(obstacle, x, z, radius, body);
    if (!push || !body) consider(push);
    else if (obstacle.kind === 'hydrant') consider({ ...push, hydrant: obstacle });
    else if (obstacle.kind === 'beach-barrel') consider({ ...push, barrel: obstacle });
    else if (obstacle.kind === 'loose' || obstacle.kind === 'bin') consider({ ...push, loose: obstacle });
    else consider(push);
  });
  if (bottom < TOWN_LAMPS.height) visit(world.lampCells, (i) => {
    const post = world.lampPosts[i];
    if (!post) return;
    if (world.lampFalls.has(post)) {
      if (!body && bottom < post.base + TOWN_LAMPS.baseHeight) consider(box(post));
      return;
    }
    const half = (bottom < post.base + TOWN_LAMPS.baseHeight ? TOWN_LAMPS.baseWidth : TOWN_LAMPS.postWidth) / 2;
    if (body) {
      const push = pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength, post.x, post.z, post.yaw, half, half));
      if (push) consider({ ...push, lamp: post });
    } else consider(box(post));
  });
  const moundPad = body ? Math.max(radius, body.halfWidth + body.halfLength) : radius;
  for (const mound of world.mounds) {
    const mdx = x - mound.x, mdz = z - mound.z;
    if (Math.abs(mdx) >= mound.rx + moundPad || Math.abs(mdz) >= mound.rz + moundPad) continue;
    const u = mdx / mound.rx, v = mdz / mound.rz;
    if (mound.height * Math.sqrt(Math.max(0, 1 - u * u - v * v)) >= bottom) {
      const distance = Math.hypot(mdx, mdz);
      const reach = body && distance > 0 ? hullReach(body, mdx / distance, mdz / distance) : radius;
      consider(circleOutOfMound(mound, x, z, reach));
    }
  }
  if (bottom < MALIBU_OVERPASS.clearance) for (const support of world.overpassSupports) {
    const dx = x - support.x, dz = z - support.z, { sine, cosine } = support;
    if (body) {
      consider(pushFromOverlap(obbOverlap(x, z, body.yaw, body.halfWidth, body.halfLength, support.x, support.z, Math.atan2(sine, cosine), support.bounds.maxX, support.bounds.maxZ)));
      continue;
    }
    const hit = circleOutOfBox(support.bounds, dx * cosine - dz * sine, dx * sine + dz * cosine, radius);
    if (hit) consider({ x: hit.x * cosine + hit.z * sine, z: -hit.x * sine + hit.z * cosine, nx: hit.nx * cosine + hit.nz * sine, nz: -hit.nx * sine + hit.nz * cosine, depth: hit.depth });
  }
  consider(circleInsideBounds(world.map.bounds, x, z, body ? hullReach(body, 1, 0) : radius, body ? hullReach(body, 0, 1) : radius));
  return best;
}

export function garageAt(world: World, x: number, z: number): Garage | null {
  return world.garages.find((garage) => Math.hypot(garage.x - x, garage.z - z) < WORLD.garagePadRadius) ?? null;
}

export function nearestGarage(world: World, x: number, z: number): Garage {
  let best = world.garages[0];
  if (!best) throw new Error('the world has no garages');
  for (const garage of world.garages) if (Math.hypot(garage.x - x, garage.z - z) < Math.hypot(best.x - x, best.z - z)) best = garage;
  return best;
}

export function nearestRoadTo(world: World, x: number, z: number): RoadHit | null {
  for (const reach of ROAD_SEARCH_REACHES) {
    const hit = nearestRoad(world.index, x, z, reach);
    if (hit) return hit;
  }
  return null;
}
