import { terrainSpan } from './terrain-span.ts';
import { buildSantaMonica } from './santa-monica.ts';
import type { MountainSurface } from './santa-monica-data.ts';
import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../../../sim/math.ts';

export const DISTANT_RANGES = {
  segments: 1024,
  rows: 10,
  baseDrop: -30,
  faceDepth: 70,
  watershed: {
    foothillScale: 0.5, hillScale: 1, basinMetres: 1370,
    scatter: [0.53, 1.24], weathering: 0.34,
    riverBend: 1.75, branchMetres: 290, branchTurns: 1.6,
    baseSpan: 0.216, pocket: 0.17, faceWear: 0.13,
    bankSlope: 0.52, coverMetres: 0.166,
    diffuseGain: [0.74, 1.16], valleyShade: 0.21,
  },
  layers: [
    { radius: 1210, distance: 2600, elevation: 0.065, swing: 0.045, seed: 0.37 },
    { radius: 1290, distance: 4300, elevation: 0.095, swing: 0.05, seed: 1.91 },
    { radius: 1360, distance: 6800, elevation: 0.118, swing: 0.05, seed: 3.17 },
    { radius: 1425, distance: 10500, elevation: 0.135, swing: 0.045, seed: 5.53 },
  ],
  ridgeMetres: 2300,
  ridgeOctaves: 7,
  bodyOctaves: 3,
  detailRise: 3.3,
  ridgeGain: 0.555,
  ridgeLacunarity: 2.07,
  ridgeShare: 0.35,
  ridgeSharpness: 1.12,
  massifMetres: 9000,
  massif: [0.55, 1.3],
  gullyMetres: 150,
  gullyDepth: 0.085,
  airTint: 0.78,
  gullyReach: 0.32,
  faceRise: 0.75,
  seaSide: [0.05, 0.5],
  extinctionMetres: 17500,
  lowHaze: 1.18,
  clearHaze: 0.74,
  sunHaze: 0.36,
  rainVeil: { clearDensity: 0.0008, metres: 1200 },
  cloudHeight: 900,
  cloudShade: 0.42,
  cloudSoftness: [0.38, 0.78],
  chaparral: [0.044, 0.058, 0.032],
  sage: [0.112, 0.118, 0.074],
  grass: [0.188, 0.146, 0.080],
  rock: [0.184, 0.149, 0.114],
  sandstone: [0.89, 0.78, 0.56],
  shadeTint: [0.68, 0.83, 1.04],
  airBlue: [0.63, 0.78, 1.0],
  mottleMetres: [80, 24],
  grassPatch: [0.52, 0.92],
  grassShare: 0.60,
  sageShare: 0.58,
  grainMetres: 9,
  grain: [0.76, 1.24],
  grassLean: 0.16,
  dayHorizon: [0.66, 0.78, 0.89],
  dayZenith: [0.08, 0.34, 0.76],
  sunGlow: 0.48,
} as const;

export type RangeLayer = (typeof DISTANT_RANGES.layers)[number];

export function rangeHaze(metres: number, height: number, towardSun = 0): number {
  const thickness = 1 + DISTANT_RANGES.lowHaze * (1 - height);
  return DISTANT_RANGES.clearHaze * (1 - Math.exp(-metres / DISTANT_RANGES.extinctionMetres * thickness)) * (1 + DISTANT_RANGES.sunHaze * towardSun);
}

export function rangeVeil(fogDensity: number): number {
  const { clearDensity, metres } = DISTANT_RANGES.rainVeil;
  return 1 - Math.exp(-((Math.max(0, fogDensity - clearDensity) * metres) ** 2));
}

export const RANGE_REACH = { far: 1600, dome: 1450 } as const;

const BASIN = DISTANT_RANGES.watershed;

const hash = (x: number, z: number, seed: number): number => {
  const s = Math.sin(x * 127.1 + z * 311.7 + seed * 74.7) * 43758.5453;
  return s - Math.floor(s);
};

