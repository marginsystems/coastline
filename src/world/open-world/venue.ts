import { contourScene } from '../../render/contour.ts';
import { aroundTown, terrainSpan } from './terrain-span.ts';
import * as THREE from 'three';
import { createGutterLife } from './gutter-life.ts';
import { bakeStreetLight } from '../../render/street-light.ts';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FLAT_TERRAIN } from '../../../sim/body.ts';
import type { Track } from '../../../sim/track.ts';
import { planShopStreet } from '../../../sim/world/shopfronts.ts';
import { buildNeonStreet } from './neon-street.ts';
import { disposeNeonBounce, updateNeonBounce } from './neon-bounce-controller.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import { parkWalks } from './park-walks.ts';
import { buildHospitals } from './hospitals.ts';
import type { BuildingSolid } from '../../../sim/world/storefront.ts';
import { onAnyRoad, ROADS, type Road } from '../../../sim/world/roads.ts';
import { townBridge, townCrossings, TOWN } from '../../../sim/world/town.ts';
import { TOWN_LAMPS } from '../../../sim/world/town-fixtures.ts';
import { townWeather, type TownWeather } from '../../../sim/world/town-weather.ts';
import { windowOccupancyGlow } from '../../../sim/world/world-clock.ts';
import { beachHeightAt, buildWorld, sandStartAt, sandSurfaceHeight, shoreAt, type World } from '../../../sim/world/world.ts';
import { createNightSky } from '../../render/night-sky.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { instanceViews } from './instance-views.ts';
import type { Stage } from '../../render/stage.ts';
import { buildTownStreetLamps } from '../coast/lamps.ts';
import { type LineSegment, type ThinLines, thinLines } from '../coast/thin-line.ts';
import { oceanSurface } from '../ocean.ts';
import { seededRandom } from '../random.ts';
import { surfaceMaps, surfaceUrl, tiledTexture } from '../surfaces.ts';
import { forestOf, type Forest, type TreeSpot } from '../trees.ts';
import type { Venue, VenueInfo } from '../venue.ts';
import { buildCoastalLife, type GullCall } from './coastal-life.ts';
import { hasCourt } from './garden-path.ts';
import { gardenTrail } from './garden-trail.ts';
import { buildCoastalPeople, strollingWeather, type CoastalVisitor } from './coastal-people.ts';
import { buildResidences } from './residences.ts';
import { buildBeachfront } from './beachfront.ts';
import { BEACH_SAND, BEACH_SAND_COMMON, SAND_ROUGHNESS_FRAGMENT, TRAMPLED_NORMAL_FRAGMENT, trampledSandUniforms } from './beach-sand.ts';
import { buildKelpWrack } from './kelp-wrack.ts';
import { hillTerrainMaterial, planarHillUvs } from './hill-terrain.ts';
import { buildRoadShoulders } from './road-shoulders.ts';
import { buildTownActivity, type TownActivity } from './town-activity.ts';
import type { FacadeShot } from './facade-glass-hit.ts';
import { buildStorefronts } from './storefronts.ts';
import { buildAccessibleInteriors } from './accessible-interiors.ts';
import { buildLatigoFrontage } from './latigo-frontage.ts';
import { buildGarages } from './town-garages.ts';
import { buildGrocery } from './grocery-view.ts';
import { buildTownBuildings } from './town-buildings.ts';
import { buildDistantRanges } from './distant-ranges.ts';
import { buildDelineators } from './delineators.ts';
import { buildFallenLogs } from './fallen-logs.ts';
import { buildHillOutcrops } from './hill-outcrops.ts';
import { buildBeachSigns } from './beach-signs.ts';
import { buildTrashBarrels } from './trash-barrels.ts';
import { buildLushGrass, MEADOW_GROUND, meadowMaterial, moundGeometry, moundSurfaceHeight } from './lush-grass.ts';
import { buildTownTrees, STREET_TREES, type TownTreeAssets } from './town-trees.ts';
import { buildTownPalms } from './town-palms.ts';
import { buildCoastalShrubs } from './coastal-shrubs.ts';
import { buildCoastalProps } from './coastal-props.ts';
import { buildMalibuSurfRacks } from './malibu-surf-props.ts';
import { buildMalibuBeachProps } from './malibu-beach-props.ts';
import { buildStreetRealism } from './street-realism.ts';
import { inPark } from '../../../sim/world/town-planting.ts';
import { buildTownPlanting } from './town-planting.ts';
import { buildPavementWear } from './town-pavement.ts';
import { sceneryModels } from '../scenery-models.ts';
import { buildHydrants, buildLooseModels, streetProps } from './street-props.ts';
import { buildRedCurbs } from './red-curbs.ts';
import { buildTownStreets } from './town-streets.ts';
import { buildRoads } from './road-surfaces.ts';
import { groundLift, onGround } from '../ground-layers.ts';
import { surfaceHeights } from '../ground-overlap.ts';
import { freezeStaticTransforms } from '../../three-kit/freeze-static.ts';

