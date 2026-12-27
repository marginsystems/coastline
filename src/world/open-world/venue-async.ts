import type * as THREE from 'three';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { planShopStreet } from '../../../sim/world/shopfronts.ts';
import { townBridge, townCrossings } from '../../../sim/world/town.ts';
import { buildWorld } from '../../../sim/world/world.ts';
import { createSliceYielder, yieldBootTask } from '../../boot-progress.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { createNightSky } from '../../render/night-sky.ts';
import type { Stage } from '../../render/stage.ts';
import { bakeStreetLightInSlices } from '../../render/street-light.ts';
import type { CarVisual } from '../car-model.ts';
import { buildAccessibleInteriors } from './accessible-interiors.ts';
import type { VenueInfo } from '../venue.ts';
import { buildBeachSigns } from './beach-signs.ts';
import { buildBeachfront } from './beachfront.ts';
import { buildCoastalLife } from './coastal-life.ts';
import { buildCoastalProps } from './coastal-props.ts';
import { buildCoastalShrubs } from './coastal-shrubs.ts';
import { buildDelineators } from './delineators.ts';
import { buildDistantRanges } from './distant-ranges.ts';
import { loadSantaMonica } from './santa-monica.ts';
import { buildFallenLogs } from './fallen-logs.ts';
import { buildGrocery } from './grocery-view.ts';
import { buildHillOutcrops } from './hill-outcrops.ts';
import { buildLatigoFrontage } from './latigo-frontage.ts';
import { assembleLushGrass, bakeGrassFieldInSlices } from './lush-grass.ts';
import { buildMalibuBeachProps } from './malibu-beach-props.ts';
import { buildMalibuSurfRacks } from './malibu-surf-props.ts';
import { preloadNeonBounce } from './neon-bounce-controller.ts';
import { preparePaving } from './paving.ts';
import { buildRedCurbs } from './red-curbs.ts';
import { buildRoadShoulders } from './road-shoulders.ts';
import { buildRoadsAsync } from './road-surfaces.ts';
import { buildStorefronts } from './storefronts.ts';
import { buildHydrants, buildLooseModels, buildStreetBuildings } from './street-props.ts';
import { buildStreetRealism } from './street-realism.ts';
import { buildTownActivity } from './town-activity.ts';
import { buildTownBuildings } from './town-buildings.ts';
import { buildGarages } from './town-garages.ts';
import { buildTownPalms } from './town-palms.ts';
import { buildPavementWear } from './town-pavement.ts';
import { buildTownPlanting } from './town-planting.ts';
import { buildTownStreets } from './town-streets.ts';
import { buildTownTrees, type TownTreeAssets } from './town-trees.ts';
import { buildTrashBarrels } from './trash-barrels.ts';
import { buildBeachCamps } from './beach-camps.ts';
import { buildCityLotLife } from './city-lot-life.ts';
import {
  assembleOpenWorldVenue,
  buildGround,
  buildHillsAsync,
  buildLamps,
  buildRails,
  buildRamps,
  OPEN_WORLD_LOOK,
  type OpenWorldVenue,
  type VenueBuildProgress,
} from './venue.ts';

const VENUE_ASYNC = {
  sliceMs: 8,
} as const;

interface VenuePreparation {
  readonly neon: boolean;
  readonly night: boolean;
  readonly vehicle: Promise<CarVisual>;
}