export function rangeNoise(x: number, z: number, seed: number = DISTANT_RANGES.layers[0].seed): number {
  const cx = Math.floor(x), cz = Math.floor(z);
  const fx = x - cx, fz = z - cz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  return lerp(lerp(hash(cx, cz, seed), hash(cx + 1, cz, seed), ux), lerp(hash(cx, cz + 1, seed), hash(cx + 1, cz + 1, seed), ux), uz);
}

function ridged(x: number, seed: number, octaves: number): number {
  let sum = 0, amplitude = 1, frequency = 1, total = 0, weight = 1;
  for (let octave = 0; octave < DISTANT_RANGES.ridgeOctaves; octave++) {
    if (octave >= octaves) {
      total += amplitude;
      sum += 0.42 * amplitude * weight;
      amplitude *= DISTANT_RANGES.ridgeGain;
      continue;
    }
    const crest = 1 - Math.abs(rangeNoise(x * frequency + octave * 17.3, octave * 9.1, seed) * 2 - 1);
    const sharp = crest ** DISTANT_RANGES.ridgeSharpness * weight;
    weight = clamp(sharp * 1.8, 0.25, 1);
    sum += sharp * amplitude;
    total += amplitude;
    amplitude *= DISTANT_RANGES.ridgeGain;
    frequency *= DISTANT_RANGES.ridgeLacunarity;
  }
  return sum / total;
}

export function landShare(angle: number): number {
  return 1 - smoothstep(DISTANT_RANGES.seaSide[0], DISTANT_RANGES.seaSide[1], Math.sin(angle));
}

