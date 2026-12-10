import * as THREE from 'three';
import { receiveBuildingSun } from '../../render/building-sun.ts';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FLAT_TERRAIN } from '../../../sim/body.ts';
import type { Track } from '../../../sim/track.ts';
import { MALIBU } from '../../../sim/world/malibu.ts';
import type { BuildingSolid } from '../../../sim/world/storefront.ts';
import { onAnyRoad, ROADS, roadIndexAt, roadSample, type Road } from '../../../sim/world/roads.ts';
import { townBridge, townCrossings, STREET_CROSSING, TOWN, type Crossing } from '../../../sim/world/town.ts';
import { TOWN_LAMPS } from '../../../sim/world/town-fixtures.ts';
import { townWeather, type TownWeather } from '../../../sim/world/town-weather.ts';
import { beachHeightAt, buildWorld, sandStartAt, shoreAt, type World } from '../../../sim/world/world.ts';
import { createNightSky } from '../../render/night-sky.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import type { Stage } from '../../render/stage.ts';
import { buildStreetLamps, type StreetLamps } from '../coast/lamps.ts';
import { type LineSegment, type ThinLines, thinLines } from '../coast/thin-line.ts';
import { OCEAN, oceanSurface, oceanWash } from '../ocean.ts';
import { seededRandom } from '../random.ts';
import { createRoadSurface, ROAD, roadPaint } from '../road-material.ts';
import { surfaceMaps, surfaceUrl, tiledTexture } from '../surfaces.ts';
import { forestOf, type Forest, type TreeSpot } from '../trees.ts';
import type { Venue, VenueInfo } from '../venue.ts';
import { buildCoastalLife, type GullCall } from './coastal-life.ts';
import { buildCoastalPeople, type CoastalVisitor } from './coastal-people.ts';
import { buildBeachfront } from './beachfront.ts';
import { BEACH_SAND, BEACH_SAND_COMMON, SAND_ROUGHNESS_FRAGMENT, TRAMPLED_NORMAL_FRAGMENT, trampledSandUniforms } from './beach-sand.ts';
import { buildKelpWrack } from './kelp-wrack.ts';
import { hillTerrainMaterial, planarHillUvs } from './hill-terrain.ts';
import { buildRoadMarkers, planRoadMarkers, type RoadMarker } from './road-markers.ts';
import { buildRoadShoulders } from './road-shoulders.ts';
import { buildTownActivity, type TownActivity } from './town-activity.ts';
import type { FacadeShot } from './facade-glass-hit.ts';
import { buildStorefronts } from './storefronts.ts';
import { buildLatigoFrontage } from './latigo-frontage.ts';
import { buildGarages } from './town-garages.ts';
import { buildTownBuildings } from './town-buildings.ts';
import { buildDistantRanges } from './distant-ranges.ts';
import { buildDelineators } from './delineators.ts';
import { buildFallenLogs } from './fallen-logs.ts';
import { buildHillOutcrops } from './hill-outcrops.ts';
import { buildBeachSigns } from './beach-signs.ts';
import { buildTrashBarrels } from './trash-barrels.ts';
import { buildLushGrass, moundGeometry, moundSurfaceHeight } from './lush-grass.ts';
import { sidewalkTraces } from './sidewalk-traces.ts';
import { garageApron, STREET_EDGE, streetConcrete, streetGaps, streetPavement } from './town-curbs.ts';
import { buildTownTrees, STREET_TREES, type TownTreeAssets } from './town-trees.ts';
import { inPark } from '../../../sim/world/town-planting.ts';
import { buildTownPlanting } from './town-planting.ts';
import { buildPavementWear } from './town-pavement.ts';
import { sceneryModels } from '../scenery-models.ts';
import { buildHydrants, streetProps } from './street-props.ts';
import { buildRedCurbs } from './red-curbs.ts';
import { buildTownStreets } from './town-streets.ts';