export const OPEN_WORLD_LOOK = {
  rainColour: [0.5, 0.58, 0.75],
  sidewalkMetres: TOWN.sidewalkWidth,
  grassSize: 5200,
  sandColour: 0xe2d5be,
  sandTileMetres: 7.2,
  sandStepMetres: 6,
  dryBeachRows: 13,
  sandBeyondShore: 70,
  sandDepth: 1.4,
  seaLevel: -0.32,
  seaSize: 9000,
  backdropDetail: 0.35,
  backdropStep: 230,
  backdropGap: 60,
  backdropRadius: [170, 260],
  backdropHeight: [35, 90],
  backdropTrees: 22,
  backdropShoreGap: 60,
  railPostEvery: 4,
  railPostSize: [0.18, 0.9, 0.18],
  railHeights: [0.55, 0.8],
  railFaceMetres: 0.22,
  railColour: 0x8d939a,
  railLineColour: [0.549, 0.576, 0.604],
  railMarkerEvery: 3,
  railMarkerSize: 0.12,
  railMarkerColour: [2.4, 1.3, 0.3],
  treesPerMound: 38,
  gardenMoundMaxHeight: 3,
  treesPerGardenMound: 2,
  lampCrossingClearance: TOWN_LAMPS.crossingClearance,
  rampTint: 0x9a9fa6,
  rampGuideWidth: 0.24,
  rampGuideLipWidth: 0.42,
  rampGuideLift: 0.03,
  rampGuideColour: [2.6, 1.45, 0.35],
} as const;

const roadTrack = (road: Road): Track => ({ samples: road.samples, length: road.length, spacing: road.spacing, halfWidth: road.halfWidth, kerbWidth: ROADS.kerbWidth, wallOffset: road.halfWidth + OPEN_WORLD_LOOK.sidewalkMetres });

export function buildGround(world: World): { group: THREE.Group; overlays: readonly THREE.Object3D[]; sandHeight: (x: number, z: number) => number } {
  const look = OPEN_WORLD_LOOK;
  const group = new THREE.Group();
  const { minX, maxX } = world.map.bounds;
  const grassMaterial = meadowMaterial();
  const field: number[] = [], fieldUvs: number[] = [], fieldIndices: number[] = [];
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [], sandDampness: number[] = [];
  const coast: { x: number; z: number }[] = [];
  const reach = 600;
  let columns = 0, nearestShore = Infinity;
  for (let x = minX - reach; x <= maxX + reach; x += look.sandStepMetres) {
    const verge = sandStartAt(world, Math.min(Math.max(x, minX), maxX));
    const shore = shoreAt(world.map, x);
    const from = Math.min(verge - 4, shore - 12);
    nearestShore = Math.min(nearestShore, shore);
    const inland = -look.grassSize / 2;
    field.push(x, groundLift('terrain'), inland, x, groundLift('terrain'), from + 2);
    fieldUvs.push(x / look.grassSize, inland / look.grassSize, x / look.grassSize, (from + 2) / look.grassSize);
    for (let row = 0; row < look.dryBeachRows; row++) {
      const t = row / (look.dryBeachRows - 1);
      const z = from + (shore - 6 - from) * t;
      const patch = beachHeightAt(world, x, z, verge, shore);
      const road = patch > 0 && onAnyRoad(world.index, x, z);
      positions.push(x, -0.015 - t * 0.025 + (road ? 0 : patch), z);
      uvs.push(x / look.sandTileMetres, z / look.sandTileMetres);
      sandDampness.push(t * 0.27);
    }
    for (const [z, y, dampness] of [[shore, look.seaLevel, 0.87], [shore + look.sandBeyondShore, -look.sandDepth, 1]] as const) {
      positions.push(x, y, z);
      uvs.push(x / look.sandTileMetres, z / look.sandTileMetres);
      sandDampness.push(dampness);
    }
    coast.push({ x, z: shore });
    columns++;
  }
  for (let c = 0; c < columns - 1; c++) {
    const i = c * 2;
    fieldIndices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
    const stride = look.dryBeachRows + 2;
    for (let r = 0; r < stride - 1; r++) {
      const i = c * stride + r;
      indices.push(i, i + 1, i + stride, i + 1, i + stride + 1, i + stride);
    }
  }
  const grassGeometry = new THREE.BufferGeometry();
  grassGeometry.setAttribute('position', new THREE.Float32BufferAttribute(field, 3));
  grassGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(fieldUvs, 2));
  grassGeometry.setIndex(fieldIndices);
  planarHillUvs(grassGeometry, MEADOW_GROUND.tileMetres);
  grassGeometry.computeVertexNormals();
  const grass = onGround(new THREE.Mesh(grassGeometry, grassMaterial), 'terrain');
  grass.name = 'Malibu grass field';
  grass.receiveShadow = true;
  grass.layers.set(UNREFLECTED_LAYER);
  const sandGeometry = new THREE.BufferGeometry();
  sandGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  sandGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  sandGeometry.setAttribute('aSandDampness', new THREE.Float32BufferAttribute(sandDampness, 1));
  sandGeometry.setIndex(indices);
  sandGeometry.computeVertexNormals();
  const sandMaterial = new THREE.MeshPhysicalMaterial({
    ...surfaceMaps('beach_sand'), color: look.sandColour, roughness: 1, normalScale: new THREE.Vector2(0.64, 0.64),
    specularIntensity: BEACH_SAND.specularIntensity,
  });
  sandMaterial.customProgramCacheKey = () => 'malibu-trampled-sand';
  const grains = tiledTexture(surfaceUrl('beach_sand', 'diff'), true, 1, 1);
  const trodden = trampledSandUniforms();
  sandMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uSandGrain = { value: grains };
    Object.assign(shader.uniforms, trodden);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSandDampness;\nvarying float vSandDampness;\nvarying vec2 vSandPoint;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSandDampness = aSandDampness;\nvSandPoint = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSandDampness;\nvarying vec2 vSandPoint;\nuniform sampler2D uSandGrain;\n' + BEACH_SAND_COMMON)
      .replace('#include <map_fragment>', `#include <map_fragment>
float footprint = length(fwidth(vSandPoint));
float windShift = sin(vSandPoint.x * 0.22) * 1.52 + cos(vSandPoint.y * 0.31) * 0.81;
float windRows = sin(vSandPoint.y * 2.25 + vSandPoint.x * 0.42 + windShift);
float sandLod = 1.0 - smoothstep(0.12, 0.78, footprint);
vec3 closeGrains = texture2D(uSandGrain, vSandPoint * 1.2).rgb;
diffuseColor.rgb = mix(diffuseColor.rgb, closeGrains * vec3(0.78, 0.70, 0.58), sandLod * 0.37);
float trample = sandTrample(vSandPoint, vSandDampness);
diffuseColor.rgb *= 1.16 + windRows * sandLod * 0.076 * (1.0 - trample);
diffuseColor.rgb = sandTrampleColour(diffuseColor.rgb, vSandPoint, trample, vSandDampness);
diffuseColor.rgb *= mix(1.02, 0.56, smoothstep(0.24, 0.83, vSandDampness));`)
      .replace('#include <normal_fragment_maps>', TRAMPLED_NORMAL_FRAGMENT)
      .replace('#include <roughnessmap_fragment>', SAND_ROUGHNESS_FRAGMENT);
  };
  const sand = onGround(new THREE.Mesh(sandGeometry, sandMaterial), 'sand');
  sand.name = 'Malibu beach sand';
  sand.receiveShadow = true;
  sand.layers.set(UNREFLECTED_LAYER);
  const sea = oceanSurface(look.seaSize, look.seaLevel, nearestShore + look.seaSize / 2 - 20, coast);
  const sandHeight = surfaceHeights(sandGeometry, (x, z) => sandSurfaceHeight(world, x, z));
  const kelp = buildKelpWrack(world, sandHeight);
  group.add(grass, sand, sea, kelp, ...parkWalks(world.trails));
  if (hasCourt(world)) group.add(gardenTrail());
  return { group, overlays: [kelp], sandHeight };
}

