import * as THREE from 'three';
import { UNREFLECTED_LAYER } from '../render/reflection.ts';

export const OCEAN = {
  offshoreColour: 0x164458,
  waterRoughness: 0.25,
  distantRoughness: 0.52,
  waterMetalness: 0.04,
  waterSpecular: 0.88,
  waterEnvIntensity: 0.54,
  directGlintKnee: 0.54,
  directGlintRolloff: 2.1,
  washRise: 0.085,
  microHeight: 0.092,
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

const oceanClock = () => performance.now() / 1000;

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

const PACIFIC_VERTEX = `#include <begin_vertex>
vec3 oceanPoint = (modelMatrix * vec4(transformed, 1.0)).xyz;
vOcean = oceanPoint.xz;
vOffshore = aShoreDistance;
float coast = smoothstep(0.1, 7.0, vOffshore) * (1.0 - smoothstep(53.0, ${OCEAN.cutoff.toFixed(1)}, vOffshore));
float phase = vOffshore * 0.46 + uOceanTime * 1.52 + 1.5 * sin(vOcean.x * 0.082 + uOceanTime * 0.19);
float swell = sin(phase);
float wind = sin(dot(vOcean, vec2(-0.128, 0.334)) + uOceanTime * 1.84);
transformed.y += coast * (${OCEAN.waveHeight} * (swell + 0.22 * (swell * swell - 0.5)) + ${OCEAN.windHeight} * wind);
transformed.y = max(transformed.y, -0.012 * max(vOffshore, 0.0));
float swash = 0.48 + 0.31 * sin(phase) + 0.21 * cos(vOcean.x * 0.41 - uOceanTime);
transformed.y += ${OCEAN.washRise} * swash * (1.0 - smoothstep(0.0, 4.5, abs(vOffshore)));
transformed.z -= 0.24 * coast * cos(phase);
vOceanWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`;

const PACIFIC_NOISE = `
vec2 pacificSlope(vec2 p, vec2 drift, float width) {
  vec2 q = p + drift;
  vec2 cell = floor(q), local = fract(q);
  vec4 x = cell.x + vec4(0.0, 1.0, 0.0, 1.0);
  vec4 y = cell.y + vec4(0.0, 0.0, 1.0, 1.0);
  vec4 v = fract(x * 0.1031 + y * 0.1197);
  v *= v + 34.19;
  v = fract(v * (v + 7.27));
  vec2 w = local * local * (3.0 - 2.0 * local);
  vec2 grad = 6.0 * local * (1.0 - local);
  return grad * vec2(mix(v.y - v.x, v.w - v.z, w.y), mix(v.z - v.x, v.w - v.y, w.x))
    * (1.0 - smoothstep(0.36, 1.48, width));
}
`;

export function oceanSurface(size: number, level: number, centreZ: number, coast: Waterline): THREE.Mesh {
  const clock = { value: 0 };
  const material = new THREE.MeshPhysicalMaterial({
    color: OCEAN.offshoreColour,
    roughness: OCEAN.waterRoughness,
    metalness: OCEAN.waterMetalness,
    clearcoat: 0.045,
    clearcoatRoughness: 0.31,
    ior: 1.333,
    envMapIntensity: OCEAN.waterEnvIntensity,
  });
  material.customProgramCacheKey = () => 'coast-open-ocean-pbr';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uOceanTime = clock;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aShoreDistance;
varying vec2 vOcean;
varying vec3 vOceanWorld;
varying float vOffshore;
uniform float uOceanTime;`)
      .replace('#include <begin_vertex>', PACIFIC_VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vOcean;
varying vec3 vOceanWorld;
varying float vOffshore;
uniform float uOceanTime;
${PACIFIC_NOISE}`)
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
vec2 current = mat2(0.86, -0.51, 0.51, 0.86) * vOcean;
vec2 fizz = pacificSlope(current * 15.8, uOceanTime * vec2(-2.29, 3.48), oceanScale * 13.0);
vec2 capillary = pacificSlope(vOcean * vec2(9.8, 6.16), uOceanTime * vec2(0.88, 2.14), oceanScale * 6.80);
vec2 chop = pacificSlope(vOcean * vec2(0.39, 1.25), vec2(0.12, 0.82) * uOceanTime, oceanScale * 0.89);
vec2 ruffles = pacificSlope(vOcean.yx * vec2(5.41, 2.77), vec2(1.67, -0.25) * uOceanTime, oceanScale * 4.15).yx;
vec2 swellTilt = pacificSlope(vOcean * vec2(0.092, 0.218), vec2(0.0, 0.24) * uOceanTime, oceanScale * 0.16);
float shoreBand = 1.0 - smoothstep(11.0, 39.0, vOffshore);
float bubbles = dot(fizz, vec2(0.41, -0.38)) + dot(capillary, vec2(-0.50, 0.42));
float windRip = chop.y * 0.20 + ruffles.y * 0.16 + swellTilt.x * 0.18 + bubbles * 0.25;
float shoal = smoothstep(0.46, 0.89, sin(phase + windRip) + 0.16 * swellTilt.y - 0.20 * sin(swellC));
float foam = max(shoreBand * shoal, 0.85 * (1.0 - smoothstep(-0.42, 2.0, vOffshore + windRip)));
foam *= mix(1.0, 0.44, smoothstep(0.21, 0.64, swellTilt.x - 0.45 * chop.y));
foam *= swellVisible * smoothstep(0.1, 0.82, 0.58 + 0.33 * chop.x + 0.30 * ruffles.x + 0.39 * swellTilt.y + 0.98 * bubbles);
foam = mix(foam, 0.91, smoothstep(0.64, 1.0, bubbles + 0.29 * ruffles.x) * shoreBand * shoal);
vec3 depthTint = mix(vec3(0.026, 0.155, 0.172), vec3(0.008, 0.043, 0.092), smoothstep(2.0, 90.0, vOffshore));
vec3 waveTint = depthTint * max(0.34, 0.90 + 0.46 * waveHeight + windRip + 0.23 * bubbles);
waveTint += vec3(0.015, 0.088, 0.062) * smoothstep(0.10, 0.84, waveHeight) * shoreBand;
diffuseColor.rgb = mix(waveTint, vec3(0.52, 0.65, 0.68), foam);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(${OCEAN.distantRoughness}, roughnessFactor * mix(0.85, 1.25, smoothstep(-0.4, 0.7, waveHeight)), swellVisible) + 0.28 * foam;`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
float oceanSpecular = mix(${OCEAN.waterSpecular}, 1.0, swellVisible);
material.specularColor *= oceanSpecular;
material.specularF90 = mix(oceanSpecular, 1.0, metalnessFactor);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
vec2 wave = vec2(0.024, 0.105) * cos(phase) + vec2(-0.040, 0.059) * cos(swellB) + vec2(0.04, 0.03) * cos(swellC);
wave = -wave * swellVisible + chop * 0.13 + ruffles * 0.082 + swellTilt * 0.148;
wave += (capillary + fizz * 0.72) * ${OCEAN.microHeight};
normal = normalize(normal + (viewMatrix * vec4(wave.x, 0.0, wave.y, 0.0)).xyz);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
reflectedLight.indirectSpecular *= mix(0.66, 0.25, oceanFresnel) * (1.0 - 0.72 * foam) * vec3(0.56, 0.83, 1.0);
reflectedLight.directSpecular *= 1.0 - 0.82 * foam;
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
    if (!surface.geometry.boundingBox) return;
    bounds.copy(surface.geometry.boundingBox).expandByScalar(OCEAN.padding).applyMatrix4(surface.matrixWorld);
    view.setFromProjectionMatrix(clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    surface.geometry.setDrawRange(0, view.intersectsBox(bounds) ? Infinity : 0);
  };
  return surface;
}