const alongMetres = (angle: number, layer: RangeLayer): number => {
  const seam = (((angle - Math.PI / 2) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  return seam * layer.distance;
};

export function crestElevation(angle: number, layer: RangeLayer, octaves: number = DISTANT_RANGES.ridgeOctaves): number {
  const along = alongMetres(angle, layer);
  const massif = lerp(DISTANT_RANGES.massif[0], DISTANT_RANGES.massif[1], rangeNoise(along / DISTANT_RANGES.massifMetres + 3.1, 0.5, layer.seed));
  const scale = lerp(BASIN.foothillScale, BASIN.hillScale, layer.distance / DISTANT_RANGES.layers[3].distance);
  const crest = ridged(along / (DISTANT_RANGES.ridgeMetres * scale), layer.seed, octaves);
  const ridge = rangeNoise(along / BASIN.basinMetres, layer.seed, layer.seed);
  const basin = lerp(BASIN.scatter[0], BASIN.scatter[1], smoothstep(0.1, 0.91, ridge));
  const shaped = 1 - DISTANT_RANGES.ridgeShare + DISTANT_RANGES.ridgeShare * crest * 1.5;
  return Math.max(0, (layer.elevation + layer.swing * (massif - 1)) * shaped * basin);
}

export function gully(angle: number, layer: RangeLayer, rise: number): number {
  const along = alongMetres(angle, layer);
  const width = along / BASIN.branchMetres;
  const wander = (rangeNoise(width, rise * BASIN.branchTurns, layer.seed + 7) - 0.5) * BASIN.riverBend;
  const channel = rangeNoise(width + wander, rise, layer.seed + 3);
  const branch = rangeNoise(along / DISTANT_RANGES.gullyMetres - wander, rise * BASIN.branchTurns, layer.seed);
  return 1 - Math.abs(lerp(channel, branch, BASIN.weathering) * 2 - 1);
}

export function rangeHeight(angle: number, rise: number, layer: RangeLayer): number {
  const crest = crestElevation(angle, layer) * layer.radius;
  const body = crestElevation(angle, layer, DISTANT_RANGES.bodyOctaves) * layer.radius;
  return faceHeight(crest, body, landShare(angle), gully(angle, layer, rise), rise);
}

function faceHeight(crest: number, body: number, land: number, drainage: number, rise: number): number {
  const profile = rise ** DISTANT_RANGES.faceRise;
  const detail = rise ** DISTANT_RANGES.detailRise;
  const carve = DISTANT_RANGES.gullyDepth * crest * drainage * rise * (1 - rise) * 4;
  const top = DISTANT_RANGES.baseDrop + (body - DISTANT_RANGES.baseDrop) * profile + (crest - body) * detail - carve;
  return DISTANT_RANGES.baseDrop + (top - DISTANT_RANGES.baseDrop) * land;
}

export function hazeShare(distance: number, rise: number): number {
  const thickness = 1 + DISTANT_RANGES.lowHaze * (1 - rise);
  return DISTANT_RANGES.clearHaze * (1 - Math.exp((-distance / DISTANT_RANGES.extinctionMetres) * thickness));
}

export function distantRangeGeometry(): THREE.BufferGeometry {
  const { segments, rows, layers } = DISTANT_RANGES;
  const perLayer = (segments + 1) * (rows + 1);
  const positions = new Float32Array(perLayer * layers.length * 3);
  const slopes = new Float32Array(positions.length);
  const virtual = new Float32Array(perLayer * layers.length * 3);
  const indices: number[] = [];
  layers.forEach((layer, index) => {
    const base = index * perLayer;
    for (let segment = 0; segment <= segments; segment++) {
      const angle = (segment / segments) * Math.PI * 2;
      const land = landShare(angle);
      const crest = crestElevation(angle, layer) * layer.radius;
      const body = crestElevation(angle, layer, DISTANT_RANGES.bodyOctaves) * layer.radius;
      const along = alongMetres(angle, layer);
      const run = layer.radius * BASIN.baseSpan;
      const x = Math.cos(angle), z = Math.sin(angle);
      for (let row = 0; row <= rows; row++) {
        const rise = row / rows;
        const valley = gully(angle, layer, rise);
        const carve = valley * rise * (1 - rise) * DISTANT_RANGES.faceDepth * DISTANT_RANGES.gullyReach;
        const radius = layer.radius - DISTANT_RANGES.faceDepth * (1 - rise) + carve;
        const i = base + row * (segments + 1) + segment;
        positions[i * 3] = x * radius;
        positions[i * 3 + 1] = faceHeight(crest, body, land, valley, rise);
        positions[i * 3 + 2] = z * radius;
        const reentry = (valley - 0.5) * BASIN.pocket * (1 - rise * rise);
        const depth = layer.radius - run * (1 - rise - reentry);
        slopes[i * 3] = x * depth;
        slopes[i * 3 + 1] = positions[i * 3 + 1] ?? 0;
        slopes[i * 3 + 2] = z * depth;
        virtual[i * 3] = along;
        virtual[i * 3 + 1] = rise;
        virtual[i * 3 + 2] = layer.distance;
      }
    }
  });
  for (let column = 0; column < segments; column++) {
    const segment = (column + segments / 4) % segments;
    if (landShare(((segment + 0.5) / segments) * Math.PI * 2) <= 0) continue;
    for (let layer = 0; layer < layers.length; layer++) {
      const base = layer * perLayer;
      for (let row = 0; row < rows; row++) {
        const a = base + row * (segments + 1) + segment, b = a + 1, c = a + segments + 1, d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(slopes, 3));
  geometry.setAttribute('aRange', new THREE.BufferAttribute(virtual, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const normal = geometry.getAttribute('normal');
  const common = new THREE.Vector3();
  for (let first = 0; first < normal.count; first += segments + 1) {
    const last = first + segments;
    common.set(normal.getX(first) + normal.getX(last), normal.getY(first) + normal.getY(last), normal.getZ(first) + normal.getZ(last)).normalize();
    normal.setXYZ(first, common.x, common.y, common.z);
    normal.setXYZ(last, common.x, common.y, common.z);
  }
  return geometry;
}

const glsl = (value: number): string => (Number.isInteger(value) ? value.toFixed(1) : String(value));
const vec3 = (values: readonly number[]): string => `vec3(${values.map(glsl).join(', ')})`;

const RANGE_PARS = `varying vec3 vRange;
varying vec3 vRangeNormal;
varying vec3 vRangeLocal;
uniform vec3 uSun;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGlow;
uniform float uTime;
uniform float uDay;
uniform float uClouds;
uniform float uTwilight;
float rangeHash(vec2 p){
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float rangeNoise(vec2 p){
  vec2 cell = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rangeHash(cell), rangeHash(cell + vec2(1.0, 0.0)), f.x), mix(rangeHash(cell + vec2(0.0, 1.0)), rangeHash(cell + vec2(1.0, 1.0)), f.x), f.y);
}
float rangeDetail(vec2 p){
  float reach = 1.0 - smoothstep(0.3, 0.9, length(fwidth(p)));
  return mix(0.5, rangeNoise(p), reach);
}
vec3 rangeSky(vec3 dir){
  float low = 1.0 - clamp(dir.y, 0.0, 1.0);
  vec3 night = mix(uZenith, uHorizon, low * low * low) + uGlow * pow(max(low, 0.0), 12.0);
  vec3 day = mix(${vec3(DISTANT_RANGES.dayZenith)}, ${vec3(DISTANT_RANGES.dayHorizon)}, pow(max(low, 0.0), 2.2));
  day += vec3(0.32, 0.126, 0.027) * uTwilight * pow(max(low, 0.0), 7.0) * max(0.0, dot(dir.xz, uSun.xz));
  float sunAngle = acos(clamp(dot(dir, uSun), -1.0, 1.0));
  day += vec3(1.0, 0.78, 0.47) * exp(-sunAngle * 7.0) * ${glsl(DISTANT_RANGES.sunGlow)} * (1.0 - uClouds * 0.6);
  vec3 grey = vec3(0.76, 0.79, 0.83) * mix(1.0, 0.46, smoothstep(0.45, 0.95, uClouds));
  day = mix(day, grey, smoothstep(0.35, 0.92, uClouds) * 0.42);
  return mix(night, day, uDay);
}
float rangeCloudShade(vec3 local){
  vec3 sun = normalize(vec3(uSun.x, max(uSun.y, 0.08), uSun.z));
  vec2 layer = local.xz + sun.xz / sun.y * (${glsl(DISTANT_RANGES.cloudHeight)} - local.y);
  vec2 drift = layer / ${glsl(DISTANT_RANGES.cloudHeight)} * 1.6 + vec2(uTime * 0.004, 0.0);
  float cells = rangeNoise(drift) * 0.6 + rangeNoise(drift * 2.3 + 7.0) * 0.4;
  float floorLevel = mix(0.67, 0.25, uClouds);
  float cover = smoothstep(floorLevel - ${glsl(DISTANT_RANGES.cloudSoftness[0] - 0.3)}, floorLevel + ${glsl(DISTANT_RANGES.cloudSoftness[1] - 0.3)}, cells);
  return 1.0 - cover * ${glsl(DISTANT_RANGES.cloudShade)} * uDay;
}`;

const RANGE_COLOUR = `vec3 rangeUp = normalize(vRangeNormal);
vec2 watershed = vec2(vRange.x, vRange.y * vRange.z * ${glsl(BASIN.coverMetres)});
float meander = rangeDetail(watershed / ${glsl(BASIN.branchMetres)}) - 0.5;
watershed.x += meander * ${glsl(BASIN.branchMetres * BASIN.bankSlope)};
watershed.y += meander * ${glsl(BASIN.branchMetres * BASIN.faceWear)};
vec2 rangeCoarse = watershed / ${glsl(DISTANT_RANGES.mottleMetres[0])};
vec2 rangeFine = watershed / ${glsl(DISTANT_RANGES.mottleMetres[1])};
float rangePatch = rangeDetail(rangeCoarse) * 0.6 + rangeDetail(rangeFine + 13.0) * 0.4;
float rangeLean = smoothstep(0.0, 1.0, rangeUp.y);
vec2 ridgePlane = vec2(watershed.x, vRangeLocal.y * 1.7);
float folds = rangeDetail(ridgePlane / vec2(130.0, 60.0));
float slopeAlong = dot(rangeUp.xz, normalize(vec2(-vRangeLocal.z, vRangeLocal.x)));
float cut = (folds - 0.5) * 32.0 + (rangePatch - 0.5) * 15.0;
float bed = ridgePlane.y + ridgePlane.x * 0.08 + cut;
float rangeStrata = rangeDetail(vec2(ridgePlane.x / 82.0, bed / 5.7));
float runnel = rangeDetail(vec2((ridgePlane.x + cut * 2.3 + ridgePlane.y * 0.32) / 14.0, ridgePlane.y / 37.0));
float narrow = smoothstep(0.34, 0.89, runnel * 0.86 + (0.5 - rangePatch) * 0.27);
float rangeGrass = smoothstep(${glsl(DISTANT_RANGES.grassPatch[0])}, ${glsl(DISTANT_RANGES.grassPatch[1])}, rangePatch + rangeLean * ${glsl(DISTANT_RANGES.grassLean)}) * (1.0 - smoothstep(0.55, 0.95, vRange.y));
float rangeRock = smoothstep(0.44, 0.9, 0.36 * (1.0 - rangeLean) + 0.31 * rangeStrata + 0.20 * folds + 0.16 * abs(slopeAlong)) * smoothstep(0.04, 0.65, vRange.y);
vec3 rangeShrub = mix(${vec3(DISTANT_RANGES.chaparral)}, ${vec3(DISTANT_RANGES.sage)}, smoothstep(0.15, 0.95, rangePatch) * ${glsl(DISTANT_RANGES.sageShare)});
float rangeGrain = rangeDetail(watershed / ${glsl(DISTANT_RANGES.grainMetres)} + 71.0);
float rangeRidgeCut = rangeDetail(watershed / vec2(91.0, 139.0) + 23.0) - rangeDetail((watershed + vec2(28.0, 0.0)) / vec2(91.0, 139.0) + 23.0);
float rangeCanyonRelief = clamp(0.94 + rangeRidgeCut * 0.83 - narrow * 0.31, 0.52, 1.23);
vec3 rangeAlbedo = mix(mix(rangeShrub, ${vec3(DISTANT_RANGES.grass)}, rangeGrass * ${glsl(DISTANT_RANGES.grassShare)}), ${vec3(DISTANT_RANGES.rock)}, rangeRock * 0.68) * mix(${glsl(DISTANT_RANGES.grain[0])}, ${glsl(DISTANT_RANGES.grain[1])}, rangeGrain) * rangeCanyonRelief;
float rangeAspect = smoothstep(-0.26, 0.42, dot(rangeUp, uSun));
float ravine = smoothstep(0.44, 0.84, 0.48 * rangePatch + 0.52 * runnel);
rangeAlbedo *= mix(vec3(1.0), ${vec3(DISTANT_RANGES.sandstone)}, rangeRock * (1.0 - rangeStrata));
diffuseColor.rgb = mix(rangeAlbedo, rangeShrub * 0.52, ravine * 0.68);`;

const RANGE_LIGHT = `#include <lights_fragment_end>
reflectedLight.directDiffuse *= rangeCloudShade(vRangeLocal) * mix(${glsl(BASIN.diffuseGain[0])}, ${glsl(BASIN.diffuseGain[1])}, rangeAspect) * (1.0 - ${glsl(BASIN.valleyShade)} * narrow);
reflectedLight.indirectDiffuse *= mix(${vec3(DISTANT_RANGES.shadeTint)}, vec3(1.0), rangeAspect) * mix(0.75, 1.05, vRange.y);`;

const RANGE_HAZE = `vec3 rangeView = normalize(vRangeLocal - vec3(0.0, 2.0, 0.0));
float rangeThickness = 1.0 + ${glsl(DISTANT_RANGES.lowHaze)} * (1.0 - vRange.y);
float rangeHaze = ${glsl(DISTANT_RANGES.clearHaze)} * (1.0 - exp(-vRange.z / ${glsl(DISTANT_RANGES.extinctionMetres)} * rangeThickness));
#ifdef USE_FOG
vec3 rangeAir = mix(fogColor, rangeSky(rangeView), uDay * 0.85 + 0.15);
#else
vec3 rangeAir = rangeSky(rangeView);
#endif
float rangeSun = pow(max(dot(uSun, rangeView), 0.0), 9.0);
float rangeClear = (1.0 - uClouds) * uDay;
rangeHaze = clamp(rangeHaze * (1.0 + 0.28 * uClouds + rangeSun * ${glsl(DISTANT_RANGES.sunHaze)} * rangeClear), 0.0, 1.0);
rangeAir *= mix(vec3(1.0), ${vec3(DISTANT_RANGES.airBlue)}, (1.0 - rangeSun) * rangeClear);
gl_FragColor.rgb = mix(gl_FragColor.rgb, rangeAir * ${glsl(DISTANT_RANGES.airTint)}, rangeHaze);
#ifdef USE_FOG
float rangeMist = max(0.0, fogDensity - ${glsl(DISTANT_RANGES.rainVeil.clearDensity)}) * ${glsl(DISTANT_RANGES.rainVeil.metres)};
gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, 1.0 - exp(-rangeMist * rangeMist));
#endif`;

export interface DistantRanges {
  readonly group: THREE.Group;
  update?(x: number, z: number): void;
  dispose(): void;
}

const fallbackSky = (): Record<string, THREE.IUniform> => ({
  uSun: { value: new THREE.Vector3(0, 1, 0) },
  uZenith: { value: new THREE.Vector3(0.004, 0.006, 0.013) },
  uHorizon: { value: new THREE.Vector3(0.035, 0.038, 0.052) },
  uGlow: { value: new THREE.Vector3() },
  uTime: { value: 0 },
  uDay: { value: 1 },
  uClouds: { value: 0 },
  uTwilight: { value: 0 },
});

export function buildDistantRanges(skyDome?: THREE.Mesh, surface?: MountainSurface | null): DistantRanges {
  if (surface && skyDome?.material instanceof THREE.ShaderMaterial) return buildSantaMonica(surface, skyDome.material);
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const sky = skyDome?.material instanceof THREE.ShaderMaterial ? skyDome.material.uniforms : {};
  const fallback = fallbackSky();
  material.customProgramCacheKey = () => 'distant-ranges-drainage';
  material.onBeforeCompile = (shader) => {
    for (const [name, uniform] of Object.entries(fallback)) shader.uniforms[name] = sky[name] ?? uniform;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aRange;\nvarying vec3 vRange;\nvarying vec3 vRangeLocal;\nvarying vec3 vRangeNormal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRange = aRange;\nvRangeLocal = position;\nvRangeNormal = objectNormal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${RANGE_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${RANGE_COLOUR}`)
      .replace('#include <lights_fragment_end>', RANGE_LIGHT)
      .replace('#include <fog_fragment>', RANGE_HAZE);
  };
  const mesh = new THREE.Mesh(distantRangeGeometry(), material);
  mesh.name = 'Malibu distant ranges';
  terrainSpan(mesh);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  const group = new THREE.Group();
  group.name = 'Malibu distant ranges';
  group.add(mesh);
  return {
    group,
    update(x, z) {
      group.position.set(x, 0, z);
    },
    dispose() {
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