interface Backdrop {
  readonly x: number;
  readonly z: number;
  readonly rx: number;
  readonly rz: number;
  readonly height: number;
  readonly trees: number;
}

export function backdropHills(world: World): Backdrop[] {
  const look = OPEN_WORLD_LOOK;
  const random = seededRandom(world.map.seed + 11);
  const { minX, maxX, minZ } = world.map.bounds;
  const between = ([low, high]: readonly [number, number]): number => low + (high - low) * random();
  const hills: Backdrop[] = [];
  const add = (x: number, z: number, rx: number, rz: number): void => {
    hills.push({ x, z, rx, rz, height: between(look.backdropHeight), trees: look.backdropTrees });
  };
  for (let x = minX - look.backdropStep; x <= maxX + look.backdropStep; x += look.backdropStep * (0.75 + random() * 0.4)) {
    const rz = between(look.backdropRadius), rx = between(look.backdropRadius);
    add(x, minZ - rz - look.backdropGap - random() * 40, rx, rz);
  }
  for (const side of [-1, 1] as const) {
    const edge = side < 0 ? minX : maxX;
    for (let z = minZ; z <= world.map.shoreZ - look.backdropShoreGap; z += look.backdropStep * (0.75 + random() * 0.4)) {
      const rx = between(look.backdropRadius), rz = between(look.backdropRadius);
      const reach = Math.min(rz, world.map.shoreZ - look.backdropShoreGap - z + rz * 0.4);
      add(edge + side * (rx + look.backdropGap + random() * 40), z, rx, Math.max(look.backdropRadius[0] * 0.6, reach));
    }
  }
  return hills;
}

export const HILL_OAKS = {
  seed: 457,
  compactShare: 0.55,
  canopyShare: 0.75,
  tint: [[0.72, 0.9, 0.46], [0.9, 1.02, 0.6]],
  tintSeed: 461,
} as const;

export function oakTint(share: number): readonly [number, number, number] {
  const [dark, light] = HILL_OAKS.tint;
  return [dark[0] + (light[0] - dark[0]) * share, dark[1] + (light[1] - dark[1]) * share, dark[2] + (light[2] - dark[2]) * share];
}

export function hillOakSpots(spots: readonly TreeSpot[], seed: number): TreeSpot[] {
  const random = seededRandom(seed + HILL_OAKS.seed);
  const shades = seededRandom(seed + HILL_OAKS.tintSeed);
  return spots.map((spot) => ({
    ...spot,
    kind: random() < HILL_OAKS.compactShare ? 'broadleaf-compact' : 'broadleaf',
    canopyRadius: spot.size * STREET_TREES.sizeToHeight * HILL_OAKS.canopyShare,
    tint: oakTint(shades()),
  }));
}

interface HillTrees {
  readonly group: THREE.Group;
  readonly foliage: THREE.Object3D[];
  update(x: number, z: number, detail: number, day: number, reach: number, seconds?: number): void;
}

function hillTrees(world: World, spots: readonly TreeSpot[], townTrees: readonly TreeSpot[], assets: TownTreeAssets | null): HillTrees {
  if (assets) return buildTownTrees(hillOakSpots(spots, world.map.seed), assets);
  const forest = forestOf([...spots, ...townTrees], 61);
  return { group: forest.group, foliage: forest.foliage, update: (x, z, detail) => forest.update(x, z, detail) };
}

