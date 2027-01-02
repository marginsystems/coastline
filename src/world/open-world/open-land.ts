import * as THREE from 'three';
import { releaseAfterUpload } from '../../render/texture-release.ts';
import { hillsHeightAt } from '../../../sim/world/mound-height.ts';
import { onAnyRoad } from '../../../sim/world/roads.ts';
import type { Bounds } from '../../../sim/world/neighborhoods.ts';
import { inPark, inRampApproach } from '../../../sim/world/town-planting.ts';
import { sandStartAt, type World } from '../../../sim/world/world.ts';
import { between, seededRandom } from '../random.ts';
import { HILL_BRUSH, shrubTint, type BrushShrub } from './hill-brush.ts';
import { patchNoise } from './patch-noise.ts';

export const OPEN_LAND = {
  cell: 8, reach: 640, fence: 6,
  wild: [16, 52],
  stem: 1.19, stemClump: [0.42, 0.74],
  latigo: { start: 370, inland: 489, centre: 72, width: 172, end: 327 },
  coast: { west: [495, 607], east: [745, 867], foot: [389, 466], rim: [509, 547], sun: 0.81 },
  luminance: [0.28, 0.62, 0.1], tuftMiddle: 0.15,
  bend: [61, 24],
  broad: [[92, 0.5], [33, 0.32], [8.5, 0.18]], broadTuft: 0.55,
  green: [0.42, 0.64], aridGreen: 0.75,
  bare: [[49, 0.62], [7, 0.38]], bareEdge: [0.56, 0.76], bareTuft: 0.8, bareShare: 0.8,
  hay: [3.3, 2.36, 0.98], olive: [1.86, 1.72, 0.66], dust: [1.95, 1.38, 0.78], litter: [1.02, 0.86, 0.42], litterShare: 0.6,
  brush: {
    seed: 7703, spacing: 4.1, jitter: 0.95,
    patch: [74, 0.62], clump: [17, 0.38], edge: [0.56, 0.7], leastWild: 0.75, stray: 0.012, strayScale: 0.55,
    radius: [0.7, 2.5], small: 1.5, tall: [0.5, 0.82],
    roadMargin: 5, sandMargin: 10, moundRise: 0.05,
  },
} as const;

export interface OpenLand {
  readonly minX: number;
  readonly minZ: number;
  readonly columns: number;
  readonly rows: number;
  readonly wild: Float32Array;
}

const smooth = (low: number, high: number, value: number): number => THREE.MathUtils.smoothstep(value, low, high);

function settledPlots(world: World): readonly Bounds[] {
  return [...world.blocks, ...world.houseLots.map((lot) => lot.yard)];
}

export function surveyOpenLand(world: World): OpenLand {
  const { cell, reach, fence, wild: edge } = OPEN_LAND, { bounds } = world.map;
  const minX = bounds.minX - reach, minZ = bounds.minZ - reach;
  const columns = Math.ceil((bounds.maxX + reach - minX) / cell), rows = Math.ceil((bounds.maxZ + reach - minZ) / cell);
  const away = new Float32Array(columns * rows).fill(Infinity);
  for (const plot of settledPlots(world)) {
    const from = Math.floor((plot.minX - fence - minX) / cell), to = Math.ceil((plot.maxX + fence - minX) / cell);
    const top = Math.floor((plot.minZ - fence - minZ) / cell), bottom = Math.ceil((plot.maxZ + fence - minZ) / cell);
    for (let j = Math.max(0, top); j < Math.min(rows, bottom); j++) away.fill(0, j * columns + Math.max(0, from), j * columns + Math.min(columns, to));
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    if (inPark(world, minX + (i + 0.5) * cell, minZ + (j + 0.5) * cell, -fence)) away[j * columns + i] = 0;
  }
  const at = (i: number, j: number): number => i < 0 || j < 0 || i >= columns || j >= rows ? Infinity : away[j * columns + i] ?? Infinity;
  const relax = (i: number, j: number, side: 1 | -1): void => {
    away[j * columns + i] = Math.min(at(i, j), at(i - side, j) + 1, at(i, j - side) + 1, at(i - side, j - side) + Math.SQRT2, at(i + side, j - side) + Math.SQRT2);
  };
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) relax(i, j, 1);
  for (let j = rows - 1; j >= 0; j--) for (let i = columns - 1; i >= 0; i--) relax(i, j, -1);
  return { minX, minZ, columns, rows, wild: away.map((steps) => smooth(...edge, steps * cell)) };
}