export async function buildOpenWorldVenueAsync(
  info: VenueInfo,
  stage: Stage,
  initiallyActive = true,
  townTreeAssets: TownTreeAssets | Promise<TownTreeAssets | null> | null = null,
  onStep?: VenueBuildProgress,
  beforeSurfaces?: () => Promise<void>,
  preparation?: VenuePreparation,
): Promise<OpenWorldVenue> {
  const maybeYield = createSliceYielder(VENUE_ASYNC.sliceMs, yieldBootTask);
  const survey = loadSantaMonica();
  const sky = createNightSky(stage.scene, stage.renderer, initiallyActive, 'town', preparation?.night);
  const step = async (fraction: number, label: string, detail: string): Promise<void> => {
    if (onStep) await onStep(fraction, label, detail);
  };
  await step(0.18, 'Shaping Malibu Coastline…', 'Plotting PCH, Main Street & canyon layout');
  const world = buildWorld(MALIBU);
  const shops = planShopStreet(world);
  const grassField = bakeGrassFieldInSlices(world, yieldBootTask);
  const lighting = bakeStreetLightInSlices(world.blocks, shops);
  const neonLighting = preparation?.neon ? preloadNeonBounce(world.blocks, shops.units) : null;
  const crossings = townCrossings(world);
  const paving = preparePaving(world, crossings);
  await step(0.25, 'Preparing Coastal Sky…', 'Baking Malibu daylight & horizon');
  await step(0.32, 'Sculpting Terrain & Ranges…', 'Raising Santa Monica hills, beach & Pacific ocean');
  if (beforeSurfaces) await beforeSurfaces();
  const interiors = buildAccessibleInteriors(world);
  await maybeYield();
  const ground = buildGround(world, stage.pacific);
  const firstMaterials = preparation && Promise.all([sky.prepared, preparation.vehicle]).then(([, car]) => {
    receiveBuildingSun(ground.group);
    receiveBuildingSun(car.root, true);
    stage.submitSurfaces([interiors.group, ground.group, car.root], [car.root, interiors.group]);
  }).catch((error: unknown) => console.warn('Deferring early materials to full startup.', error));
  await maybeYield();
  await step(0.39, 'Growing Coastal Grass…', 'Seeding hillside wildflower meadows & roadside verges');
  const grass = assembleLushGrass(world, await grassField);
  await maybeYield();
  const planting = buildTownPlanting(world);
  await maybeYield();
  const prepare = (object: THREE.Object3D): Promise<void> => stage.compile(object);
  const hillOutcrops = buildHillOutcrops(world, prepare);
  const fallenLogs = buildFallenLogs(world, prepare);
  await step(0.47, 'Planting Coastal Foliage…', 'Placing mature street trees, palms, agave & planters');
  const palms = buildTownPalms(world);
  await maybeYield();
  const shrubs = buildCoastalShrubs(world);
  await maybeYield();
  const planters = buildCoastalProps(world);
  const surfRacks = buildMalibuSurfRacks(world);
  const beachProps = buildMalibuBeachProps(world);
  await maybeYield();
  const lamps = buildLamps(world);
  await maybeYield();
  const garages = buildGarages(world);
  const rails = buildRails(world);
  const hydrants = buildHydrants(world);
  await maybeYield();
  const looseModels = buildLooseModels(world);
  const beachSigns = buildBeachSigns(world, prepare);
  const trashBarrels = buildTrashBarrels(world, ground.sandHeight, prepare);
  const beachCamps = buildBeachCamps(world, ground.sandHeight);
  const cityLotLife = buildCityLotLife(world);
  const delineators = buildDelineators(world);
  await maybeYield();
  const streetRealism = buildStreetRealism(world);
  await maybeYield();
  const latigo = buildLatigoFrontage(world);
  const resolvedTrees = await townTreeAssets;
  await maybeYield();
  const treeSpots = world.scenery.trees;
  const townTrees = resolvedTrees ? buildTownTrees(treeSpots, resolvedTrees) : null;
  await maybeYield();
  const hills = await buildHillsAsync(world, townTrees ? [] : treeSpots, resolvedTrees, yieldBootTask);
  await step(0.57, 'Paving Roads & Curbs…', 'Laying asphalt, gutters, sidewalks & intersections');
  const roads = await buildRoadsAsync(world, stage.reflection, crossings, yieldBootTask, await paving);
  await maybeYield();
  const wear = buildPavementWear(world.pavement, roads.road.wetness);
  await maybeYield();
  const redCurbs = buildRedCurbs(world, crossings);
  await maybeYield();
  const roadShoulders = buildRoadShoulders(world);
  await maybeYield();
  const beachfront = buildBeachfront(world, ground.sandHeight);
  await maybeYield();
  const ramps = buildRamps(world);
  await step(0.67, 'Building Storefronts…', 'Constructing Main Street cafes, awnings & skyline');
  const buildings = buildTownBuildings(world);
  await maybeYield();
  const storefronts = buildStorefronts(world.storefronts);
  await maybeYield();
  const grocery = buildGrocery(world);
  await step(0.74, 'Placing Street Details…', 'Mounting signals, bridges & street props');
  const streets = buildTownStreets(world, crossings, townBridge(world), roads.road);
  await maybeYield();
  const streetPropsGroup = buildStreetBuildings(world);
  await step(0.80, 'Bringing Malibu to Life…', 'Populating traffic, beachgoers & street pedestrians');
  const coastLife = buildCoastalLife(world, OPEN_WORLD_LOOK.seaLevel);
  await maybeYield();
  const activity = buildTownActivity(world, crossings, prepare, 0, { ambientSedans: false });
  const [mountains] = await Promise.all([survey, lighting, sky.prepared]);
  const ranges = buildDistantRanges(sky.dome, mountains);
  await firstMaterials;
  await beachProps.prepared;
  if (neonLighting) await neonLighting;
  await maybeYield();
  return assembleOpenWorldVenue(stage, {
    info, world, sky, interiors, roads, wear, planting, latigo, townTrees, hills, grass, ramps, garages, rails,
    buildings, storefronts, ground, beachfront, streets, lamps, hydrants, coastLife, activity,
    ranges, fallenLogs, grocery, looseModels, beachSigns, trashBarrels, beachCamps, cityLotLife, redCurbs,
    roadShoulders, hillOutcrops, delineators, streetPropsGroup, palms, shrubs, planters, surfRacks, beachProps, streetRealism,
  });
}
