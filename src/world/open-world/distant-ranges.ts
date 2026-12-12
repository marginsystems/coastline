import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../../../sim/math.ts';

export const DISTANT_RANGES = {
  segments: 2048,
  rows: 20,
  baseDrop: -30,
  faceDepth: 70,
  layers: [
    { radius: 1210, distance: 2600, elevation: 0.065, swing: 0.045, seed: 0.37 },
    { radius: 1290, distance: 4300, elevation: 0.095, swing: 0.05, seed: 1.91 },
    { radius: 1360, distance: 6800, elevation: 0.118, swing: 0.05, seed: 3.17 },
    { radius: 1425, distance: 10500, elevation: 0.135, swing: 0.045, seed: 5.53 },
  ],
  ridgeMetres: 2300,
  ridgeOctaves: 7,
  bodyOctaves: 3,
  detailRise: 5,
  ridgeGain: 0.52,
  ridgeLacunarity: 2.07,
  ridgeShare: 0.5,
  ridgeSharpness: 1.4,
  massifMetres: 9000,
  massif: [0.55, 1.3],
  gullyMetres: 150,
  gullyDepth: 0.14,
  airTint: 0.9,
  gullyReach: 0.18,
  gullyBend: 0.35,
  faceRise: 0.75,
  seaSide: [0.05, 0.5],
  extinctionMetres: 24500,
  lowHaze: 0.62,
  clearHaze: 0.74,
  cloudHeight: 900,
  cloudShade: 0.42,
  cloudSoftness: [0.38, 0.78],
  chaparral: [0.044, 0.058, 0.032],
  sage: [0.112, 0.118, 0.074],
  grass: [0.188, 0.146, 0.080],
  rock: [0.275, 0.228, 0.175],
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

export const RANGE_REACH = { far: 1600, dome: 1450 } as const;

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
  const crest = ridged(along / DISTANT_RANGES.ridgeMetres, layer.seed, octaves);
  const shaped = 1 - DISTANT_RANGES.ridgeShare + DISTANT_RANGES.ridgeShare * crest * 1.5;
  return Math.max(0, (layer.elevation + layer.swing * (massif - 1)) * shaped);
}

export function gully(angle: number, layer: RangeLayer, rise: number): number {
  const along = alongMetres(angle, layer) / DISTANT_RANGES.gullyMetres;
  const wander = (rangeNoise(along * 0.31, rise * 2.3, layer.seed + 7) - 0.5) * DISTANT_RANGES.gullyBend * 4;
  return 1 - Math.abs(rangeNoise(along + wander, 11.0, layer.seed + 3) * 2 - 1);
}

export function rangeHeight(angle: number, rise: number, layer: RangeLayer): number {
  const crest = crestElevation(angle, layer) * layer.radius;
  const body = crestElevation(angle, layer, DISTANT_RANGES.bodyOctaves) * layer.radius;
  const profile = rise ** DISTANT_RANGES.faceRise;
  const detail = rise ** DISTANT_RANGES.detailRise;
  const carve = DISTANT_RANGES.gullyDepth * crest * gully(angle, layer, rise) * rise * (1 - rise) * 4;
  const top = DISTANT_RANGES.baseDrop + (body - DISTANT_RANGES.baseDrop) * profile + (crest - body) * detail - carve;
  return DISTANT_RANGES.baseDrop + (top - DISTANT_RANGES.baseDrop) * landShare(angle);
}

export function hazeShare(distance: number, rise: number): number {
  const thickness = 1 + DISTANT_RANGES.lowHaze * (1 - rise);
  return DISTANT_RANGES.clearHaze * (1 - Math.exp((-distance / DISTANT_RANGES.extinctionMetres) * thickness));
}

