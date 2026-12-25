import { TOWN } from './town.ts';
import { planLotLife, type LotLife } from './city-lot-life.ts';
import { plantLawnTrees } from './lawn-trees.ts';
import { plantNorthGroves } from './north-groves.ts';
import { plantTownGroves, TOWN_GROVES } from './town-groves.ts';
import { planFallenLogs } from './fallen-logs.ts';
import { planLifeguardTowers } from './lifeguard.ts';
import { planParkSeating, type ParkSeating } from './park-grounds.ts';
import { planPier } from './pier.ts';
import { cafePanel, planBeachAccess } from './beach-access.ts';
import { planBeachCamps, type BeachCamps } from './beach-camps.ts';
import { BARREL_FALL, planBeachBarrels, type BeachBarrel } from './beach-barrels.ts';
import { SIGN_FALL, planBeachSigns, type BeachSign } from './beach-signs.ts';
import { HYDRANT_FALL } from './hydrant-fall.ts';
import { garageApronDistance } from './garage-site.ts';
import { buildingTrimObstacles } from './building-facade.ts';
import { planCafePatios, type CafePatio } from './cafe-patio.ts';
import { planSidewalk } from './sidewalk.ts';
import { shopfrontObstacles } from './shopfronts.ts';
import { LATIGO_FRONTAGE } from './latigo-opening.ts';
import { LOOSE_PROPS, type LooseProp } from './loose-props.ts';
import { planStreetFurniture } from './street-furniture.ts';
import { NEIGHBORHOOD, type GardenStrip } from './neighborhoods.ts';
import { planBeachLots, type BeachLotLayout } from './beach-lots.ts';
import { onAnyRoad, roadSample } from './roads.ts';
import { binPadGrade, inRampApproach, PLANTING, planTownPlanting, type TreeSpot, type Yard } from './town-planting.ts';
import { STREET_CROSSING, type Crossing } from './town.ts';
import { SIGNAL_MAST, planSignalMasts, type SignalMast } from './traffic-signals.ts';
import { hullReach } from './vehicle-contact.ts';
import { beachHeightAt, blocksNear, sandStartAt, sandSurfaceHeight, shoreAt, type WorldLayout } from './world.ts';
import { planYards, yardSolids, type YardPiece } from './yard-life.ts';

const HYDRANTS = {
  every: 3,
  fromLamp: 3,
  setback: 1.8,
  width: 0.39,
  drivewayClearance: 2,
  modelDepth: 0.524,
  modelHeight: 2.784,
} as const;

export const TOWN_TREE_SCALE = {
  height: 8.6,
  maxCanopyRadius: 1.84,
  slimmest: 0.56,
  models: [
    { canopy: 0.8313666030596262, spread: 1.16, trunkRadius: 0.056, trunkHeight: 0.43 },
    { canopy: 0.7504615022985283, spread: 1.38, trunkRadius: 0.12, trunkHeight: 0.34 },
  ],
} as const;