function assembleHills(
  world: World,
  pieces: THREE.BufferGeometry[],
  sandDunes: THREE.BufferGeometry[],
  spots: readonly TreeSpot[],
  townTrees: readonly TreeSpot[],
  assets: TownTreeAssets | null,
): HillTrees {
  const look = OPEN_WORLD_LOOK;
  const group = new THREE.Group();
  const hillMaterial = hillTerrainMaterial();
  pieces.sort(aroundTown);
  const hills = onGround(new THREE.Mesh(mergeGeometries(pieces), hillMaterial), 'terrain');
  if (pieces.length) terrainSpan(hills, pieces.map(piece => piece.index?.count ?? 0));
  hills.name = 'Malibu hills';
  hills.receiveShadow = true;
  hills.castShadow = true;
  const forest = hillTrees(world, spots, townTrees, assets);
  group.add(hills, forest.group);
  if (sandDunes.length) {
    const sandRises = onGround(new THREE.Mesh(mergeGeometries(sandDunes), new THREE.MeshPhysicalMaterial({
      ...surfaceMaps('beach_sand', 1.5, 1.5), color: look.sandColour, roughness: 1,
      specularIntensity: BEACH_SAND.specularIntensity,
    })), 'sand');
    sandRises.name = 'Malibu sand rises';
    sandRises.receiveShadow = true;
    sandRises.layers.set(UNREFLECTED_LAYER);
    group.add(sandRises);
  }
  return { group, foliage: forest.foliage, update: forest.update };
}

function collectHillMound(
  world: World,
  mound: ReturnType<typeof backdropHills>[number],
  isForeground: boolean,
  random: () => number,
  pieces: THREE.BufferGeometry[],
  sandDunes: THREE.BufferGeometry[],
  spots: TreeSpot[],
): void {
  const look = OPEN_WORLD_LOOK;
  const dome = moundGeometry(mound, isForeground ? 1 : look.backdropDetail);
  const onSand = mound.height <= look.gardenMoundMaxHeight && mound.z >= sandStartAt(world, mound.x);
  if (onSand) {
    sandDunes.push(dome);
  } else {
    planarHillUvs(dome);
    pieces.push(dome);
  }
  for (let i = 0; i < mound.trees; i++) {
    const angle = random() * Math.PI * 2, r = Math.sqrt(random()) * 0.88;
    const u = Math.cos(angle) * r, v = Math.sin(angle) * r;
    const tx = mound.x + u * mound.rx, tz = mound.z + v * mound.rz;
    const height = moundSurfaceHeight(mound, tx, tz);
    const size = 0.8 + random() * 0.7;
    if (!inPark(world, tx, tz)) spots.push({ x: tx, y: height - 0.35, z: tz, size });
  }
}

export function buildHills(world: World, townTrees: readonly TreeSpot[], assets: TownTreeAssets | null): HillTrees {
  const look = OPEN_WORLD_LOOK;
  const random = seededRandom(world.map.seed + 3);
  const pieces: THREE.BufferGeometry[] = [], sandDunes: THREE.BufferGeometry[] = [];
  const spots: TreeSpot[] = [];
  const foreground = world.mounds.map((mound) => {
    const planted = mound.z < sandStartAt(world, mound.x) ? look.treesPerGardenMound : 0;
    return { ...mound, trees: mound.height <= look.gardenMoundMaxHeight ? planted : look.treesPerMound };
  });
  const mounds = [...foreground, ...backdropHills(world)];
  for (let index = 0; index < mounds.length; index++) {
    const mound = mounds[index];
    if (mound) collectHillMound(world, mound, index < foreground.length, random, pieces, sandDunes, spots);
  }
  return assembleHills(world, pieces, sandDunes, spots, townTrees, assets);
}

export async function buildHillsAsync(
  world: World,
  townTrees: readonly TreeSpot[],
  assets: TownTreeAssets | null,
  yieldStep: () => Promise<void>,
): Promise<HillTrees> {
  const look = OPEN_WORLD_LOOK;
  const random = seededRandom(world.map.seed + 3);
  const pieces: THREE.BufferGeometry[] = [], sandDunes: THREE.BufferGeometry[] = [];
  const spots: TreeSpot[] = [];
  const foreground = world.mounds.map((mound) => {
    const planted = mound.z < sandStartAt(world, mound.x) ? look.treesPerGardenMound : 0;
    return { ...mound, trees: mound.height <= look.gardenMoundMaxHeight ? planted : look.treesPerMound };
  });
  const mounds = [...foreground, ...backdropHills(world)];
  let sliceEnd = performance.now() + 8;
  for (let index = 0; index < mounds.length; index++) {
    const mound = mounds[index];
    if (mound) collectHillMound(world, mound, index < foreground.length, random, pieces, sandDunes, spots);
    if (performance.now() >= sliceEnd && index + 1 < mounds.length) {
      await yieldStep();
      sliceEnd = performance.now() + 8;
    }
  }
  return assembleHills(world, pieces, sandDunes, spots, townTrees, assets);
}

export function railRuns(world: World): (readonly [number, number, number, number])[] {
  const { minX, maxX, minZ } = world.map.bounds;
  const westShore = shoreAt(world.map, minX) - OPEN_WORLD_LOOK.backdropShoreGap * 0.5;
  const eastShore = shoreAt(world.map, maxX) - OPEN_WORLD_LOOK.backdropShoreGap * 0.5;
  return [[minX, minZ, maxX, minZ], [minX, minZ, minX, westShore], [maxX, minZ, maxX, eastShore]];
}

