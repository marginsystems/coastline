import * as THREE from 'three';
import { PIER_LIGHT_FRAGMENT, PIER_LIGHT_SHADER, pierLightUniforms, receivesPierLight } from './pier-lights.ts';
import { neonBounceUniforms } from './neon-bounce.ts';
import { NEON_BOUNCE_FRAGMENT, NEON_BOUNCE_SHADER } from './neon-bounce-shader.ts';
import { STREET_BOUNCE, streetLight } from './street-light.ts';
import { streetProbeUniforms } from './street-probes.ts';
import { STREET_PROBE_SHADER } from './street-probe-shader.ts';
import { releaseAfterUpload } from './texture-release.ts';
import { TOWN_SUN } from '../../sim/world/town-weather.ts';

export const BUILDING_SUN = {
  files: ['models/scenery/malibu-building-sun.atlas', 'models/scenery/malibu-building-sun-2.atlas'],
  metres: 36,
  tile: 170,
  guard: 2,
  comparisonBias: 0.035,
  planeSlopeLimit: 16.0,
  shadeFloor: 0.035,
  penumbraGap: [1.2, 48.0],
} as const;

const sources = new WeakSet<THREE.Mesh>();

export function buildingSunSource<T extends THREE.Mesh>(mesh: T): T {
  sources.add(mesh);
  return mesh;
}

export const isBuildingSunSource = (mesh: THREE.Mesh): boolean => sources.has(mesh);

export const BUILDING_SUN_DIRECTION = new THREE.Vector3(...TOWN_SUN);
export const BUILDING_SUN_RIGHT = new THREE.Vector3(0, 1, 0).cross(BUILDING_SUN_DIRECTION).normalize();
export const BUILDING_SUN_UP = BUILDING_SUN_DIRECTION.clone().cross(BUILDING_SUN_RIGHT);

const vector = ({ x, y, z }: THREE.Vector3): string => `vec3(${x.toFixed(9)}, ${y.toFixed(9)}, ${z.toFixed(9)})`;
const inner = BUILDING_SUN.tile - 2 * BUILDING_SUN.guard;
const stepMetres = BUILDING_SUN.metres / inner;

export const BUILDING_SUN_SHADER = `
uniform sampler2D uStreetSky;
uniform vec4 uStreetExtent;
uniform float uStreetDay;
uniform sampler2D uBuildingSunPages;
uniform highp usampler2D uBuildingSunDepth;
uniform vec4 uBuildingSunGrid;
uniform float uBuildingSunDepthStep;
const vec3 buildingSunDirection = ${vector(BUILDING_SUN_DIRECTION)};
const vec3 buildingSunRight = ${vector(BUILDING_SUN_RIGHT)};
const vec3 buildingSunUp = ${vector(BUILDING_SUN_UP)};

float blockerGap(ivec2 pixel, float referenceDepth) {
  float encoded = float(texelFetch(uBuildingSunDepth, pixel, 0).r);
  return max(0.0, (encoded - 1.0) * uBuildingSunDepthStep - referenceDepth) * step(0.5, encoded);
}
float buildingSunTap(ivec2 pixel, float referenceDepth) {
  return step(blockerGap(pixel, referenceDepth), 0.0);
}

float buildingSunVisibility(vec3 worldPoint, vec3 surfaceNormal) {
  if (uBuildingSunDepthStep <= 0.0) return 1.0;
  float facing = dot(surfaceNormal, buildingSunDirection);
  if (facing <= 0.0) return 1.0;
  vec2 cell = vec2(dot(worldPoint, buildingSunRight), dot(worldPoint, buildingSunUp)) / ${BUILDING_SUN.metres.toFixed(1)};
  vec2 page = floor(cell) - uBuildingSunGrid.xy;
  if (any(lessThan(page, vec2(0.0))) || any(greaterThanEqual(page, uBuildingSunGrid.zw))) return 1.0;
  vec4 slot = texelFetch(uBuildingSunPages, ivec2(page), 0);
  if (slot.w < 0.5) return 1.0;

  vec2 texel = fract(cell) * ${inner.toFixed(1)} + ${(BUILDING_SUN.guard - 0.5).toFixed(1)};
  ivec2 base = ivec2(slot.xy + floor(texel));
  vec2 weight = fract(texel);
  vec2 slope = -vec2(dot(surfaceNormal, buildingSunRight), dot(surfaceNormal, buildingSunUp)) / facing;
  slope = clamp(slope, -${BUILDING_SUN.planeSlopeLimit.toFixed(1)}, ${BUILDING_SUN.planeSlopeLimit.toFixed(1)}) * ${stepMetres.toFixed(9)};
  float depth = dot(worldPoint, buildingSunDirection) - slot.z + ${BUILDING_SUN.comparisonBias} - dot(weight, slope);
  vec4 gaps = vec4(blockerGap(base, depth), blockerGap(base + ivec2(1, 0), depth + slope.x),
    blockerGap(base + ivec2(0, 1), depth + slope.y), blockerGap(base + ivec2(1, 1), depth + slope.x + slope.y));
  vec4 visible = step(gaps, vec4(0.0));
  float centerVis = mix(mix(visible.x, visible.y, weight.x), mix(visible.z, visible.w, weight.x), weight.y);
  float separation = dot(gaps, vec4(1.0)) / max(1.0, 4.0 - dot(visible, vec4(1.0)));
  float diffusion = smoothstep(${BUILDING_SUN.penumbraGap.map(value => value.toFixed(1)).join(', ')}, separation);
  float penumbra = (
    buildingSunTap(base + ivec2(-1, -1), depth - slope.x - slope.y) +
    buildingSunTap(base + ivec2(2, -1), depth + slope.x * 2.0 - slope.y) +
    buildingSunTap(base + ivec2(-1, 2), depth - slope.x + slope.y * 2.0) +
    buildingSunTap(base + ivec2(2, 2), depth + slope.x * 2.0 + slope.y * 2.0)
  ) * 0.25;
  return mix(${BUILDING_SUN.shadeFloor}, 1.0, mix(centerVis, penumbra, 0.08 + 0.39 * diffusion));
}
`;

