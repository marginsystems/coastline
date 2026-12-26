import * as THREE from 'three';
import { pierReceiver } from '../render/pier-lights.ts';
import { openSky } from '../render/open-sky.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import { PACIFIC, type PacificReflection } from '../render/pacific-reflection.ts';
import { SurfContact, SURF_CONTACT_GLSL } from './surf-contact.ts';
import { RAIN_RIPPLES_GLSL } from './rain-ripples.ts';
import { seaMap } from './sea-map.ts';

export const OCEAN = {
  offshoreColour: 0x164458,
  waterRoughness: 0.25,
  distantRoughness: 0.52,
  waterMetalness: 0.04,
  waterSpecular: 0.88,
  directGlintKnee: 0.54,
  directGlintRolloff: 2.1,
  washRise: 0.048,
  waterFilm: 0.009,
  wetSandHeight: -0.04,
  washRadius: [0.32, 2.65],
  washNoise: [0.54, 0.16, 0.045],
  washLace: [0.012, 0.37],
  tidalReach: [2.67, 4.24],
  surfaceOrder: 1,
  bubbleMetres: 0.56,
  bubbleFade: [0.012, 0.065],
  pier: { waveReach: 1.36, shade: [0.64, 1.18], foam: [0.25, 0.79], swell: 0.082 },
  causticMetres: 2.74,
  shallowColour: [0.034, 0.275, 0.245],
  deepColour: [0.006, 0.053, 0.104],
  sunScatter: [0.019, 0.143, 0.122],
  rainTilt: 0.26,
  rainFade: [0.006, 0.046],
  mirrorBorder: [0.0, 0.055],
  mirrorDistortion: 0.22,
  mirrorLimit: 4.5,
  mirrorTint: [0.88, 0.965, 1.0],
  fresnel: 0.02037,
  layers: [
    { metres: 83, turn: 0.35, drift: [0.4, 2.3], tilt: 0.14, fade: [2, 7] },
    { metres: 17, turn: -0.42, drift: [-0.3, 1.1], tilt: 0.22, fade: [0.3, 1.3] },
    { metres: 4.3, turn: 0.9, drift: [0.22, 0.52], tilt: 0.18, fade: [0.08, 0.4] },
    { metres: 1.24, turn: -1.17, drift: [-0.09, 0.21], tilt: 0.108, fade: [0.016, 0.09] },
  ],
  foamMetres: [6.1, 1.9],
  foamShare: [0.62, 0.38],
  foamWarp: 0.9,
  foamFloor: [0.02, 0.2],
  foamSoftScale: [0.03, 0.6],
  foamRoughness: 0.28,
  foamCalm: 0.45,
  foamMatte: { sky: 0.72, sun: 0.82 },
  foamDrift: [[0.12, 0.3], [-0.16, 0.22]],
  foamSoft: [0.13, 0.7],
  foamColour: [0.74, 0.84, 0.85],
  breakerFade: 3.1,
  breakerLead: 0.93,
  breakerCover: [0.26, 0.9],
  breakerPatch: [0.18, 0.72],
  breakerJitter: 1.3,
  foamShade: [0.6, 1.12],
  laceCover: 0.34,
  laceReach: [5, 24],
  lacePatch: [0.1, 0.8],
  foamFringe: 0.76,
  whitecap: [0.85, 0.97],
  whitecapCover: 0.42,
  whitecapMix: [0.45, 0.55],
  gust: { metres: 307, turn: 1.1, drift: [1.1, 0.7], reach: [0.42, 0.8] },
  windLane: [0.86, 1.13],
  facing: 0.42,
  surfSteps: 32,
  surfPitch: 1.125,
  swellSteps: 28,
  swellPitch: 4,
  cutoff: 142,
  waveHeight: 0.185,
  swellSet: { minimum: 0.74, maximum: 1.12, offset: 0.042, length: 0.11, rate: 0.34 },
  windHeight: 0.065,
  shorePad: PACIFIC.wash,
  padding: PACIFIC.vertical,
} as const;

const MATTE_LIGHT = 'reflectedLight.directDiffuse += irradiance *';
const EVEN_WATER_LIGHT = THREE.ShaderChunk.lights_physical_pars_fragment.replace(MATTE_LIGHT, 'reflectedLight.directDiffuse += saturate(dot(seaLevelUp, directLight.direction)) * directLight.color *');