export function buildRails(world: World): { group: THREE.Group; overlays: THREE.Object3D[]; lines: ThinLines } {
  const look = OPEN_WORLD_LOOK;
  const runs = railRuns(world);
  const steel = new THREE.MeshStandardMaterial({ color: look.railColour, metalness: 0.7, roughness: 0.4 });
  const postCount = runs.reduce((sum, [ax, az, bx, bz]) => sum + Math.floor(Math.hypot(bx - ax, bz - az) / look.railPostEvery) + 1, 0);
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(...look.railPostSize).translate(0, look.railPostSize[1] / 2, 0), steel, postCount);
  const markerCount = runs.reduce((sum, [ax, az, bx, bz]) => sum + Math.floor(Math.floor(Math.hypot(bx - ax, bz - az) / look.railPostEvery) / look.railMarkerEvery) + 1, 0);
  const markers = new THREE.InstancedMesh(new THREE.PlaneGeometry(look.railMarkerSize, look.railMarkerSize * 1.6), new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(...look.railMarkerColour), side: THREE.DoubleSide, toneMapped: false }), markerCount);
  const segments: LineSegment[] = [];
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), at = new THREE.Vector3(), size = new THREE.Vector3();
  let post = 0, marker = 0;
  for (const [ax, az, bx, bz] of runs) {
    const length = Math.hypot(bx - ax, bz - az);
    const yaw = Math.atan2(-(bz - az), bx - ax);
    turn.setFromAxisAngle(up, yaw);
    const steps = Math.floor(length / look.railPostEvery);
    for (let i = 0; i <= steps; i++) {
      const t = steps === 0 ? 0 : i / steps;
      at.set(ax + (bx - ax) * t, 0, az + (bz - az) * t);
      posts.setMatrixAt(post++, matrix.compose(at, turn, size.set(1, 1, 1)));
      if (i % look.railMarkerEvery !== 0 || marker >= markerCount) continue;
      at.y = look.railPostSize[1] * 0.78;
      markers.setMatrixAt(marker++, matrix.compose(at, turn, size.set(1, 1, 1)));
    }
    for (const height of look.railHeights) segments.push({ from: [ax, height, az], to: [bx, height, bz], width: look.railFaceMetres });
  }
  posts.count = post;
  markers.count = marker;
  posts.castShadow = true;
  const rails = thinLines(segments, look.railLineColour);
  const group = new THREE.Group();
  group.add(posts, rails.mesh, markers);
  return { group, overlays: [markers, rails.mesh], lines: rails };
}

function wedge(width: number, length: number, height: number): THREE.BufferGeometry {
  const w = width / 2, l = length / 2;
  const p: readonly (readonly [number, number, number])[] = [[-w, 0, -l], [w, 0, -l], [w, 0, l], [-w, 0, l], [-w, height, l], [w, height, l]];
  const faces: readonly (readonly number[])[] = [[0, 2, 1], [0, 3, 2], [0, 1, 5], [0, 5, 4], [3, 4, 5], [3, 5, 2], [0, 4, 3], [1, 2, 5]];
  const positions: number[] = [];
  for (const face of faces) for (const index of [...face].reverse()) positions.push(...(p[index] ?? [0, 0, 0]));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const uvs: number[] = [];
  for (let i = 0; i < positions.length / 3; i++) uvs.push((positions[i * 3] ?? 0) / 2, (positions[i * 3 + 2] ?? 0) / 2);
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

export interface RampGuideStrip {
  readonly rampId: string;
  readonly kind: 'left' | 'right' | 'lip';
  readonly corners: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ];
}

export function rampGuideStrips(world: World): RampGuideStrip[] {
  const look = OPEN_WORLD_LOOK;
  const strips: RampGuideStrip[] = [];
  for (const ramp of world.ramps) {
    const w = ramp.width / 2, l = ramp.length / 2;
    const edgeW = Math.min(look.rampGuideWidth, ramp.width * 0.2);
    const lipW = Math.min(look.rampGuideLipWidth, ramp.length * 0.25);
    const lift = look.rampGuideLift;
    const cos = Math.cos(ramp.yaw), sin = Math.sin(ramp.yaw);
    const toWorld = (lx: number, ly: number, lz: number): readonly [number, number, number] => [
      ramp.x + lx * cos + lz * sin,
      ly,
      ramp.z - lx * sin + lz * cos,
    ];
    const deckY = (lz: number): number => ((lz + l) / ramp.length) * ramp.height + lift;
    const quad = (kind: RampGuideStrip['kind'], x0: number, x1: number, z0: number, z1: number): void => {
      const y0 = deckY(z0), y1 = deckY(z1);
      strips.push({
        rampId: ramp.id,
        kind,
        corners: [toWorld(x0, y0, z0), toWorld(x1, y0, z0), toWorld(x1, y1, z1), toWorld(x0, y1, z1)],
      });
    };
    quad('left', -w, -w + edgeW, -l, l);
    quad('right', w - edgeW, w, -l, l);
    quad('lip', -w + edgeW, w - edgeW, l - lipW, l);
  }
  return strips;
}