export function distantRangeGeometry(): THREE.BufferGeometry {
  const { segments, rows, layers } = DISTANT_RANGES;
  const perLayer = (segments + 1) * (rows + 1);
  const positions = new Float32Array(perLayer * layers.length * 3);
  const virtual = new Float32Array(perLayer * layers.length * 3);
  const indices: number[] = [];
  layers.forEach((layer, index) => {
    const base = index * perLayer;
    for (let row = 0; row <= rows; row++) {
      const rise = row / rows;
      const radius = layer.radius - DISTANT_RANGES.faceDepth * (1 - rise);
      for (let segment = 0; segment <= segments; segment++) {
        const angle = (segment / segments) * Math.PI * 2;
        const carve = gully(angle, layer, rise) * rise * (1 - rise) * DISTANT_RANGES.faceDepth * DISTANT_RANGES.gullyReach;
        const i = base + row * (segments + 1) + segment;
        positions[i * 3] = Math.cos(angle) * (radius + carve);
        positions[i * 3 + 1] = rangeHeight(angle, rise, layer);
        positions[i * 3 + 2] = Math.sin(angle) * (radius + carve);
        virtual[i * 3] = alongMetres(angle, layer);
        virtual[i * 3 + 1] = rise;
        virtual[i * 3 + 2] = layer.distance;
      }
    }
    for (let row = 0; row < rows; row++) {
      for (let segment = 0; segment < segments; segment++) {
        if (landShare(((segment + 0.5) / segments) * Math.PI * 2) <= 0) continue;
        const a = base + row * (segments + 1) + segment, b = a + 1, c = a + segments + 1, d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aRange', new THREE.BufferAttribute(virtual, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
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
vec2 rangeCoarse = vec2(vRange.x, vRange.y * vRange.z * 0.06) / ${glsl(DISTANT_RANGES.mottleMetres[0])};
vec2 rangeFine = vec2(vRange.x, vRange.y * vRange.z * 0.06) / ${glsl(DISTANT_RANGES.mottleMetres[1])};
float rangePatch = rangeDetail(rangeCoarse) * 0.6 + rangeDetail(rangeFine + 13.0) * 0.4;
float rangeLean = smoothstep(0.0, 1.0, rangeUp.y);
float rangeStrata = sin(vRange.y * 28.0 + rangePatch * 6.2) * 0.5 + 0.5;
float rangeGrass = smoothstep(${glsl(DISTANT_RANGES.grassPatch[0])}, ${glsl(DISTANT_RANGES.grassPatch[1])}, rangePatch + rangeLean * ${glsl(DISTANT_RANGES.grassLean)}) * (1.0 - smoothstep(0.55, 0.95, vRange.y));
float rangeRock = smoothstep(0.52, 0.76, rangeDetail(rangeFine * 0.7 + 41.0) * 0.72 + rangeStrata * 0.28) * smoothstep(0.32, 0.92, vRange.y);
vec3 rangeShrub = mix(${vec3(DISTANT_RANGES.chaparral)}, ${vec3(DISTANT_RANGES.sage)}, smoothstep(0.15, 0.95, rangePatch) * ${glsl(DISTANT_RANGES.sageShare)});
float rangeGrain = rangeDetail(vec2(vRange.x, vRange.y * vRange.z * 0.06) / ${glsl(DISTANT_RANGES.grainMetres)} + 71.0);
float rangeRidgeCut = rangeDetail(vec2(vRange.x / 65.0, vRange.y * 4.5) + 23.0) - rangeDetail(vec2((vRange.x + 28.0) / 65.0, vRange.y * 4.5) + 23.0);
float rangeCanyonRelief = clamp(0.84 + rangeRidgeCut * 1.45, 0.58, 1.24);
vec3 rangeAlbedo = mix(mix(rangeShrub, ${vec3(DISTANT_RANGES.grass)}, rangeGrass * ${glsl(DISTANT_RANGES.grassShare)}), ${vec3(DISTANT_RANGES.rock)}, rangeRock * 0.68) * mix(${glsl(DISTANT_RANGES.grain[0])}, ${glsl(DISTANT_RANGES.grain[1])}, rangeGrain) * rangeCanyonRelief;
diffuseColor.rgb = rangeAlbedo;`;

const RANGE_LIGHT = `#include <lights_fragment_end>
reflectedLight.directDiffuse *= rangeCloudShade(vRangeLocal) * mix(0.88, 1.28, smoothstep(0.25, 0.95, vRange.y));`;

const RANGE_HAZE = `vec3 rangeView = normalize(vRangeLocal - vec3(0.0, 2.0, 0.0));
float rangeThickness = 1.0 + ${glsl(DISTANT_RANGES.lowHaze)} * (1.0 - vRange.y);
float rangeHaze = ${glsl(DISTANT_RANGES.clearHaze)} * (1.0 - exp(-vRange.z / ${glsl(DISTANT_RANGES.extinctionMetres)} * rangeThickness));
#ifdef USE_FOG
vec3 rangeAir = mix(fogColor, rangeSky(rangeView), uDay * 0.85 + 0.15);
#else
vec3 rangeAir = rangeSky(rangeView);
#endif
gl_FragColor.rgb = mix(gl_FragColor.rgb, rangeAir * ${glsl(DISTANT_RANGES.airTint)}, rangeHaze);`;

export interface DistantRanges {
  readonly group: THREE.Group;
  update(x: number, z: number): void;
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

export function buildDistantRanges(skyDome?: THREE.Mesh): DistantRanges {
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const sky = skyDome?.material instanceof THREE.ShaderMaterial ? skyDome.material.uniforms : {};
  const fallback = fallbackSky();
  material.customProgramCacheKey = () => 'distant-ranges-layered';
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
  };
}