interface StandingProp {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Hydrant extends StandingProp, BoxFootprint {
  readonly kind: 'hydrant';
  readonly model: 'hydrant';
  readonly width: number;
  readonly height: number;
}

interface BoxFootprint {
  readonly yaw: number;
  readonly halfWidth: number;
  readonly halfLength: number;
}

export type StreetObstacle = BeachSign | SignalMast | (StandingProp & { readonly height: number } & (
  | { readonly kind: 'tree'; readonly radius: number }
  | BeachBarrel
  | Hydrant
  | ({ readonly kind: 'building-trim' } & BoxFootprint)
  | ({ readonly kind: 'bin' } & BoxFootprint)
  | Omit<LooseProp, 'x' | 'y' | 'z' | 'height'>
  | ({ readonly kind: 'fixture'; readonly mountable?: true } & BoxFootprint)
));

export interface StreetScenery {
  readonly sidewalk: ReturnType<typeof planSidewalk>;
  readonly planting: Yard;
  readonly beds: readonly LooseProp[];
  readonly trees: readonly TreeSpot[];
  readonly groves: readonly TreeSpot[];
  readonly lawnTrees: readonly TreeSpot[];
  readonly hydrants: readonly Hydrant[];
  readonly beachBarrels: readonly BeachBarrel[];
  readonly beachSigns: readonly BeachSign[];
  readonly signalMasts: ReadonlyMap<string, readonly SignalMast[]>;
  readonly cafePatios: readonly CafePatio[];
  readonly furniture: ReturnType<typeof planStreetFurniture>;
  readonly access: ReturnType<typeof planBeachAccess>;
  readonly logs: ReturnType<typeof planFallenLogs>;
  readonly camps: BeachCamps;
  readonly stands: ReturnType<typeof planLifeguardTowers>;
  readonly pier: readonly LooseProp[];
  readonly cafePanels: readonly LooseProp[];
  readonly beachLots: readonly BeachLotLayout[];
  readonly lotLife: LotLife;
  readonly parkSeating: ParkSeating;
  readonly yards: readonly YardPiece[];
  readonly obstacles: readonly StreetObstacle[];
}

export function townTreeScale(spot: TreeSpot): { tall: number; across: number; index: 0 | 1 } {
  const index = spot.kind === 'broadleaf-compact' ? 1 : 0;
  const model = TOWN_TREE_SCALE.models[index];
  const grown = spot.size * TOWN_TREE_SCALE.height;
  const across = Math.min(grown * model.spread, (spot.canopyRadius ?? TOWN_TREE_SCALE.maxCanopyRadius) / model.canopy);
  return { tall: Math.min(grown, across / TOWN_TREE_SCALE.slimmest), across, index };
}

function treeTrunk(spot: TreeSpot): StreetObstacle {
  const { tall, across, index } = townTreeScale(spot), { trunkHeight, trunkRadius } = TOWN_TREE_SCALE.models[index];
  return { kind: 'tree', x: spot.x, y: spot.y, z: spot.z, radius: across * trunkRadius, height: tall * trunkHeight };
}

function planHydrants(world: WorldLayout): Hydrant[] {
  const spots: Hydrant[] = [];
  for (const { road, lamps } of world.lampRows) {
    if (road.kind !== 'street') continue;
    for (const [index, lamp] of lamps.entries()) {
      if (index % HYDRANTS.every !== 0) continue;
      const frame = roadSample(road, lamp.index);
      const lateral = Math.sign(lamp.lateral) * (road.halfWidth + HYDRANTS.setback);
      const x = frame.x + frame.nx * lateral + frame.tx * HYDRANTS.fromLamp;
      const z = frame.z + frame.nz * lateral + frame.tz * HYDRANTS.fromLamp;
      if (onAnyRoad(world.index, x, z, HYDRANTS.width / 2)) continue;
      if (world.garages.some((garage) => garageApronDistance(garage, x, z) < HYDRANTS.drivewayClearance)) continue;
      const width = HYDRANTS.width;
      spots.push({
        kind: 'hydrant', model: 'hydrant', x, z, y: STREET_CROSSING.walkY, yaw: lamp.yaw, width,
        halfWidth: width / 2, halfLength: width * HYDRANTS.modelDepth / 2, height: width * HYDRANTS.modelHeight,
      });
    }
  }
  return spots;
}

const stripFixture = ({ minX, maxX, minZ, maxZ, height }: GardenStrip): StreetObstacle =>
  ({ kind: 'fixture', x: (minX + maxX) / 2, y: 0, z: (minZ + maxZ) / 2, yaw: 0, halfWidth: (maxX - minX) / 2, halfLength: (maxZ - minZ) / 2, height });

export function planStreetScenery(world: WorldLayout, crossings: readonly Crossing[]): StreetScenery {
  const architecture = buildingTrimObstacles(world);
  const shops = shopfrontObstacles(world);
  const planting = planTownPlanting(world, crossings, [...architecture, ...shops.filter(o => o.kind === 'building-trim')]);
  const trees = [...planting.trees];
  if (world.blocks.some((block) => block.openingLot)) {
    for (const [x, z, size] of LATIGO_FRONTAGE.planting) trees.push({ x, y: 0, z, size, kind: 'broadleaf-compact' });
  }
  trees.push(...plantNorthGroves(world), ...world.grocery?.trees ?? [], ...world.houseLots.flatMap((lot) => lot.trees));
  const lotLife = planLotLife(world, TOWN.sidewalkWidth, trees);
  trees.push(...lotLife.trees);
  const parkSeating = planParkSeating(world, trees);
  const hydrants = planHydrants(world);
  const beachBarrels = planBeachBarrels(world);
  const beachSigns = planBeachSigns(world);
  const signalMasts = new Map(crossings.map((crossing) => [crossing.road.id, planSignalMasts(crossing)]));
  const cafePatios = planCafePatios(world.blocks);
  const access = planBeachAccess(world);
  const cafePanels = cafePatios.map(({ cafe }) => cafePanel(world, cafe));
  const obstacles: StreetObstacle[] = architecture;
  obstacles.push(...access.map(({ sign }) => sign), ...cafePanels);
  obstacles.push(...shops);
  for (const patio of cafePatios) obstacles.push(...patio.bodies);
  obstacles.push(...hydrants, ...beachBarrels, ...beachSigns);
  for (const masts of signalMasts.values()) obstacles.push(...masts);
  obstacles.push(...trees.map(treeTrunk));
  const beds: LooseProp[] = [];
  for (const bed of planting.beds) {
    const y = Math.max(0, binPadGrade(world, bed.x, bed.z));
    beds.push({ kind: 'loose', model: 'concrete-planter', x: bed.x, y, z: bed.z, yaw: bed.yaw, halfWidth: bed.width / 2, halfLength: PLANTING.bedDepth / 2, height: bed.height });
  }
  obstacles.push(...beds);
  for (const bin of planting.bins) {
    const y = binPadGrade(world, bin.x, bin.z) + PLANTING.refusePad[1] - PLANTING.groundSink / 2;
    const [width, lidHeight, depth] = PLANTING.binLid;
    const height = PLANTING.binFoot[1] + PLANTING.binBase[1] + lidHeight;
    const { x, z, yaw } = bin;
    obstacles.push({ kind: 'bin', x, y, z, yaw, halfWidth: width / 2, halfLength: depth / 2, height });
  }
  obstacles.push(...lotLife.cars.map(({ prop }) => prop), ...lotLife.lamps, ...lotLife.benches, ...parkSeating.benches, ...parkSeating.lamps, ...world.parkGrounds.flatMap(yardSolids));
  const furniture = planStreetFurniture(world.blocks);
  obstacles.push(...furniture.loose, ...furniture.fixtures);
  const beachLots = planBeachLots(world.blocks, (x, z) => beachHeightAt(world, x, z));
  for (const lot of beachLots) {
    obstacles.push(...lot.panels, lot.planter);
    if (lot.bin) obstacles.push(lot.bin);
  }
  obstacles.push(...world.grocery?.obstacles ?? []);
  const [carWidth, carHeight, carLength] = NEIGHBORHOOD.carSize;
  const drivewayCars = new Set<StreetObstacle>();
  for (const { car } of world.houseLots) {
    if (!car) continue;
    const stub: StreetObstacle = { kind: 'fixture', x: car.x, y: 0, z: car.z, yaw: car.yaw, halfWidth: carWidth / 2, halfLength: carLength / 2, height: carHeight };
    drivewayCars.add(stub);
    obstacles.push(stub);
  }
  obstacles.push(...world.houseLots.flatMap((lot) => lot.walls).map(stripFixture));
  const pier = planPier(world.roads);
  obstacles.push(...pier);
  const scenery = { pier, planting, beds, trees, hydrants, beachBarrels, beachSigns, signalMasts, cafePatios, furniture, access, cafePanels, beachLots, lotLife, parkSeating, obstacles };
  const sidewalk = planSidewalk({ ...world, scenery }, obstacles, crossings);
  const stands = planLifeguardTowers({ ...world, scenery }, access, sidewalk.racks);
  obstacles.push(...stands.map((stand) => stand.prop));
  const logs = planFallenLogs(world, obstacles);
  obstacles.push(...logs.map((log) => log.prop));
  obstacles.push(...world.houseLots.flatMap((lot) => [...lot.hedges, ...lot.fittings]).map(stripFixture));
  const camps = planBeachCamps(world, { blocksNear, sandStartAt, sandSurfaceHeight, shoreAt }, access, obstacles);
  obstacles.push(...camps.items.map(({ prop }) => prop));
  const yards = planYards(world, trees, obstacles.map(obstacleBounds));
  obstacles.push(...yards.flatMap(yardSolids));
  const reserved = (x: number, z: number): boolean => inRampApproach(world, x, z)
    || z + PLANTING.sightline > sandStartAt(world, x) || world.garages.some((garage) => garageApronDistance(garage, x, z) < TOWN_GROVES.apronGap);
  const standing = obstacles.map(obstacleBounds), groves = plantTownGroves(world, trees, standing, reserved);
  const lawnTrees = plantLawnTrees(world, [...trees, ...groves], standing, reserved);
  trees.push(...lawnTrees, ...groves);
  obstacles.push(...[...lawnTrees, ...groves].map(treeTrunk));
  const runtimeObstacles = obstacles.filter((obstacle) => !drivewayCars.has(obstacle));
  return { ...scenery, obstacles: runtimeObstacles, sidewalk, stands, logs, camps, yards, groves, lawnTrees };
}

export function obstacleBounds(obstacle: StreetObstacle): { minX: number; maxX: number; minZ: number; maxZ: number } {
  if (obstacle.kind === 'beach-sign' || obstacle.kind === 'signal-mast') {
    const { x, z } = obstacle;
    const reach = obstacle.kind === 'beach-sign' ? SIGN_FALL.reach : SIGNAL_MAST.fallReach;
    return { minX: x - reach, maxX: x + reach, minZ: z - reach, maxZ: z + reach };
  }
  const reachX = 'radius' in obstacle ? obstacle.radius : hullReach(obstacle, 1, 0);
  const reachZ = 'radius' in obstacle ? obstacle.radius : hullReach(obstacle, 0, 1);
  return { minX: obstacle.x - reachX, maxX: obstacle.x + reachX, minZ: obstacle.z - reachZ, maxZ: obstacle.z + reachZ };
}

export function obstacleIndexBounds(obstacle: StreetObstacle): ReturnType<typeof obstacleBounds> {
  const bounds = obstacleBounds(obstacle);
  const reach = obstacle.kind === 'hydrant' ? HYDRANT_FALL.reach : obstacle.kind === 'beach-barrel' ? BARREL_FALL.reach
    : obstacle.kind === 'loose' || obstacle.kind === 'bin' ? LOOSE_PROPS.indexPadding +
      (obstacle.kind === 'loose' && obstacle.sweepRadius || obstacle.height + obstacle.halfLength + obstacle.halfWidth) : 0;
  if (reach) {
    bounds.minX -= reach;
    bounds.maxX += reach;
    bounds.minZ -= reach;
    bounds.maxZ += reach;
  }
  return bounds;
}