export function wildnessAt(land: OpenLand, x: number, z: number): number {
  const u = (x - land.minX) / OPEN_LAND.cell - 0.5, v = (z - land.minZ) / OPEN_LAND.cell - 0.5, i = Math.floor(u), j = Math.floor(v);
  const at = (a: number, b: number): number => land.wild[Math.min(land.rows - 1, Math.max(0, b)) * land.columns + Math.min(land.columns - 1, Math.max(0, a))] ?? 1;
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(at(i, j), at(i + 1, j), u - i), THREE.MathUtils.lerp(at(i, j + 1), at(i + 1, j + 1), u - i), v - j);
}

export function openStand(x: number, z: number): number {
  const { patch, clump, edge } = OPEN_LAND.brush;
  return smooth(...edge, patchNoise(x / patch[0] + 11, z / patch[0] + 5) * patch[1] + patchNoise(x / clump[0] + 71, z / clump[0] + 23) * clump[1]);
}

const surveys = new WeakMap<World, { readonly land: OpenLand; readonly map: THREE.DataTexture }>();

function surveyed(world: World): { readonly land: OpenLand; readonly map: THREE.DataTexture } {
  const known = surveys.get(world);
  if (known) return known;
  const land = surveyOpenLand(world), pixels = new Uint8Array(land.columns * land.rows * 2);
  for (let j = 0; j < land.rows; j++) for (let i = 0; i < land.columns; i++) {
    const k = j * land.columns + i, rim = i === 0 || j === 0 || i === land.columns - 1 || j === land.rows - 1;
    const wild = land.wild[k] ?? 1;
    pixels[k * 2] = Math.round(wild * 255);
    pixels[k * 2 + 1] = rim || wild === 0 ? 0 : Math.round(wild * openStand(land.minX + (i + 0.5) * OPEN_LAND.cell, land.minZ + (j + 0.5) * OPEN_LAND.cell) * 255);
  }
  const map = new THREE.DataTexture(pixels, land.columns, land.rows, THREE.RGFormat);
  map.name = 'Open land survey';
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.unpackAlignment = 1;
  map.needsUpdate = true;
  releaseAfterUpload(map);
  const survey = { land, map };
  surveys.set(world, survey);
  return survey;
}

export const openLandMap = (world: World): THREE.DataTexture => surveyed(world).map;

export function planOpenBrush(world: World): BrushShrub[] {
  const look = OPEN_LAND.brush, { land } = surveyed(world), random = seededRandom(look.seed), { bounds } = world.map, shrubs: BrushShrub[] = [];
  for (let gx = bounds.minX; gx <= bounds.maxX; gx += look.spacing) for (let gz = bounds.minZ; gz <= bounds.maxZ; gz += look.spacing) {
    const x = gx + (random() - 0.5) * look.spacing * look.jitter, z = gz + (random() - 0.5) * look.spacing * look.jitter;
    const roll = random(), size = random(), turn = random() * Math.PI * 2, tall = between(random, ...look.tall);
    const wild = wildnessAt(land, x, z);
    if (wild < look.leastWild) continue;
    const stand = openStand(x, z);
    if (roll >= Math.max(look.stray, stand) * wild) continue;
    if (z > sandStartAt(world, x) - look.sandMargin || onAnyRoad(world.index, x, z, look.roadMargin) || inRampApproach(world, x, z)) continue;
    if (hillsHeightAt(world.mounds, x, z) > look.moundRise) continue;
    const radius = (look.radius[0] + (look.radius[1] - look.radius[0]) * size ** look.small) * (look.strayScale + (1 - look.strayScale) * stand);
    shrubs.push({ x, y: -radius * HILL_BRUSH.sink, z, radius, height: radius * tall, turn, tint: shrubTint(random), tilt: [0, 0] });
  }
  return shrubs;
}