interface BuildingSunAtlas {
  readonly width: number;
  readonly height: number;
  readonly minimum: readonly [number, number];
  readonly cells: readonly [number, number];
  readonly depthStep: number;
  readonly basis: readonly (readonly [number, number, number])[];
  readonly pages: readonly (readonly [x: number, y: number, pixelX: number, pixelY: number, depthOrigin: number])[];
}

function sunDepthTexture(depth: Uint16Array, width: number, height: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(depth, width, height, THREE.RedIntegerFormat, THREE.UnsignedShortType);
  texture.needsUpdate = true;
  return releaseAfterUpload(texture);
}

const standardMaterials = new WeakMap<THREE.Material, { pier: boolean }>();
const uBuildingSunPages = { value: null as THREE.DataTexture | null };
const uBuildingSunDepth = { value: sunDepthTexture(new Uint16Array(1), 1, 1) };
const uBuildingSunGrid = { value: new THREE.Vector4() };
const uBuildingSunDepthStep = { value: 0 };
export const buildingSunUniforms = { uBuildingSunPages, uBuildingSunDepth, uBuildingSunGrid, uBuildingSunDepthStep };

const directStart = 'getDirectionalLightInfo( directionalLight, directLight );';
const directFilter = 'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap';
const directionalEnd = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';

function buildingSunLights(): string {
  const source = THREE.ShaderChunk.lights_fragment_begin;
  const start = source.indexOf(directStart);
  const filter = source.indexOf(directFilter, start);
  const end = source.indexOf(directionalEnd, filter);
  if (start < 0 || filter < 0 || end < 0) throw new Error('Could not attach the Malibu bake to the directional light');
  const directional = source.slice(start, end)
    .replace(directStart, `${directStart}
      float lightVisibility = directLight.visible
        ? buildingSunVisibility(vBuildingSunWorld, streetNormal) : 1.0;`)
    .replace(directFilter, 'float localSun = ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap')
    .replace('vDirectionalShadowCoord[ i ] ) : 1.0;\n\t\t#endif',
      'vDirectionalShadowCoord[ i ] ) : 1.0;\n lightVisibility *= localSun;\n streetContact = max(streetContact, 1.0 - localSun);\n #endif\n directLight.color *= lightVisibility;');
  return `${source.slice(0, start)}${directional}${source.slice(end)}`;
}

