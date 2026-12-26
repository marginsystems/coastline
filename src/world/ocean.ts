import * as THREE from 'three';
import { openSky } from '../render/open-sky.ts';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';
import { seaMap } from './sea-map.ts';

export const OCEAN = {
  offshoreColour: 0x164458,
  waterRoughness: 0.25,
  distantRoughness: 0.52,
  waterMetalness: 0.04,
  waterSpecular: 0.88,
  directGlintKnee: 0.54,
  directGlintRolloff: 2.1,
  washRise: 0.085,
  layers: [
    { metres: 83, turn: 0.35, drift: [0.4, 2.3], tilt: 0.3, fade: [2, 7] },
    { metres: 17, turn: -0.42, drift: [-0.3, 1.1], tilt: 0.42, fade: [0.3, 1.3] },
    { metres: 4.3, turn: 0.9, drift: [0.22, 0.52], tilt: 0.36, fade: [0.08, 0.4] },
    { metres: 1.24, turn: -1.17, drift: [-0.09, 0.21], tilt: 0.3, fade: [0.016, 0.09] },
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
  foamColour: [0.5, 0.6, 0.63],
  breakerFade: 3.1,
  breakerLead: 0.93,
  breakerCover: [0.26, 0.9],
  breakerPatch: [0.18, 0.72],
  breakerJitter: 1.3,
  foamShade: [0.6, 1.12],
  laceCover: 0.34,
  laceReach: [5, 24],
  lacePatch: [0.1, 0.8],
  edgeCover: 0.8,
  edgeReach: [-0.42, 2],
  edgeWobble: 3,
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
  windHeight: 0.065,
  shorePad: 6,
  padding: 0.5,
} as const;

const MATTE_LIGHT = 'reflectedLight.directDiffuse += irradiance *';
const EVEN_WATER_LIGHT = THREE.ShaderChunk.lights_physical_pars_fragment.replace(MATTE_LIGHT, 'reflectedLight.directDiffuse += saturate(dot(seaLevelUp, directLight.direction)) * directLight.color *');

export const oceanClock = () => performance.now() / 1000;

export function swellAt(x: number, z: number, offshore: number, seconds = oceanClock()): number {
  const coast = THREE.MathUtils.smoothstep(offshore, 0.1, 7) * (1 - THREE.MathUtils.smoothstep(offshore, 53, OCEAN.cutoff));
  const phase = offshore * 0.46 + seconds * 1.52 + 1.5 * Math.sin(x * 0.082 + seconds * 0.19);
  const swell = Math.sin(phase);
  const wind = Math.sin(-0.128 * x + 0.334 * z + seconds * 1.84);
  const height = coast * (OCEAN.waveHeight * (swell + 0.22 * (swell * swell - 0.5)) + OCEAN.windHeight * wind);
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

export const SEA_LIFT_GLSL = `float seaCoast(float offshore) { return smoothstep(0.1, 7.0, offshore) * (1.0 - smoothstep(53.0, ${OCEAN.cutoff.toFixed(1)}, offshore)); }
float seaPhase(vec2 at, float offshore, float seconds) { return offshore * 0.46 + seconds * 1.52 + 1.5 * sin(at.x * 0.082 + seconds * 0.19); }
float seaLift(vec2 at, float offshore, float seconds) {
  float swell = sin(seaPhase(at, offshore, seconds)), wind = sin(dot(at, vec2(-0.128, 0.334)) + seconds * 1.84);
  return max(seaCoast(offshore) * (${OCEAN.waveHeight} * (swell + 0.22 * (swell * swell - 0.5)) + ${OCEAN.windHeight} * wind), -0.012 * max(offshore, 0.0));
}`;

const PACIFIC_VERTEX = `#include <begin_vertex>
vec3 oceanPoint = (modelMatrix * vec4(transformed, 1.0)).xyz;
vOcean = oceanPoint.xz;
vOffshore = aShoreDistance;
float coast = seaCoast(vOffshore), phase = seaPhase(vOcean, vOffshore, uOceanTime);
transformed.y += seaLift(vOcean, vOffshore, uOceanTime);
float swash = 0.48 + 0.31 * sin(phase) + 0.21 * cos(vOcean.x * 0.41 - uOceanTime);
transformed.y += ${OCEAN.washRise} * swash * (1.0 - smoothstep(0.0, 4.5, abs(vOffshore)));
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

export function oceanSurface(size: number, level: number, centreZ: number, coast: Waterline): THREE.Mesh {
  const clock = { value: 0 }, detail = { value: seaMap() };
  const material = new THREE.MeshPhysicalMaterial({
    color: OCEAN.offshoreColour,
    roughness: OCEAN.waterRoughness,
    metalness: OCEAN.waterMetalness,
    clearcoat: 0.045,
    clearcoatRoughness: 0.31,
    ior: 1.333,
  });
  material.customProgramCacheKey = () => 'coast-open-ocean-even';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uOceanTime = clock;
    shader.uniforms.uSeaMap = detail;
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
uniform sampler2D uSeaMap;
vec3 seaLevelUp;`)
      .replace('#include <lights_physical_pars_fragment>', EVEN_WATER_LIGHT)
      .replace('#include <map_fragment>', `#include <map_fragment>
vec2 pixelSea = fwidth(vOcean);
float oceanScale = length(pixelSea);
float swellVisible = 1.0 - smoothstep(0.48, 8.5, oceanScale);
float distanceSea = length(vOceanWorld - cameraPosition);
vec3 oceanViewDir = normalize(cameraPosition - vOceanWorld);
float oceanFresnel = 0.02 + 0.98 * pow(max(1.0 - clamp(oceanViewDir.y, 0.0, 1.0), 0.0), 4.6);
float phase = vOffshore * 0.46 + uOceanTime * 1.52 + 1.5 * sin(vOcean.x * 0.082 + uOceanTime * 0.19);
float swellB = dot(vOcean, vec2(-0.128, 0.334)) + uOceanTime * 1.84;
float swellC = dot(vOcean, vec2(0.41, 0.17)) + uOceanTime * 1.04;
float waveHeight = (sin(phase) * 0.56 + sin(swellB) * 0.24 + sin(swellC) * 0.20) * swellVisible;
${seaLayer(OCEAN.layers[0], 'broad')}
${seaLayer(OCEAN.layers[1], 'chop')}
${seaLayer(OCEAN.layers[2], 'ripple')}
${seaLayer(OCEAN.layers[3], 'wavelet')}
float gust = ${seaTile(OCEAN.gust)}.a;
vec2 seaSlope = broadSlope + chopSlope + rippleSlope + waveletSlope;
float web = texture2D(uSeaMap, (vOcean + chopSlope * ${glsl(OCEAN.foamWarp)} + uOceanTime * vec2(${pair(OCEAN.foamDrift[0])})) / ${glsl(OCEAN.foamMetres[0])}).b * ${glsl(OCEAN.foamShare[0])}
  + texture2D(uSeaMap, (vOcean.yx + uOceanTime * vec2(${pair(OCEAN.foamDrift[1])})) / ${glsl(OCEAN.foamMetres[1])}).b * ${glsl(OCEAN.foamShare[1])};
float shoreBand = 1.0 - smoothstep(11.0, 39.0, vOffshore);
float cycle = fract((phase + ${glsl(OCEAN.breakerJitter)} * (broad.a - 0.5) - 0.5 * PI) / (2.0 * PI));
float breaker = max(exp(-${glsl(OCEAN.breakerFade)} * cycle), smoothstep(${glsl(OCEAN.breakerLead)}, 1.0, cycle));
float cover = shoreBand * breaker * mix(${pair(OCEAN.breakerCover)}, smoothstep(${pair(OCEAN.breakerPatch)}, broad.a));
cover = max(cover, ${glsl(OCEAN.laceCover)} * (1.0 - smoothstep(${pair(OCEAN.laceReach)}, vOffshore)) * smoothstep(${pair(OCEAN.lacePatch)}, chop.a));
cover = max(cover, ${glsl(OCEAN.edgeCover)} * (1.0 - smoothstep(${pair(OCEAN.edgeReach)}, vOffshore + ${glsl(OCEAN.edgeWobble)} * chopSlope.y)));
cover = max(cover, ${glsl(OCEAN.whitecapCover)} * smoothstep(${pair(OCEAN.whitecap)}, dot(vec2(broad.a, chop.a), vec2(${pair(OCEAN.whitecapMix)}))) * smoothstep(${pair(OCEAN.gust.reach)}, gust) * (1.0 - shoreBand));
float soft = mix(${pair(OCEAN.foamSoft)}, smoothstep(${pair(OCEAN.foamSoftScale)}, oceanScale));
float foam = smoothstep(1.0 - cover - soft, 1.0 - cover + soft, web) * smoothstep(${pair(OCEAN.foamFloor)}, cover) * swellVisible;
float facing = -${glsl(OCEAN.facing)} * dot(seaSlope, oceanViewDir.xz);
vec3 depthTint = mix(vec3(0.026, 0.155, 0.172), vec3(0.008, 0.043, 0.092), smoothstep(2.0, 90.0, vOffshore));
vec3 waveTint = depthTint * max(0.34, 0.90 + 0.46 * waveHeight + facing) * mix(${pair(OCEAN.windLane)}, 0.5 * (broad.a + gust));
waveTint += vec3(0.015, 0.088, 0.062) * smoothstep(0.10, 0.84, waveHeight) * shoreBand;
diffuseColor.rgb = mix(waveTint, vec3(${pair(OCEAN.foamColour)}) * mix(${pair(OCEAN.foamShade)}, web), foam);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(${OCEAN.distantRoughness}, roughnessFactor * mix(0.85, 1.25, smoothstep(-0.4, 0.7, waveHeight)), swellVisible) + ${glsl(OCEAN.foamRoughness)} * foam;`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
float oceanSpecular = mix(${OCEAN.waterSpecular}, 1.0, swellVisible);
material.specularColor *= oceanSpecular;
material.specularF90 = mix(oceanSpecular, 1.0, metalnessFactor);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
vec2 wave = vec2(0.024, 0.105) * cos(phase) + vec2(-0.040, 0.059) * cos(swellB) + vec2(0.04, 0.03) * cos(swellC);
wave = -wave * swellVisible - seaSlope * (1.0 - ${glsl(OCEAN.foamCalm)} * foam);
seaLevelUp = normal;
normal = normalize(normal + (viewMatrix * vec4(wave.x, 0.0, wave.y, 0.0)).xyz);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
reflectedLight.indirectSpecular *= mix(0.66, 0.25, oceanFresnel) * (1.0 - ${glsl(OCEAN.foamMatte.sky)} * foam) * vec3(0.56, 0.83, 1.0);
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
#endif`);
  };
  const surface = new THREE.Mesh(swellMesh(size, centreZ, coast), material);
  surface.name = 'Pacific water to the horizon';
  surface.position.set(0, level, centreZ);
  surface.layers.set(UNREFLECTED_LAYER);
  const view = new THREE.Frustum(), clip = new THREE.Matrix4(), bounds = new THREE.Box3();
  surface.geometry.computeBoundingBox();
  surface.onBeforeRender = (_, __, camera) => {
    clock.value = oceanClock();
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