const glsl = (value: number): string => Number.isInteger(value) ? `${value}.0` : `${value}`;
const list = (values: readonly number[]): string => values.map(glsl).join(', ');
const layered = (layers: readonly (readonly [number, number])[], at: string, shift: number): string =>
  layers.map(([metres, share], i) => `landNoise(${at} / ${glsl(metres)} + ${glsl(shift + i * 17)}) * ${glsl(share)}`).join(' + ');

function landWindow(): string {
  const { latigo, coast } = OPEN_LAND;
  return `
float latigoMask(vec2 p) {
  float canyon = smoothstep(${glsl(latigo.start)}, ${glsl(latigo.inland)}, -p.x) * (1.0 - smoothstep(${glsl(latigo.width)}, ${glsl(latigo.end)}, abs(p.y + ${glsl(latigo.centre)})));
  float shore = smoothstep(${list(coast.foot)}, p.y) * (1.0 - smoothstep(${list(coast.rim)}, p.y));
  float outer = max(smoothstep(${list(coast.east)}, p.x), smoothstep(${list(coast.west)}, -p.x));
  return max(canyon, shore * outer * ${glsl(coast.sun)});
}`;
}

export const OPEN_LAND_GLSL = `
uniform sampler2D uOpenLand;
uniform vec4 uOpenLandFrame;
${landWindow()}
float landHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float landNoise(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(landHash(cell), landHash(cell + vec2(1.0, 0.0)), f.x), mix(landHash(cell + vec2(0.0, 1.0)), landHash(cell + vec2(1.0, 1.0)), f.x), f.y);
}
vec2 landSurvey(vec2 p) {
  return textureLod(uOpenLand, (p - uOpenLandFrame.xy) * uOpenLandFrame.zw, 0.0).rg;
}
float wildLand(vec2 p) {
  return max(landSurvey(p).r, latigoMask(p));
}
vec3 openSoil(vec3 base, vec2 p, float tuft) {
  vec2 survey = landSurvey(p);
  float arid = latigoMask(p), wild = max(survey.r, arid);
  if (wild == 0.0) return base;
  float rough = tuft - ${glsl(OPEN_LAND.tuftMiddle)};
  vec2 bent = p + (vec2(landNoise(p / ${glsl(OPEN_LAND.bend[0])}), landNoise(p / ${glsl(OPEN_LAND.bend[0])} + 19.0)) - 0.5) * ${glsl(OPEN_LAND.bend[1] * 2)};
  float broad = ${layered(OPEN_LAND.broad, 'bent', 3)} + rough * ${glsl(OPEN_LAND.broadTuft)};
  float green = smoothstep(${list(OPEN_LAND.green)}, broad) * mix(1.0, ${glsl(OPEN_LAND.aridGreen)}, arid);
  float bare = smoothstep(${list(OPEN_LAND.bareEdge)}, ${layered(OPEN_LAND.bare, 'bent', 41)} - rough * ${glsl(OPEN_LAND.bareTuft)}) * ${glsl(OPEN_LAND.bareShare)};
  vec3 tone = mix(mix(vec3(${list(OPEN_LAND.hay)}), vec3(${list(OPEN_LAND.olive)}), green), vec3(${list(OPEN_LAND.dust)}), bare);
  tone = mix(tone, vec3(${list(OPEN_LAND.litter)}), survey.g * ${glsl(OPEN_LAND.litterShare)});
  return mix(base, dot(base, vec3(${list(OPEN_LAND.luminance)})) * tone, wild);
}`;

export function openLandUniforms(world: World): { readonly uOpenLand: THREE.IUniform<THREE.Texture>; readonly uOpenLandFrame: THREE.IUniform<THREE.Vector4> } {
  const { land, map } = surveyed(world), { cell } = OPEN_LAND;
  return { uOpenLand: { value: map }, uOpenLandFrame: { value: new THREE.Vector4(land.minX, land.minZ, 1 / (land.columns * cell), 1 / (land.rows * cell)) } };
}