function applyBuildingSun(material: THREE.MeshStandardMaterial, pier: boolean): void {
  const current = standardMaterials.get(material);
  if (current) {
    if (pier && !current.pier) {
      current.pier = true;
      material.needsUpdate = true;
    }
    return;
  }
  const lighting = { pier };
  standardMaterials.set(material, lighting);
  const previous = material.onBeforeCompile;
  const programKey = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${programKey}|building-sun${lighting.pier ? '|pier' : ''}`;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    const { pier } = lighting;
    if (pier) Object.assign(shader.uniforms, pierLightUniforms);
    Object.assign(shader.uniforms, buildingSunUniforms, streetLight, neonBounceUniforms, streetProbeUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBuildingSunWorld;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 buildingSunPoint = vec4(transformed, 1.0);
        #ifdef USE_BATCHING
          buildingSunPoint = batchingMatrix * buildingSunPoint;
        #endif
        #ifdef USE_INSTANCING
          buildingSunPoint = instanceMatrix * buildingSunPoint;
        #endif
        vBuildingSunWorld = (modelMatrix * buildingSunPoint).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vBuildingSunWorld;\n${BUILDING_SUN_SHADER}\n${STREET_PROBE_SHADER}\n${NEON_BOUNCE_SHADER}\n${pier ? PIER_LIGHT_SHADER : ''}`)
      .replace('#include <lights_fragment_begin>', 'float streetContact = 0.0;\nvec3 streetNormal = inverseTransformDirection(nonPerturbedNormal, viewMatrix);\n' + buildingSunLights())
      .replace('#include <aomap_fragment>', `${STREET_BOUNCE}\n${NEON_BOUNCE_FRAGMENT}\n${pier ? PIER_LIGHT_FRAGMENT : ''}`);
  };
  material.needsUpdate = true;
}

export function receiveBuildingSun(group: THREE.Object3D, visitsPier = false): void {
  group.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (material instanceof THREE.MeshStandardMaterial && !material.userData.skipBuildingSun) {
        applyBuildingSun(material, visitsPier || receivesPierLight(material));
      }
    }
  });
}

export function unpackBuildingSun(buffer: ArrayBuffer): { atlas: BuildingSunAtlas; depth: Uint16Array } {
  const view = new DataView(buffer);
  const headerSize = view.getUint32(0, true);
  const atlas = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, headerSize))) as BuildingSunAtlas;
  const offset = 4 + headerSize;
  const count = atlas.width * atlas.height;
  if (buffer.byteLength - offset !== count * 2) throw new Error('Building shadow bake has an unexpected size');
  const depth = new Uint16Array(buffer, offset - offset % 2, count);
  let i = 0;
  for (let y = 0; y < atlas.height; y++) {
    let previous = 0;
    for (let x = 0; x < atlas.width; x++) {
      previous = (previous + view.getInt16(offset + i * 2, true)) & 0xffff;
      depth[i++] = previous;
    }
  }
  return { atlas, depth };
}

let loadingAtlas: Promise<void> | undefined;

export function loadBuildingSun(): Promise<void> {
  loadingAtlas ??= (async () => {
    const pieces = await Promise.all(BUILDING_SUN.files.map(async (url) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Building shadow bake HTTP ${response.status}`);
      return response.arrayBuffer();
    }));
    const stream = new Blob(pieces).stream().pipeThrough(new DecompressionStream('gzip'));
    const buffer = await new Response(stream).arrayBuffer();
    const { atlas, depth } = unpackBuildingSun(buffer);

    const [width, height] = atlas.cells;
    const pages = new Float32Array(width * height * 4);
    for (const [x, y, pixelX, pixelY, start] of atlas.pages) {
      const index = 4 * ((y - atlas.minimum[1]) * width + x - atlas.minimum[0]);
      pages.set([pixelX, pixelY, start, 1], index);
    }
    const pageMap = releaseAfterUpload(new THREE.DataTexture(pages, width, height, THREE.RGBAFormat, THREE.FloatType));
    const depthMap = sunDepthTexture(depth, atlas.width, atlas.height);
    pageMap.name = 'Malibu building shadow atlas page table';
    depthMap.name = 'Malibu building shadows from Blender Cycles';
    pageMap.needsUpdate = true;
    uBuildingSunPages.value = pageMap;
    uBuildingSunDepth.value.dispose();
    uBuildingSunDepth.value = depthMap;
    uBuildingSunGrid.value.set(...atlas.minimum, ...atlas.cells);
    uBuildingSunDepthStep.value = atlas.depthStep;
  })();
  return loadingAtlas;
}