export function swellAt(x: number, z: number, offshore: number, seconds: number): number {
  const coast = THREE.MathUtils.smoothstep(offshore, 0.1, 7) * (1 - THREE.MathUtils.smoothstep(offshore, 53, OCEAN.cutoff));
  const phase = offshore * 0.46 + seconds * 1.52 + 1.5 * Math.sin(x * 0.082 + seconds * 0.19);
  const { minimum, maximum, offset, length, rate } = OCEAN.swellSet;
  const strength = THREE.MathUtils.lerp(minimum, maximum, 0.5 + 0.5 * Math.sin(offshore * length - x * offset + seconds * rate));
  const swell = Math.sin(phase);
  const wind = Math.sin(-0.128 * x + 0.334 * z + seconds * 1.84);
  const height = coast * (strength * OCEAN.waveHeight * (swell + 0.22 * (swell * swell - 0.5)) + OCEAN.windHeight * wind);
  return Math.max(height, -0.012 * Math.max(0, offshore));
}

type Waterline = readonly { readonly x: number; readonly z: number }[];

export function swellMesh(size: number, centreZ: number, coast: Waterline): THREE.BufferGeometry {
  const extent = size / 2;
  const first = coast[0], last = coast[coast.length - 1];
  if (!first || !last) throw new RangeError('Missing coastline');
  const bank = [{ x: -extent, z: first.z }, ...coast, { x: extent, z: last.z }];
  const surf = OCEAN.surfSteps * OCEAN.surfPitch;
  const reach = [
    -OCEAN.shorePad, 0,
    ...Array.from({ length: OCEAN.surfSteps }, (_, j) => (j + 1) * OCEAN.surfPitch),
    ...Array.from({ length: OCEAN.swellSteps }, (_, j) => surf + (j + 1) * OCEAN.swellPitch),
  ];
  const rows = reach.length + 1, columns = bank.length;
  const vertices = columns * rows;
  const position = new Float32Array(vertices * 3), normal = new Float32Array(vertices * 3);
  const depth = new Float32Array(vertices);
  const Index = vertices < 65536 ? Uint16Array : Uint32Array;
  const indices = new Index((columns - 1) * (rows - 1) * 6);
  let next = 0;
  for (const [i, { x, z }] of bank.entries()) {
    const edge = z - centreZ;
    for (let j = 0; j < rows; j++) {
      const k = i * rows + j;
      const offshore = reach[j] ?? (extent - edge);
      position[k * 3] = x;
      position[k * 3 + 2] = edge + offshore;
      depth[k] = offshore;
      normal[k * 3 + 1] = 1;
      if (i + 1 < columns && j + 1 < rows) {
        const adjacent = k + rows;
        indices[next++] = k;
        indices[next++] = k + 1;
        indices[next++] = adjacent;
        indices[next++] = adjacent;
        indices[next++] = k + 1;
        indices[next++] = adjacent + 1;
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute('aShoreDistance', new THREE.BufferAttribute(depth, 1));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return geometry;
}

const SEA_SET_GLSL = `float seaSet(vec2 at, float offshore, float seconds) {
  return mix(${OCEAN.swellSet.minimum}, ${OCEAN.swellSet.maximum},
    0.5 + 0.5 * sin(offshore * ${OCEAN.swellSet.length} - at.x * ${OCEAN.swellSet.offset} + seconds * ${OCEAN.swellSet.rate}));
}
float seaPhase(vec2 at, float offshore, float seconds) { return offshore * 0.46 + seconds * 1.52 + 1.5 * sin(at.x * 0.082 + seconds * 0.19); }`;

export const SEA_LIFT_GLSL = `${SEA_SET_GLSL}
float seaCoast(float offshore) { return smoothstep(0.1, 7.0, offshore) * (1.0 - smoothstep(53.0, ${OCEAN.cutoff.toFixed(1)}, offshore)); }
float seaLift(vec2 at, float offshore, float seconds) {
  float swell = sin(seaPhase(at, offshore, seconds)), wind = sin(dot(at, vec2(-0.128, 0.334)) + seconds * 1.84);
  return max(seaCoast(offshore) * (seaSet(at, offshore, seconds) * ${OCEAN.waveHeight} * (swell + 0.22 * (swell * swell - 0.5)) + ${OCEAN.windHeight} * wind), -0.012 * max(offshore, 0.0));
}`;

const PACIFIC_VERTEX = `#include <begin_vertex>
vec3 oceanPoint = (modelMatrix * vec4(transformed, 1.0)).xyz;
vOcean = oceanPoint.xz;
vOffshore = aShoreDistance;
float coast = seaCoast(vOffshore), phase = seaPhase(vOcean, vOffshore, uOceanTime);
transformed.y += seaLift(vOcean, vOffshore, uOceanTime);
float swash = 0.5 + 0.5 * sin(phase);
float apron = clamp(-vOffshore / ${OCEAN.shorePad.toFixed(1)}, 0.0, 1.0);
transformed.y += apron * (${OCEAN.wetSandHeight} - modelMatrix[3].y);
transformed.y += (${OCEAN.waterFilm} + ${OCEAN.washRise} * swash * (1.0 - apron)) * (1.0 - smoothstep(0.0, 3.0, vOffshore));
transformed.z -= 0.24 * coast * cos(phase);
vOceanWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`;

const glsl = (value: number): string => Number.isInteger(value) ? `${value}.0` : `${value}`;
const pair = (values: readonly number[]): string => values.map(glsl).join(', ');

const seaAxes = (turn: number): { across: string; along: string } => ({
  across: `vec2(${pair([Math.cos(turn), Math.sin(turn)])})`,
  along: `vec2(${pair([-Math.sin(turn), Math.cos(turn)])})`,
});

type SeaTile = { readonly metres: number; readonly turn: number; readonly drift: readonly number[] };

const seaTile = ({ metres, turn, drift }: SeaTile): string => {
  const { across, along } = seaAxes(turn);
  return `texture2D(uSeaMap, (vec2(dot(vOcean, ${across}), dot(vOcean, ${along})) + uOceanTime * vec2(${pair(drift)})) / ${glsl(metres)})`;
};

const seaLayer = (layer: (typeof OCEAN.layers)[number], name: string): string => {
  const { across, along } = seaAxes(layer.turn);
  return `vec4 ${name} = ${seaTile(layer)};
vec2 ${name}Slope = ${name}.rg * 2.0 - 1.0;
${name}Slope = ${glsl(layer.tilt)} * (1.0 - smoothstep(${pair(layer.fade)}, oceanScale)) * (${name}Slope.x * ${across} + ${name}Slope.y * ${along});`;
};

interface Pier {
  readonly origin: { x: number; z: number; tx: number; tz: number };
  readonly length: number;
  readonly halfWidth: number;
  readonly pitch: number;
  readonly inset: number;
}

interface SurfView {
  readonly pier: Pier | undefined;
  readonly clock: THREE.IUniform<number>;
  readonly rain: THREE.IUniform<number>;
  readonly pacific: PacificReflection;
  readonly surf: SurfContact;
  readonly sand: THREE.Texture | null;
  readonly tileMetres: number;
}

export function oceanSurface(size: number, level: number, centreZ: number, coast: Waterline, viewData?: SurfView): THREE.Mesh {
  const clock = viewData?.clock ?? { value: 0 }, detail = { value: seaMap() };
  const surf = viewData?.surf ?? new SurfContact();
  const material = new THREE.MeshPhysicalMaterial({
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    color: OCEAN.offshoreColour,
    roughness: OCEAN.waterRoughness,
    metalness: OCEAN.waterMetalness,
    ior: 1.333,
  });
  material.customProgramCacheKey = () => 'pacific-surf';
  material.onBeforeCompile = (shader) => {
    const pier = viewData?.pier;
    const line = new THREE.Vector4(0, 0, 0, 1), span = new THREE.Vector4(0, 0, 1, 0);
    if (pier) {
      const { x, z, tx, tz } = pier.origin;
      line.set(x, z, tx, tz);
      span.set(pier.halfWidth, pier.length, pier.pitch, pier.inset);
    }
    shader.uniforms.uPierLine = { value: line };
    shader.uniforms.uPierSpan = { value: span };
    shader.uniforms.uOceanTime = clock;
    shader.uniforms.uOceanRain = viewData?.rain ?? { value: 0 };
    shader.uniforms.uSeaMap = detail;
    shader.uniforms.uBedScale = { value: 1 / (viewData?.tileMetres ?? 1) };
    shader.uniforms.uSeaBed = { value: viewData?.sand ?? null };
    Object.assign(shader.uniforms, surf.uniforms, viewData?.pacific.uniforms ?? {
      tPacific: { value: null }, uPacificStrength: { value: 0 }, uPacificMatrix: { value: new THREE.Matrix4() },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aShoreDistance;
varying vec2 vOcean;
varying vec3 vOceanWorld;
varying float vOffshore;
uniform float uOceanTime;
${SEA_LIFT_GLSL}`)
      .replace('#include <begin_vertex>', PACIFIC_VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vOcean;
varying vec3 vOceanWorld;
varying float vOffshore;
uniform float uOceanTime;
uniform float uOceanRain;
uniform sampler2D uSeaMap;
uniform sampler2D uSeaBed;
uniform float uBedScale;
uniform vec4 uPierLine;
uniform vec4 uPierSpan;
${SEA_SET_GLSL}
uniform sampler2D tPacific;
uniform mat4 uPacificMatrix;
uniform float uPacificStrength;
${SURF_CONTACT_GLSL}
${RAIN_RIPPLES_GLSL}
vec3 seaLevelUp;`)
      .replace('#include <lights_physical_pars_fragment>', EVEN_WATER_LIGHT)
      .replace('#include <map_fragment>', `#include <map_fragment>
vec2 pixelSea = fwidth(vOcean);
float oceanScale = length(pixelSea);
float swellVisible = 1.0 - smoothstep(0.48, 8.5, oceanScale);
float distanceSea = length(vViewPosition);
vec3 oceanViewDir = transformDirectionByInverseViewMatrix(vViewPosition, viewMatrix);

float phase = seaPhase(vOcean, vOffshore, uOceanTime);
float setPower = seaSet(vOcean, vOffshore, uOceanTime);
float swellB = dot(vOcean, vec2(-0.128, 0.334)) + uOceanTime * 1.84;
float swellC = dot(vOcean, vec2(0.41, 0.17)) + uOceanTime * 1.04;
float waveHeight = (setPower * sin(phase) * 0.56 + sin(swellB) * 0.24 + sin(swellC) * 0.20) * swellVisible;
${seaLayer(OCEAN.layers[0], 'broad')}
${seaLayer(OCEAN.layers[1], 'chop')}
${seaLayer(OCEAN.layers[2], 'ripple')}
${seaLayer(OCEAN.layers[3], 'wavelet')}
float gust = ${seaTile(OCEAN.gust)}.a;
vec3 contact = surfContact(vOceanWorld.xz, oceanScale);
vec2 seaSlope = broadSlope + chopSlope + rippleSlope + waveletSlope;
float shoreline = smoothstep(-0.15, 6.0, vOffshore);
seaSlope *= mix(0.23, 1.0, shoreline);
float rainDetail = uOceanRain * (1.0 - smoothstep(${pair(OCEAN.rainFade)}, oceanScale));
seaSlope += contact.xy + ${OCEAN.rainTilt} * puddleRipples(vOceanWorld.xz, uOceanTime, rainDetail);
float pierShade = 1.0, pierFoam = 0.0;
if (uPierSpan.y > 0.0) {
  vec2 offset = vOceanWorld.xz - uPierLine.xy;
  vec2 outwards = vec2(uPierLine.w, -uPierLine.z);
  float across = dot(offset, outwards), along = dot(offset, uPierLine.zw);
  vec2 edge = vec2(abs(across) - uPierSpan.x, max(-along, along - uPierSpan.y));
  float rail = length(max(edge, vec2(0.0)));
  if (rail < ${OCEAN.pier.waveReach}) {
    float bay = mod(along + 0.5 * uPierSpan.z, uPierSpan.z) - 0.5 * uPierSpan.z;
    float post = length(vec2(edge.x + uPierSpan.w, bay));
    float pressure = smoothstep(-0.72, 0.84, waveHeight + (chop.a - 0.5) * 0.61);
    float backwash = 1.0 - smoothstep(0.0, ${OCEAN.pier.waveReach}, rail);
    float jet = 1.0 - smoothstep(0.35, 1.67, post);
    float waveletPhase = rail * 12.0 - uOceanTime * 3.8 + (ripple.a - 0.5) * 1.38;
    seaSlope += outwards * sign(across) * ${OCEAN.pier.swell} * backwash * (0.3 + jet) * pressure * cos(waveletPhase);
    pierFoam = backwash * mix(${pair(OCEAN.pier.foam)}, pressure) * (0.42 + 0.58 * jet);
    pierShade -= ${OCEAN.pier.shade[0]} * (1.0 - smoothstep(0.0, ${OCEAN.pier.shade[1]}, rail));
  }
}
float web = texture2D(uSeaMap, (vOcean + chopSlope * ${glsl(OCEAN.foamWarp)} + uOceanTime * vec2(${pair(OCEAN.foamDrift[0])})) / ${glsl(OCEAN.foamMetres[0])}).b * ${glsl(OCEAN.foamShare[0])}
  + texture2D(uSeaMap, (vOcean.yx + uOceanTime * vec2(${pair(OCEAN.foamDrift[1])})) / ${glsl(OCEAN.foamMetres[1])}).b * ${glsl(OCEAN.foamShare[1])};
float shoreBand = 1.0 - smoothstep(11.0, 39.0, vOffshore);
float cycle = fract((phase + ${glsl(OCEAN.breakerJitter)} * (broad.a - 0.5) - 0.5 * PI) / (2.0 * PI));
float breaker = max(exp(-${glsl(OCEAN.breakerFade)} * cycle), smoothstep(${glsl(OCEAN.breakerLead)}, 1.0, cycle));
float cover = shoreBand * breaker * setPower * mix(${pair(OCEAN.breakerCover)}, smoothstep(${pair(OCEAN.breakerPatch)}, broad.a));
cover = max(cover, ${glsl(OCEAN.laceCover)} * (1.0 - smoothstep(${pair(OCEAN.laceReach)}, vOffshore)) * smoothstep(${pair(OCEAN.lacePatch)}, chop.a));
vec2 bubbleUv = (vOcean + 0.07 * rippleSlope + vec2(0.055, 0.095) * uOceanTime) / ${OCEAN.bubbleMetres};
vec2 bubbleDx = dFdx(bubbleUv), bubbleDy = dFdy(bubbleUv);
float bubble = web;
if (oceanScale < ${OCEAN.bubbleFade[1]}) bubble = textureGrad(uSeaMap, bubbleUv, bubbleDx, bubbleDy).b;
float washPhase = phase - 0.46 * vOffshore - 0.92 + 0.18 * sin(0.93 * vOcean.x + 0.54 * uOceanTime);
float pulse = smoothstep(-1.0, 1.0, sin(washPhase));
float ragged = dot(vec3(chop.a, ripple.a, wavelet.a) - 0.5, vec3(${pair(OCEAN.washNoise)}));
float reach = mix(${pair(OCEAN.washRadius)}, pulse) * (0.98 + 0.33 * (setPower - 0.93));
float washFront = vOffshore + reach + ragged;
float film = smoothstep(-0.035, 0.16, washFront);
float skirt = 1.0 - smoothstep(${pair(OCEAN.tidalReach)}, -vOffshore - ragged * 0.63);
float tongue = 1.0 - smoothstep(${pair(OCEAN.washLace)}, abs(washFront - 0.055));
float trail = smoothstep(-0.12, 0.22, washFront) * (1.0 - smoothstep(0.38, 3.8, washFront));
float whiteWater = ${OCEAN.foamFringe} * tongue * mix(0.62, 1.14, chop.a) + trail * (0.18 + 0.31 * ripple.a);
cover = mix(whiteWater, max(whiteWater, cover), smoothstep(0.0, 2.3, vOffshore));
cover = max(cover, ${glsl(OCEAN.whitecapCover)} * smoothstep(${pair(OCEAN.whitecap)}, dot(vec2(broad.a, chop.a), vec2(${pair(OCEAN.whitecapMix)}))) * smoothstep(${pair(OCEAN.gust.reach)}, gust) * (1.0 - shoreBand));
cover = max(cover, pierFoam * film);
float soft = mix(${pair(OCEAN.foamSoft)}, smoothstep(${pair(OCEAN.foamSoftScale)}, oceanScale));
float lace = mix(web, bubble, 0.25 * (1.0 - smoothstep(${pair(OCEAN.bubbleFade)}, oceanScale)));
float foam = smoothstep(1.0 - cover - soft, 1.0 - cover + soft, lace) * smoothstep(${pair(OCEAN.foamFloor)}, cover) * swellVisible;
foam = max(foam, contact.z * smoothstep(0.12, 0.73, lace + 0.24));
float facing = -${glsl(OCEAN.facing)} * dot(seaSlope, oceanViewDir.xz);
float columnDepth = max(0.0, vOffshore * 0.058 + 0.11 * waveHeight + 0.11 * film);
float path = columnDepth / sqrt(max(0.43 + 0.57 * oceanViewDir.y * oceanViewDir.y, 0.01));
vec3 depthTint = mix(vec3(${pair(OCEAN.shallowColour)}), vec3(${pair(OCEAN.deepColour)}), 1.0 - exp(-0.71 * path));
vec3 waveTint = depthTint * max(0.34, 0.88 + 0.39 * waveHeight + facing) * mix(${pair(OCEAN.windLane)}, 0.5 * (broad.a + gust));
waveTint += vec3(${pair(OCEAN.sunScatter)}) * smoothstep(0.10, 0.84, waveHeight) * shoreBand;
vec2 bottom = vOceanWorld.xz + seaSlope * min(columnDepth, 1.5) * 0.48;
vec2 bedUv = bottom * uBedScale;
vec2 bedDx = dFdx(bedUv), bedDy = dFdy(bedUv);
vec2 lightUv = (bottom + broadSlope * 0.64 + chopSlope * 0.47 + vec2(0.02, 0.26) * uOceanTime) / ${OCEAN.causticMetres};
vec2 lightDx = dFdx(lightUv), lightDy = dFdy(lightUv);
float shallow = 1.0 - smoothstep(0.08, 1.1, path);
if (shallow > 0.0) {
  vec3 sand = textureGrad(uSeaBed, bedUv, bedDx, bedDy).rgb;
  float caustic = textureGrad(uSeaMap, lightUv, lightDx, lightDy).b;
  vec3 transmission = exp(-path * vec3(2.8, 1.24, 0.92));
  vec3 bed = sand * vec3(0.43, 0.40, 0.33) * transmission;
  bed *= 1.0 + 0.48 * smoothstep(0.76, 1.0, caustic) * smoothstep(0.07, 0.31, path);
  waveTint = waveTint * (1.0 - transmission * shallow) + bed * shallow;
}
vec3 froth = vec3(${pair(OCEAN.foamColour)}) * mix(${pair(OCEAN.foamShade)}, lace);
diffuseColor.rgb = mix(waveTint, froth, foam);
diffuseColor.a = skirt;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(${OCEAN.distantRoughness}, roughnessFactor * mix(0.85, 1.25, smoothstep(-0.4, 0.7, waveHeight)), swellVisible) + ${glsl(OCEAN.foamRoughness)} * foam;`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
float oceanSpecular = mix(${OCEAN.waterSpecular}, 1.0, swellVisible);
material.specularColor *= oceanSpecular;
material.specularF90 = mix(oceanSpecular, 1.0, metalnessFactor);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
vec2 dx = dFdx(vOcean), dy = dFdy(vOcean);
float determinantSea = dx.x * dy.y - dx.y * dy.x;
float acrossBank = dFdx(vOffshore) * dy.y - dFdy(vOffshore) * dx.y;
float bankSlope = abs(determinantSea) > 1e-9 ? acrossBank / determinantSea : 0.0;
vec2 phaseSlope = vec2(0.46 * clamp(bankSlope, -1.5, 1.5) + 0.123 * cos(vOcean.x * 0.082 + uOceanTime * 0.19), 0.46);
vec2 wave = phaseSlope * setPower * ${OCEAN.waveHeight} * cos(phase) * (1.0 + 0.44 * sin(phase));
wave += vec2(-0.128, 0.334) * ${OCEAN.windHeight} * cos(swellB);
wave = -wave * swellVisible * shoreline - seaSlope * (1.0 - ${glsl(OCEAN.foamCalm)} * foam);
wave *= mix(0.28, 1.0, film);
seaLevelUp = normal;
normal = normalize(normal + (viewMatrix * vec4(wave.x, 0.0, wave.y, 0.0)).xyz);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
reflectedLight.indirectDiffuse *= pierShade;
vec3 seaNormal = normalize(vec3(wave.x, 1.0, wave.y));
float viewAngle = clamp(mix(oceanViewDir.y, dot(seaNormal, oceanViewDir), 0.45), 0.0, 1.0);
float oceanFresnel = ${OCEAN.fresnel} + ${1 - OCEAN.fresnel} * pow(max(1.0 - viewAngle, 0.0), 5.0);
float visibility = uPacificStrength;
reflectedLight.indirectSpecular *= mix(0.66, 0.25, oceanFresnel) * vec3(0.56, 0.83, 1.0);
if (visibility > 0.0) {
  vec4 base = uPacificMatrix * vec4(vOceanWorld.x, 0.0, vOceanWorld.z, 1.0);
  vec3 bend = reflect(-oceanViewDir, seaNormal) - vec3(-oceanViewDir.x, oceanViewDir.y, -oceanViewDir.z);
  vec4 deflect = uPacificMatrix * vec4(bend * min(distanceSea * ${OCEAN.mirrorDistortion}, ${OCEAN.mirrorLimit}), 0.0);
  vec2 projected = base.xy / max(base.w, 0.001);
  vec2 boundary = min(projected, 1.0 - projected);
  vec2 deflected = (base.xy + deflect.xy) / max(base.w + deflect.w, 0.001);
  vec2 guard = smoothstep(vec2(${glsl(OCEAN.mirrorBorder[0])}), vec2(${glsl(OCEAN.mirrorBorder[1])}), boundary);
  vec2 uvMirror = mix(projected, deflected, guard);
  visibility *= smoothstep(-0.06, -0.005, min(boundary.x, boundary.y)) * step(0.001, base.w);
  float lod = mix(0.35, 1.85, smoothstep(0.009, 0.21, oceanScale)) + 0.65 * foam + 0.48 * uOceanRain;
  vec3 radiance = textureLod(tPacific, clamp(uvMirror, 0.0, 1.0), lod).rgb;
  float highlight = max(max(radiance.r, radiance.g), radiance.b);
  radiance /= 1.0 + 0.3 * max(0.0, highlight - 2.5);
  float energy = oceanFresnel * (1.0 - foam);
  reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, radiance * vec3(${pair(OCEAN.mirrorTint)}) * energy, visibility);
  reflectedLight.indirectDiffuse *= 1.0 - energy * visibility;
  reflectedLight.directDiffuse *= 1.0 - energy * visibility;
}
reflectedLight.indirectSpecular *= 1.0 - ${glsl(OCEAN.foamMatte.sky)} * foam;
reflectedLight.directSpecular *= 1.0 - ${glsl(OCEAN.foamMatte.sun)} * foam;
float sparkle = smoothstep(0.05, 0.51, abs(wave.y) + abs(wave.x));
reflectedLight.directSpecular *= 0.68 - 0.48 * sparkle;
vec3 glint = reflectedLight.directSpecular;
float peakGlint = max(glint.r, max(glint.g, glint.b));
reflectedLight.directSpecular /= 1.0 + max(0.0, peakGlint - ${OCEAN.directGlintKnee}) * ${OCEAN.directGlintRolloff};
reflectedLight.directSpecular *= 1.0 - 0.74 * sparkle;`)
      .replace('#include <fog_fragment>', `#ifdef USE_FOG
float airDepth = 1.0 - exp(-0.00155 * distanceSea);
gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * vec3(0.58, 0.73, 0.81), airDepth);
#endif
if (skirt <= 0.0) discard;`);
  };
  const surface = new THREE.Mesh(swellMesh(size, centreZ, coast), pierReceiver(material));
  surface.name = 'Pacific water to the horizon';
  surface.position.set(0, level, centreZ);
  surface.layers.set(UNREFLECTED_LAYER);
  surface.receiveShadow = true;
  surface.renderOrder = OCEAN.surfaceOrder;
  const view = new THREE.Frustum(), clip = new THREE.Matrix4(), bounds = new THREE.Box3();
  surface.geometry.computeBoundingBox();
  surface.onBeforeRender = (_, __, camera) => {
    const sky = openSky();
    material.envMap = sky.map;
    material.envMapIntensity = sky.intensity;
    if (!surface.geometry.boundingBox) return;
    bounds.copy(surface.geometry.boundingBox).expandByScalar(OCEAN.padding).applyMatrix4(surface.matrixWorld);
    view.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    surface.geometry.setDrawRange(0, view.intersectsBox(bounds) ? Infinity : 0);
  };
  return surface;
}