export function buildRamps(world: World): { group: THREE.Group; overlays: THREE.Object3D[] } {
  const look = OPEN_WORLD_LOOK;
  const group = new THREE.Group();
  const overlays: THREE.Object3D[] = [];
  const material = new THREE.MeshStandardMaterial({ ...surfaceMaps('concrete', 1, 1), color: look.rampTint, roughness: 0.95 });
  for (const ramp of world.ramps) {
    const mesh = new THREE.Mesh(wedge(ramp.width, ramp.length, ramp.height), material);
    mesh.position.set(ramp.x, 0, ramp.z);
    mesh.rotation.y = ramp.yaw;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  const strips = rampGuideStrips(world);
  if (strips.length > 0) {
    const positions: number[] = [];
    for (const strip of strips) {
      const [p0, p1, p2, p3] = strip.corners;
      positions.push(...p0, ...p2, ...p1, ...p0, ...p3, ...p2);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    const guides = onGround(new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        color: new THREE.Color().setRGB(...look.rampGuideColour),
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    ), 'paint');
    guides.name = 'Malibu ramp guide paint';
    group.add(guides);
    overlays.push(guides);
  }
  return { group, overlays };
}

export { lampClearsCrossings } from '../../../sim/world/town-fixtures.ts';

export function buildLamps(world: World): { group: THREE.Group; overlays: THREE.Object3D[]; update(day: number, seconds: number, rain: number): void } {
  const lamps = buildTownStreetLamps(
    world.lampRows.map((row) => ({
      track: roadTrack(row.road),
      spots: row.lamps,
      profiles: row.lamps.map((lamp) => lamp.profile),
    })),
    TOWN.curbHeight,
  );
  return {
    group: lamps.group,
    overlays: lamps.overlays,
    update(day, seconds, rain) {
      const night = 1 - day;
      for (const [lamp, fall] of world.lampFalls) lamps.setFall(lamp, fall);
      lamps.setOutput(night, seconds, rain);
    },
  };
}

export interface OpenWorldVenue {
  readonly venue: Venue;
  readonly world: World;
  readonly activity: TownActivity;
  readonly storefrontRainRoofs: readonly BuildingSolid[];
  readonly visitorKeyOffset: number;
  storefrontShelter(x: number, y: number, z: number): number;
  shelter(x: number, y: number, z: number): number;
  breakFacadeGlass(shot: FacadeShot): { x: number; y: number; z: number } | null;
  shatterInteriorGlass(x: number, y: number, z: number, yaw: number, width: number, height: number, nx: number, nz: number): void;
  weather(seconds: number, forcedRain: number | null, sunset?: number, night?: number, minuteOfDay?: number, isWeekday?: boolean): number;
  setParkedCarFilter?(predicate: ((lotIndex: number) => boolean) | null): void;
  refreshParkedCars?(x: number, z: number): void;
  daylight(): number;
  visitors(x: number, z: number, seconds: number, detail: number, offer: CoastalVisitor): void;
  gullCall(seconds: number, x: number, z: number, rightX: number, rightZ: number): GullCall | null;
}

export interface VenueBuildProgress {
  (fraction: number, label: string, detail: string): Promise<void>;
}

export interface BuiltParts {
  readonly info: VenueInfo;
  readonly world: World;
  readonly sky: ReturnType<typeof createNightSky>;
  readonly roads: ReturnType<typeof buildRoads>;
  readonly wear: ReturnType<typeof buildPavementWear>;
  readonly planting: ReturnType<typeof buildTownPlanting>;
  readonly latigo: ReturnType<typeof buildLatigoFrontage>;
  readonly townTrees: ReturnType<typeof buildTownTrees> | null;
  readonly hills: ReturnType<typeof buildHills>;
  readonly grass: ReturnType<typeof buildLushGrass>;
  readonly ramps: ReturnType<typeof buildRamps>;
  readonly garages: ReturnType<typeof buildGarages>;
  readonly rails: ReturnType<typeof buildRails>;
  readonly buildings: ReturnType<typeof buildTownBuildings>;
  readonly storefronts: ReturnType<typeof buildStorefronts>;
  readonly ground: ReturnType<typeof buildGround>;
  readonly beachfront: ReturnType<typeof buildBeachfront>;
  readonly streets: ReturnType<typeof buildTownStreets>;
  readonly lamps: ReturnType<typeof buildLamps>;
  readonly hydrants: ReturnType<typeof buildHydrants>;
  readonly coastPeople: ReturnType<typeof buildCoastalPeople>;
  readonly coastLife: ReturnType<typeof buildCoastalLife>;
  readonly activity: TownActivity;
  readonly ranges: ReturnType<typeof buildDistantRanges>;
  readonly fallenLogs: ReturnType<typeof buildFallenLogs>;
  readonly grocery: ReturnType<typeof buildGrocery>;
  readonly looseModels: ReturnType<typeof buildLooseModels>;
  readonly beachSigns: ReturnType<typeof buildBeachSigns>;
  readonly trashBarrels: ReturnType<typeof buildTrashBarrels>;
  readonly redCurbs: ReturnType<typeof buildRedCurbs>;
  readonly roadShoulders: THREE.Object3D;
  readonly hillOutcrops: THREE.Object3D;
  readonly delineators: ReturnType<typeof buildDelineators>;
  readonly streetPropsGroup: THREE.Object3D;
  readonly palms: ReturnType<typeof buildTownPalms>;
  readonly shrubs: ReturnType<typeof buildCoastalShrubs>;
  readonly planters: ReturnType<typeof buildCoastalProps>;
  readonly surfRacks: ReturnType<typeof buildMalibuSurfRacks>;
  readonly beachProps: ReturnType<typeof buildMalibuBeachProps>;
  readonly streetRealism: ReturnType<typeof buildStreetRealism>;
}

export function assembleOpenWorldVenue(stage: Stage, parts: BuiltParts): OpenWorldVenue {
  const {
    info, world, sky, roads, wear, planting, latigo, townTrees, hills, grass, ramps, garages, rails,
    buildings, storefronts, ground, beachfront, streets, lamps, hydrants, coastPeople, coastLife,
    activity, ranges, fallenLogs, grocery, looseModels, beachSigns, trashBarrels, redCurbs,
    roadShoulders, hillOutcrops, delineators, streetPropsGroup, palms, shrubs, planters, surfRacks, beachProps, streetRealism,
  } = parts;
  const group = new THREE.Group();
  const hospitals = buildHospitals(world), residences = buildResidences(world), interiors = buildAccessibleInteriors(world);
  const neon = buildNeonStreet(planShopStreet(world).units), gutters = createGutterLife(streetRealism.plan.drains);
  group.add(hospitals.group, gutters.group, neon.group, residences.group, interiors.group);
  group.add(ground.group, roads.group, wear.group, hills.group, grass.group, buildings.group, storefronts.group, beachfront.group, ramps.group, garages.group, planting.group, lamps.group, rails.group, streets.group, activity.group, coastLife.group, latigo.group);
  group.add(streetPropsGroup, hydrants.group, roadShoulders, ranges.group);
  group.add(fallenLogs.group, grocery.group, looseModels.group, hillOutcrops, beachSigns.group, trashBarrels.group, delineators, redCurbs.group, palms.group, shrubs.group, planters.group, surfRacks.group, beachProps.group, streetRealism.group);
  if (townTrees) group.add(townTrees.group);
  contourScene([residences.yards, hospitals.group, ground.group, roads.group, roadShoulders, latigo.group, garages.group, grocery.group, redCurbs.group, ramps.group, beachfront.group, streets.group, planting.group, storefronts.group]);
  const batches = [residences.houses, residences.cars, hills.group, palms.group, streetRealism.group, buildings.shopGroup, surfRacks.group];
  if (townTrees) batches.push(townTrees.group);
  const views = instanceViews(stage.scene, batches, sky.coastalSun?.light);
  for (const receiver of [residences.group, gutters.group, ground.group, roads.group, hills.group, buildings.group, storefronts.group, beachfront.group, garages.group, latigo.group, grocery.group]) {
    receiveBuildingSun(receiver);
  }
  for (const staticPart of [
    residences.group,
    roads.group, ground.group, ramps.group, rails.group, garages.group, roadShoulders, fallenLogs.group,
    hillOutcrops, delineators, redCurbs.group, streetRealism.group, wear.group, planting.group, latigo.group,
    hills.group, grass.group, lamps.group, storefronts.group, buildings.group, grocery.group,
    beachfront.group, streets.group, shrubs.group, planters.group, surfRacks.group, beachProps.group,
    beachSigns.group, trashBarrels.group, palms.group,
  ]) {
    freezeStaticTransforms(staticPart);
  }
  if (townTrees) freezeStaticTransforms(townTrees.group);
  const atmosphere: TownWeather = townWeather(0);
  let elapsed = 0;
  let lightingDay = atmosphere.day;
  const venue: Venue = {
    info,
    track: world.loopTrack,
    sky,
    road: roads.road,
    group,
    overlays: [...neon.overlays, ...ground.overlays, ...roads.overlays, ...wear.overlays, ...hills.foliage, ...(townTrees?.foliage ?? []), ...grass.overlays, ...storefronts.overlays, ...buildings.overlays, ...beachfront.overlays, ...ramps.overlays, ...garages.overlays, ...planting.foliage, ...lamps.overlays, ...rails.overlays, ...streets.overlays, ...coastLife.overlays, ...latigo.overlays, ...fallenLogs.overlays, ...beachSigns.overlays, ...trashBarrels.overlays, ...redCurbs.overlays, ...grocery.overlays],
    rainColour: OPEN_WORLD_LOOK.rainColour,
    rainAmount: 1,
    rainDensity: 1,
    terrain: FLAT_TERRAIN,
    update(view) {
      views.restore();
      roads.resetRibbons();
      ranges.update(view.x, view.z);
      wear.update(view.x, view.z);
      hills.update(view.x, view.z, view.treeDetailMetres, lightingDay, view.hillOakMetres, elapsed);
      townTrees?.update(view.x, view.z, view.treeDetailMetres, lightingDay, undefined, elapsed);
      palms.update(view.x, view.z, elapsed);
      residences.update(view.x, view.z);
      shrubs.update(view.x, view.z, elapsed, view.grassDensity ?? 1);
      planters.update(view.x, view.z, elapsed);
      surfRacks.update(view.x, view.z);
      beachProps.update(view.x, view.z);
      delineators.update();
      streetRealism.update(elapsed, view.x, view.z);
      grass.update(view.x, view.z, elapsed, view.grassDensity ?? 1, atmosphere, view.viewportHeight);
      rails.lines.setViewport(view.viewportWidth, view.viewportHeight);
      const detailReach = view.townDetailMetres ?? 120;
      gutters.update(elapsed, view.x, view.z, atmosphere.rain, roads.road.retained.value);
      hospitals.update(view.x, view.z, elapsed);
      interiors.update(view.x, view.z, view.y ?? 0, elapsed);
      buildings.update(view.x, view.z, detailReach, lightingDay, elapsed, atmosphere.clouds);
      planting.update(view.x, view.z, detailReach);
      streets.detail(view.x, view.z, detailReach);
      storefronts.update(view.x, view.z, detailReach, elapsed);
      beachfront.update();
      fallenLogs.update();
      hydrants.update();
      looseModels.update();
      beachSigns.update();
      trashBarrels.update();
      latigo.update(view.x, view.z, detailReach);
      grocery.update(view.x, view.z, elapsed, lightingDay);
      coastLife.update(view.x, view.z, elapsed, view.treeDetailMetres, lightingDay, atmosphere.rain, view.viewportWidth, view.viewportHeight);
      return streets.shelter(view.x, view.z);
    },
    dispose() {
      views.dispose(); neon.dispose(); disposeNeonBounce(); roads.resetRibbons(); gutters.dispose();
      grass.dispose(); coastLife.dispose(); shrubs.dispose(); planters.dispose(); surfRacks.dispose(); beachProps.dispose(); interiors.dispose();
    },
  };
  return {
    venue, world, activity,
    visitorKeyOffset: coastPeople.maxVisitors + latigo.maxVisitors,
    setParkedCarFilter: (predicate) => residences.setParkedCarFilter(predicate),
    refreshParkedCars: (x, z) => residences.refreshParkedCars(x, z),
    storefrontRainRoofs: storefronts.rainRoofs,
    storefrontShelter: storefronts.shelter,
    shelter: (x, y, z) => Math.max(streets.shelter(x, z), storefronts.shelter(x, y, z), interiors.shelter(x, y, z)),
    breakFacadeGlass: (shot) => buildings.breakFacadeGlass(shot, elapsed),
    shatterInteriorGlass: (x, y, z, yaw, width, height, nx, nz) => interiors.spawnGlassShatter(x, y, z, yaw, width, height, nx, nz),
    visitors(x, z, seconds, detail, offer) {
      coastPeople.visit(x, z, seconds, detail, lightingDay, atmosphere.rain, offer);
      latigo.visit(x, z, seconds, detail, offer, coastPeople.maxVisitors);
    },
    daylight: () => lightingDay,
    gullCall: (seconds, x, z, rightX, rightZ) => coastLife.gullCall(seconds, x, z, rightX, rightZ, atmosphere.rain),
    weather(seconds, forcedRain, sunset = 0, night = 0, minuteOfDay?: number, isWeekday = true) {
      elapsed = seconds;
      townWeather(seconds, atmosphere, minuteOfDay);
      if (minuteOfDay === undefined) atmosphere.day *= 1 - Math.max(0, Math.min(1, night));
      if (forcedRain !== null) {
        atmosphere.rain = forcedRain;
        atmosphere.clouds = forcedRain > 0 ? 0.94 : Math.min(atmosphere.clouds, 0.43);
      }
      const sunsetMix = Math.max(0, Math.min(1, sunset));
      lightingDay = atmosphere.day * (1 - sunsetMix * (minuteOfDay !== undefined ? 0.35 : 0.66));
      activity.setStrolling(strollingWeather(lightingDay, atmosphere.rain));
      sky.setTownWeather(atmosphere, sunsetMix);
      streets.update(seconds);
      lamps.update(lightingDay, seconds, atmosphere.rain);
      garages.setLight(lightingDay);
      const glow = minuteOfDay !== undefined ? windowOccupancyGlow(minuteOfDay, isWeekday).residential : 1;
      residences.setLight(1 - (1 - lightingDay) * glow);
      const effectiveNight = minuteOfDay !== undefined ? Math.max(0, Math.min(1, 1 - lightingDay)) : night;
      neon.setNight(effectiveNight);
      interiors.setNight(effectiveNight);
      updateNeonBounce(effectiveNight, seconds, world.blocks, planShopStreet(world).units);
      return atmosphere.rain;
    },
  };
}

export function buildOpenWorldVenue(info: VenueInfo, stage: Stage, initiallyActive = true, townTreeAssets: TownTreeAssets | null = null): OpenWorldVenue {
  const world = buildWorld(MALIBU);
  bakeStreetLight(world.blocks, planShopStreet(world));
  const crossings = townCrossings(world);
  const sky = createNightSky(stage.scene, stage.renderer, initiallyActive, 'town');
  const roads = buildRoads(world, stage.reflection, crossings);
  const wear = buildPavementWear(world.pavement, roads.road.wetness);
  const planting = buildTownPlanting(world);
  const latigo = buildLatigoFrontage(world);
  const treeSpots = world.scenery.trees;
  const townTrees = townTreeAssets ? buildTownTrees(treeSpots, townTreeAssets) : null;
  const palms = buildTownPalms(world);
  const shrubs = buildCoastalShrubs(world);
  const planters = buildCoastalProps(world);
  const surfRacks = buildMalibuSurfRacks(world);
  const beachProps = buildMalibuBeachProps(world);
  const hills = buildHills(world, townTrees ? [] : treeSpots, townTreeAssets);
  const grass = buildLushGrass(world);
  const ramps = buildRamps(world);
  const garages = buildGarages(world);
  const rails = buildRails(world);
  const buildings = buildTownBuildings(world);
  const storefronts = buildStorefronts(world.storefronts);
  const ground = buildGround(world);
  const beachfront = buildBeachfront(world, ground.sandHeight);
  const streets = buildTownStreets(world, crossings, townBridge(world));
  const lamps = buildLamps(world);
  const hydrants = buildHydrants(world);
  const coastPeople = buildCoastalPeople(world, [...buildings.balconies, ...storefronts.balconies]);
  const coastLife = buildCoastalLife(world, OPEN_WORLD_LOOK.seaLevel, coastPeople.towels);
  const activity = buildTownActivity(world, crossings, (object) => stage.compile(object), coastPeople.maxVisitors + latigo.maxVisitors, { ambientSedans: false });
  return assembleOpenWorldVenue(stage, {
    info, world, sky, roads, wear, planting, latigo, townTrees, hills, grass, ramps, garages, rails,
    buildings, storefronts, ground, beachfront, streets, lamps, hydrants, coastPeople, coastLife, activity,
    ranges: buildDistantRanges(sky.dome),
    fallenLogs: buildFallenLogs(world),
    grocery: buildGrocery(world),
    looseModels: buildLooseModels(world),
    beachSigns: buildBeachSigns(world),
    trashBarrels: buildTrashBarrels(world, ground.sandHeight),
    redCurbs: buildRedCurbs(world, crossings),
    roadShoulders: buildRoadShoulders(world),
    hillOutcrops: buildHillOutcrops(world),
    delineators: buildDelineators(world),
    streetPropsGroup: sceneryModels(streetProps(world), false, undefined, receiveBuildingSun),
    palms,
    shrubs,
    planters,
    surfRacks,
    beachProps,
    streetRealism: buildStreetRealism(world),
  });
}