export const OPEN_WORLD_LOOK = {
  rainColour: [0.5, 0.58, 0.75],
  roadLift: { highway: 0, canyon: 0.002, street: 0.004, pier: 0.006 },
  laneMetres: 3.6,
  shoulderMetres: 7,
  lineLift: 0.012,
  lineWidth: 0.16,
  lineInset: 0.35,
  dashMetres: 6,
  sidewalkMetres: TOWN.sidewalkWidth,
  centreYellow: 0xe0b548,
  whiteLine: 0xdcded8,
  crossingGap: 3.1,
  grassSize: 5200,
  sandColour: 0xe2d5be,
  sandTileMetres: 7.2,
  sandStepMetres: 6,
  dryBeachRows: 13,
  sandBeyondShore: 70,
  sandDepth: 1.4,
  washReach: 21,
  washLift: 0.016,
  washArcTile: 9,
  seaLevel: -0.32,
  seaSize: 9000,
  pierTint: 0x7b634d,
  pilingEveryMetres: 12,
  pilingDepth: 6,
  pilingMetres: 0.5,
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

interface Strip {
  readonly lateral: number;
  readonly y: number;
  readonly u: number;
}

function roadStrip(road: Road, a: Strip, b: Strip, vScale: number, include: (s: number) => boolean = () => true): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  const count = road.samples.length + (road.closed ? 1 : 0);
  for (let i = 0; i < count; i++) {
    const sample = roadSample(road, i);
    const s = i * road.spacing;
    for (const edge of [a, b]) {
      positions.push(sample.x + sample.nx * edge.lateral, edge.y, sample.z + sample.nz * edge.lateral);
      uvs.push(edge.u, s * vScale);
    }
    if (i === count - 1 || !include(s)) continue;
    const k = i * 2;
    if (b.lateral >= a.lateral) indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    else indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

const roadTrack = (road: Road): Track => ({ samples: road.samples, length: road.length, spacing: road.spacing, halfWidth: road.halfWidth, kerbWidth: ROADS.kerbWidth, wallOffset: road.halfWidth + OPEN_WORLD_LOOK.sidewalkMetres });

function buildRoads(world: World, stage: Stage, crossings: readonly Crossing[]): { group: THREE.Group; overlays: THREE.Object3D[]; road: ReturnType<typeof createRoadSurface> } {
  const look = OPEN_WORLD_LOOK;
  const group = new THREE.Group();
  const overlays: THREE.Object3D[] = [];
  const surface = createRoadSurface(stage.reflection, look.laneMetres, look.shoulderMetres, 1, true);
  const asphalt: THREE.BufferGeometry[] = [], deck: THREE.BufferGeometry[] = [], paint: THREE.BufferGeometry[] = [], walks: THREE.BufferGeometry[] = [];
  const streetWalks: THREE.BufferGeometry[] = [];
  const curbs: THREE.BufferGeometry[] = [], yellow: THREE.BufferGeometry[] = [];
  const markers: RoadMarker[] = [];
  for (const road of world.roads) {
    const hw = road.halfWidth, y = look.roadLift[road.kind];
    const body = roadStrip(road, { lateral: -hw, y, u: -hw / ROAD.tileMetres }, { lateral: hw, y, u: hw / ROAD.tileMetres }, 1 / ROAD.tileMetres);
    if (road.kind === 'pier') {
      deck.push(body);
      continue;
    }
    const vertices = body.getAttribute('position').count;
    const profile = new Float32Array(vertices * 2);
    for (let i = 0; i < vertices; i++) {
      profile[i * 2] = hw * TOWN.loopLateral;
      profile[i * 2 + 1] = hw - look.lineInset;
    }
    body.setAttribute('aRoadProfile', new THREE.BufferAttribute(profile, 2));
    asphalt.push(body);
    const line = y + look.lineLift, inner = hw - look.lineInset - look.lineWidth;
    const nearby = crossings.filter((crossing) => crossing.road === road);
    const gaps = streetGaps(world, road, crossings);
    const breaks = gaps.junctions;
    const crossingCuts = nearby.map((crossing) => [crossing.s, look.crossingGap] as const);
    const paintGaps = [...breaks, ...crossingCuts];
    const onSegment = (s: number, gaps: readonly (readonly [number, number])[]): boolean => !gaps.some(([at, span]) => {
      const difference = Math.abs(at - s);
      return (road.closed ? Math.min(difference, road.length - difference) : difference) < span;
    });
    for (const side of [1, -1]) paint.push(roadStrip(road, { lateral: side * inner, y: line, u: 0 }, { lateral: side * (inner + look.lineWidth), y: line, u: 1 }, 1, (s) => onSegment(s, paintGaps)));
    if (road.kind === 'highway' || road.kind === 'canyon') {
      for (const side of [-1, 1]) yellow.push(roadStrip(road, { lateral: side * 0.15, y: line, u: 0 }, { lateral: side * (0.15 + look.lineWidth), y: line, u: 1 }, 1, (s) => onSegment(s, paintGaps)));
      markers.push(...planRoadMarkers(road, line, (s) => onSegment(s, paintGaps)));
    } else paint.push(roadStrip(road, { lateral: -look.lineWidth / 2, y: line, u: 0 }, { lateral: look.lineWidth / 2, y: line, u: 1 }, 1, (s) => onSegment(s, paintGaps) && Math.floor(s / look.dashMetres) % 3 === 0));
    const drives = gaps.drives;
    walks.push(...drives.map(({ garage, at, side }) => garageApron(garage, road, at, side)));
    if (road.kind !== 'street') continue;
    const curbCrossings = gaps.crossings;
    for (const side of [1, -1]) {
      const myDrives = drives.filter((drive) => drive.side === side);
      const driveCuts = myDrives.map(({ at }) => [at, STREET_EDGE.driveHalfWidth] as const);
      const edge = streetPavement(road, side, y, breaks, curbCrossings, driveCuts);
      walks.push(edge.walk);
      streetWalks.push(edge.walk);
      curbs.push(edge.curb);
    }
  }
  const roads = new THREE.Mesh(mergeGeometries(asphalt), surface.material);
  roads.receiveShadow = true;
  roads.layers.set(UNREFLECTED_LAYER);
  const lines = new THREE.Mesh(mergeGeometries(paint), roadPaint(look.whiteLine, 0.62));
  lines.receiveShadow = true;
  overlays.push(lines);
  const yellowLines = new THREE.Mesh(mergeGeometries(yellow), roadPaint(look.centreYellow, 0.66));
  yellowLines.receiveShadow = true;
  overlays.push(yellowLines);
  const sidewalks = new THREE.Mesh(mergeGeometries(walks), streetConcrete(false, surface.wetness));
  sidewalks.name = 'Malibu sidewalks and garage aprons';
  sidewalks.receiveShadow = true;
  const wood = new THREE.MeshStandardMaterial({ map: tiledTexture(surfaceUrl('bark', 'diff'), true, 1, 1), normalMap: tiledTexture(surfaceUrl('bark', 'nor_gl'), false, 1, 1), color: look.pierTint, roughness: 0.9 });
  const pierDeck = new THREE.Mesh(mergeGeometries(deck), wood);
  pierDeck.receiveShadow = true;
  const curbFaces = new THREE.Mesh(mergeGeometries(curbs), streetConcrete(true, surface.wetness));
  curbFaces.name = 'Malibu rolled concrete curbs';
  curbFaces.receiveShadow = true;
  const traces = sidewalkTraces(streetWalks);
  overlays.push(traces);
  group.add(roads, lines, yellowLines, sidewalks, curbFaces, pierDeck, traces, buildRoadMarkers(markers));
  const pier = world.roads.find((road) => road.kind === 'pier');
  if (pier) {
    const pilings: THREE.BufferGeometry[] = [];
    for (let s = 0; s < pier.length; s += look.pilingEveryMetres) {
      const sample = roadSample(pier, Math.round(s / pier.spacing));
      if (sample.z < shoreAt(world.map, sample.x) - 10) continue;
      for (const side of [1, -1]) {
        const lateral = side * (pier.halfWidth - 0.4);
        pilings.push(new THREE.CylinderGeometry(look.pilingMetres / 2, look.pilingMetres / 2, look.pilingDepth, 10).translate(sample.x + sample.nx * lateral, -look.pilingDepth / 2, sample.z + sample.nz * lateral));
      }
    }
    if (pilings.length > 0) {
      const piling = new THREE.Mesh(mergeGeometries(pilings), wood);
      piling.layers.set(UNREFLECTED_LAYER);
      group.add(piling);
    }
  }
  return { group, overlays, road: surface };
}

function buildGround(world: World): { group: THREE.Group; overlays: readonly THREE.Object3D[] } {
  const look = OPEN_WORLD_LOOK;
  const group = new THREE.Group();
  const { minX, maxX } = world.map.bounds;
  const grassMaterial = hillTerrainMaterial();
  const field: number[] = [], fieldUvs: number[] = [], fieldIndices: number[] = [];
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [], sandDampness: number[] = [];
  const washPositions: number[] = [], washUvs: number[] = [], washIndices: number[] = [];
  const reach = 600;
  let columns = 0, nearestShore = Infinity;
  for (let x = minX - reach; x <= maxX + reach; x += look.sandStepMetres) {
    const verge = sandStartAt(world, Math.min(Math.max(x, minX), maxX));
    const shore = shoreAt(world.map, x);
    const from = Math.min(verge - 4, shore - 12);
    nearestShore = Math.min(nearestShore, shore);
    const inland = -look.grassSize / 2;
    field.push(x, -0.03, inland, x, -0.03, from + 2);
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
    const washY = look.seaLevel + look.washLift;
    for (let row = 0; row < OCEAN.washRows; row++) {
      const t = row / (OCEAN.washRows - 1);
      washPositions.push(x, washY, shore + look.washReach * t);
      washUvs.push(t, x / look.washArcTile);
    }
    columns++;
  }
  for (let c = 0; c < columns - 1; c++) {
    const i = c * 2;
    for (let row = 0; row < OCEAN.washRows - 1; row++) {
      const j = c * OCEAN.washRows + row;
      washIndices.push(j, j + 1, j + OCEAN.washRows, j + 1, j + OCEAN.washRows + 1, j + OCEAN.washRows);
    }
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
  planarHillUvs(grassGeometry);
  grassGeometry.computeVertexNormals();
  const grass = new THREE.Mesh(grassGeometry, grassMaterial);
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
  const sand = new THREE.Mesh(sandGeometry, sandMaterial);
  sand.receiveShadow = true;
  sand.layers.set(UNREFLECTED_LAYER);
  const washGeometry = new THREE.BufferGeometry();
  washGeometry.setAttribute('position', new THREE.Float32BufferAttribute(washPositions, 3));
  washGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(washUvs, 2));
  washGeometry.setIndex(washIndices);
  washGeometry.computeVertexNormals();
  const wash = oceanWash(washGeometry);
  const sea = oceanSurface(look.seaSize, look.seaLevel, nearestShore + look.seaSize / 2 - 20);
  const kelp = buildKelpWrack(world);
  group.add(grass, sand, sea, wash, kelp);
  return { group, overlays: [wash, kelp] };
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
  update(x: number, z: number, detail: number, day: number, reach: number): void;
}

function hillTrees(world: World, spots: readonly TreeSpot[], townTrees: readonly TreeSpot[], assets: TownTreeAssets | null): HillTrees {
  if (assets) return buildTownTrees(hillOakSpots(spots, world.map.seed), assets);
  const forest = forestOf([...spots, ...townTrees], 61);
  return { group: forest.group, foliage: forest.foliage, update: (x, z, detail) => forest.update(x, z, detail) };
}

function buildHills(world: World, townTrees: readonly TreeSpot[], assets: TownTreeAssets | null): HillTrees {
  const look = OPEN_WORLD_LOOK;
  const random = seededRandom(world.map.seed + 3);
  const group = new THREE.Group();
  const pieces: THREE.BufferGeometry[] = [], sandDunes: THREE.BufferGeometry[] = [];
  const spots: TreeSpot[] = [];
  const foreground = world.mounds.map((mound) => {
    const planted = mound.z < sandStartAt(world, mound.x) ? look.treesPerGardenMound : 0;
    return { ...mound, trees: mound.height <= look.gardenMoundMaxHeight ? planted : look.treesPerMound };
  });
  const mounds = [...foreground, ...backdropHills(world)];
  for (const [index, mound] of mounds.entries()) {
    const dome = moundGeometry(mound, index < foreground.length ? 1 : look.backdropDetail);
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
  const hillMaterial = hillTerrainMaterial();
  const hills = new THREE.Mesh(mergeGeometries(pieces), hillMaterial);
  hills.receiveShadow = true;
  hills.castShadow = true;
  const forest = hillTrees(world, spots, townTrees, assets);
  group.add(hills, forest.group);
  if (sandDunes.length) {
    const sandRises = new THREE.Mesh(mergeGeometries(sandDunes), new THREE.MeshPhysicalMaterial({
      ...surfaceMaps('beach_sand', 1.5, 1.5), color: look.sandColour, roughness: 1,
      specularIntensity: BEACH_SAND.specularIntensity,
    }));
    sandRises.receiveShadow = true;
    sandRises.layers.set(UNREFLECTED_LAYER);
    group.add(sandRises);
  }
  return { group, foliage: forest.foliage, update: forest.update };
}

export function railRuns(world: World): (readonly [number, number, number, number])[] {
  const { minX, maxX, minZ } = world.map.bounds;
  const westShore = shoreAt(world.map, minX) - OPEN_WORLD_LOOK.backdropShoreGap * 0.5;
  const eastShore = shoreAt(world.map, maxX) - OPEN_WORLD_LOOK.backdropShoreGap * 0.5;
  return [[minX, minZ, maxX, minZ], [minX, minZ, minX, westShore], [maxX, minZ, maxX, eastShore]];
}

function buildRails(world: World): { group: THREE.Group; overlays: THREE.Object3D[]; lines: ThinLines } {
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

function buildRamps(world: World): { group: THREE.Group; overlays: THREE.Object3D[] } {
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
    const guides = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({
        color: new THREE.Color().setRGB(...look.rampGuideColour),
        side: THREE.DoubleSide,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    group.add(guides);
    overlays.push(guides);
  }
  return { group, overlays };
}

export { lampClearsCrossings } from '../../../sim/world/town-fixtures.ts';

function buildLamps(world: World): { group: THREE.Group; overlays: THREE.Object3D[]; update(day: number, seconds: number, rain: number): void } {
  const group = new THREE.Group();
  const overlays: THREE.Object3D[] = [];
  const wiring: StreetLamps[] = [];
  const locations = new Map<World['lampPosts'][number], { lamps: StreetLamps; index: number }>();
  for (const row of world.lampRows) {
    const lamps = buildStreetLamps(roadTrack(row.road), row.lamps, row.lamps.map((lamp) => lamp.profile), TOWN.curbHeight);
    group.add(lamps.group);
    overlays.push(...lamps.overlays);
    wiring.push(lamps);
    row.lamps.forEach((lamp, index) => locations.set(lamp, { lamps, index }));
  }
  return {
    group, overlays,
    update(day, seconds, rain) {
      const night = 1 - day;
      for (const [lamp, fall] of world.lampFalls) {
        const location = locations.get(lamp);
        if (location) location.lamps.setFall(location.index, fall);
      }
      for (const lamps of wiring) lamps.setOutput(night, seconds, rain);
    },
  };
}

export interface OpenWorldVenue {
  readonly venue: Venue;
  readonly world: World;
  readonly activity: TownActivity;
  readonly storefrontRainRoofs: readonly BuildingSolid[];
  storefrontShelter(x: number, y: number, z: number): number;
  breakFacadeGlass(shot: FacadeShot): { x: number; y: number; z: number } | null;
  weather(seconds: number, forcedRain: number | null): number;
  daylight(): number;
  visitors(x: number, z: number, seconds: number, detail: number, offer: CoastalVisitor): void;
  gullCall(seconds: number, x: number, z: number, rightX: number, rightZ: number): GullCall | null;
}

export function buildOpenWorldVenue(info: VenueInfo, stage: Stage, initiallyActive = true, townTreeAssets: TownTreeAssets | null = null): OpenWorldVenue {
  const world = buildWorld(MALIBU);
  const crossings = townCrossings(world);
  const sky = createNightSky(stage.scene, stage.renderer, initiallyActive, 'town');
  const roads = buildRoads(world, stage, crossings);
  const wear = buildPavementWear(world.pavement, roads.road.wetness);
  const planting = buildTownPlanting(world);
  const latigo = buildLatigoFrontage(world);
  const treeSpots = world.scenery.trees;
  const townTrees = townTreeAssets ? buildTownTrees(treeSpots, townTreeAssets) : null;
  const hills = buildHills(world, townTrees ? [] : treeSpots, townTreeAssets);
  const grass = buildLushGrass(world);
  const ramps = buildRamps(world);
  const garages = buildGarages(world);
  const rails = buildRails(world);
  const buildings = buildTownBuildings(world);
  const storefronts = buildStorefronts(world.storefronts);
  const beachfront = buildBeachfront(world);
  const streets = buildTownStreets(crossings, townBridge(world), world.loop);
  const lamps = buildLamps(world);
  const hydrants = buildHydrants(world);
  const coastPeople = buildCoastalPeople(world, [...buildings.balconies, ...storefronts.balconies]);
  const coastLife = buildCoastalLife(world, OPEN_WORLD_LOOK.seaLevel, coastPeople.towels);
  const activity = buildTownActivity(world, crossings, (object) => stage.hideFromAo(object), (object) => stage.compile(object), coastPeople.maxVisitors + latigo.maxVisitors);
  const group = new THREE.Group();
  const ground = buildGround(world);
  const ranges = buildDistantRanges();
  const fallenLogs = buildFallenLogs(world);
  group.add(ground.group, roads.group, wear.group, hills.group, grass.group, buildings.group, storefronts.group, beachfront.group, ramps.group, garages.group, planting.group, lamps.group, rails.group, streets.group, activity.group, coastLife.group, latigo.group);
  group.add(sceneryModels(streetProps(world), false, undefined, receiveBuildingSun), hydrants.group, buildRoadShoulders(world), ranges.group);
  group.add(fallenLogs.group);
  group.add(buildHillOutcrops(world));
  const beachSigns = buildBeachSigns(world);
  group.add(beachSigns.group);
  const trashBarrels = buildTrashBarrels(world);
  group.add(trashBarrels.group);
  group.add(buildDelineators(world));
  const redCurbs = buildRedCurbs(world, crossings);
  group.add(redCurbs.group);
  if (townTrees) group.add(townTrees.group);
  for (const receiver of [ground.group, roads.group, hills.group, buildings.group, storefronts.group, beachfront.group, garages.group, latigo.group]) {
    receiveBuildingSun(receiver);
  }
  const atmosphere: TownWeather = townWeather(0);
  let elapsed = 0;
  const venue: Venue = {
    info,
    track: world.loopTrack,
    sky,
    road: roads.road,
    group,
    overlays: [...ground.overlays, ...roads.overlays, ...wear.overlays, ...hills.foliage, ...(townTrees?.foliage ?? []), ...grass.overlays, ...storefronts.overlays, ...buildings.overlays, ...beachfront.overlays, ...ramps.overlays, ...garages.overlays, ...planting.foliage, ...lamps.overlays, ...rails.overlays, ...streets.overlays, ...coastLife.overlays, ...latigo.overlays, ...fallenLogs.overlays, ...beachSigns.overlays, ...trashBarrels.overlays, ...redCurbs.overlays],
    rainColour: OPEN_WORLD_LOOK.rainColour,
    rainAmount: 1,
    rainDensity: 1,
    terrain: FLAT_TERRAIN,
    update(view) {
      ranges.update(view.x, view.z);
      wear.update(view.x, view.z);
      hills.update(view.x, view.z, view.treeDetailMetres, atmosphere.day, view.hillOakMetres);
      townTrees?.update(view.x, view.z, view.treeDetailMetres, atmosphere.day);
      grass.update(view.x, view.z, elapsed, view.grassDensity ?? 1, atmosphere, view.viewportHeight);
      rails.lines.setViewport(view.viewportWidth, view.viewportHeight);
      const detailReach = view.townDetailMetres ?? 120;
      buildings.update(view.x, view.z, detailReach, atmosphere.day, elapsed, atmosphere.clouds);
      planting.update(view.x, view.z, detailReach);
      streets.detail(view.x, view.z, detailReach);
      storefronts.update(view.x, view.z, detailReach, elapsed);
      beachfront.update();
      hydrants.update();
      beachSigns.update();
      trashBarrels.update();
      latigo.update(view.x, view.z, detailReach);
      coastLife.update(view.x, view.z, elapsed, view.treeDetailMetres, atmosphere.day, atmosphere.rain, view.viewportWidth, view.viewportHeight);
      return streets.shelter(view.x, view.z);
    },
    dispose() {
      grass.dispose();
      coastLife.dispose();
    },
  };
  return {
    venue, world, activity,
    storefrontRainRoofs: storefronts.rainRoofs,
    storefrontShelter: storefronts.shelter,
    breakFacadeGlass: (shot) => buildings.breakFacadeGlass(shot, elapsed),
    visitors(x, z, seconds, detail, offer) {
      coastPeople.visit(x, z, seconds, detail, atmosphere.day, atmosphere.rain, offer);
      latigo.visit(x, z, seconds, detail, offer, coastPeople.maxVisitors);
    },
    daylight() {
      return atmosphere.day;
    },
    gullCall(seconds, x, z, rightX, rightZ) {
      return coastLife.gullCall(seconds, x, z, rightX, rightZ, atmosphere.rain);
    },
    weather(seconds, forcedRain) {
      elapsed = seconds;
      townWeather(seconds, atmosphere);
      if (forcedRain !== null) {
        atmosphere.rain = forcedRain;
        atmosphere.clouds = forcedRain > 0 ? 0.94 : Math.min(atmosphere.clouds, 0.43);
      }
      sky.setTownWeather(atmosphere);
      streets.update(seconds);
      lamps.update(atmosphere.day, seconds, atmosphere.rain);
      garages.setLight(atmosphere.day);
      return atmosphere.rain;
    },
  };
}
