import * as THREE from 'three';
import type { Block } from '../../sim/world/world.ts';
import { TOWN_SUN } from '../../sim/world/town-weather.ts';

const LOCAL = {
  cell: 24, reach: 70, fade: 52,
  channels: 4, texels: 2, maxEntries: 12,
  floor: 3.24, bay: 3.12,
} as const;

type Facade = Pick<Block, 'minX' | 'maxX' | 'minZ' | 'maxZ' | 'height'> & Partial<Pick<Block, 'tone' | 'kind'>>;

export const streetReflection = {
  uFacadeCells: { value: null as THREE.DataTexture | null },
  uFacadeOrigin: { value: new THREE.Vector2() },
};

export function reflectionCells(blocks: readonly Facade[]) {
  const { cell, reach, texels, maxEntries, channels } = LOCAL;
  let left = 0, top = 0, right = 0, bottom = 0;
  for (const block of blocks) {
    left = Math.min(left, block.minX - reach);
    top = Math.min(top, block.minZ - reach);
    right = Math.max(right, block.maxX + reach);
    bottom = Math.max(bottom, block.maxZ + reach);
  }
  const cols = Math.max(1, Math.ceil((right - left) / cell));
  const rows = Math.max(1, Math.ceil((bottom - top) / cell));
  const width = texels * maxEntries * cols;
  const packed = new Float32Array(width * rows * channels);
  const count = new Uint8Array(cols * rows);
  let overflow = 0;
  for (const b of blocks) {
    const i0 = Math.floor((b.minX - left - reach) / cell);
    const i1 = Math.floor((b.maxX - left + reach) / cell);
    const j0 = Math.floor((b.minZ - top - reach) / cell);
    const j1 = Math.floor((b.maxZ - top + reach) / cell);
    for (let j = Math.max(0, j0); j <= Math.min(j1, rows - 1); j++) {
      const z = top + j * cell;
      const dz = Math.max(0, b.minZ - z - cell, z - b.maxZ);
      for (let i = Math.max(0, i0); i <= Math.min(i1, cols - 1); i++) {
        const x = left + i * cell;
        const dx = Math.max(0, b.minX - x - cell, x - b.maxX);
        if (dx * dx + dz * dz >= reach * reach) continue;
        const slot = j * cols + i;
        const entry = count[slot] ?? 0;
        if (entry >= maxEntries) {
          overflow++;
          continue;
        }
        count[slot] = entry + 1;
        const offset = (slot * maxEntries + entry) * texels * channels;
        packed.set([b.minX, b.minZ, b.maxX, b.maxZ, b.height, b.tone ?? 0.5,
          b.kind === 'warehouse' ? 0 : b.kind === 'house' ? 0.42 : 1, b.kind === 'tower' ? 1 : 0], offset);
      }
    }
  }
  const texture = new THREE.DataTexture(packed, width, rows, THREE.RGBAFormat, THREE.FloatType);
  texture.name = 'Malibu local reflection geometry';
  texture.needsUpdate = true;
  return { texture, origin: new THREE.Vector2(left, top), overflow };
}

export function installStreetReflections(blocks: readonly Facade[]): void {
  const cells = reflectionCells(blocks);
  streetReflection.uFacadeCells.value?.dispose();
  streetReflection.uFacadeCells.value = cells.texture;
  streetReflection.uFacadeOrigin.value.copy(cells.origin);
}

export const LOCAL_REFLECTION_GLSL = `
uniform highp sampler2D uFacadeCells;
uniform vec2 uFacadeOrigin;

vec3 localReflection(vec3 p, vec3 ray, vec3 fallback, float day, out float coverage) {
  coverage = 0.0;
  const int stride = ${LOCAL.texels * LOCAL.maxEntries};
  const float reach = ${LOCAL.reach.toFixed(1)};
  const vec2 sun = vec2(${TOWN_SUN[0].toFixed(6)}, ${TOWN_SUN[2].toFixed(6)});
  vec2 blur = fwidth(p.xz);
  vec3 spread = fwidth(ray);
  ivec2 cellIndex = ivec2(floor((p.xz - uFacadeOrigin) / ${LOCAL.cell.toFixed(1)}));
  cellIndex.x *= stride;
  if (any(lessThan(cellIndex, ivec2(0))) ||
      any(greaterThanEqual(cellIndex, textureSize(uFacadeCells, 0)))) return fallback;
  vec2 direction = step(vec2(0.0), ray.xz) * 2.0 - 1.0;
  vec2 inv = direction / max(abs(ray.xz), vec2(0.00001));
  float nearest = reach;
  vec4 facade = vec4(0.0);
  vec2 face = vec2(0.0);
  for (int i = 0; i < ${LOCAL.maxEntries}; i++) {
    ivec2 slot = cellIndex + ivec2(i * ${LOCAL.texels}, 0);
    vec4 style = texelFetch(uFacadeCells, slot + ivec2(1, 0), 0);
    if (style.x <= 0.0) break;
    vec4 rect = texelFetch(uFacadeCells, slot, 0);
    vec4 t = (rect - p.xzxz) * inv.xyxy;
    vec2 entry = min(t.xy, t.zw);
    vec2 exitAt = max(t.xy, t.zw);
    float hit = max(entry.x, entry.y);
    float y = p.y + hit * ray.y;
    if (hit > 0.6 && hit < nearest && hit < min(exitAt.x, exitAt.y) && y > 0.0 && y < style.x) {
      nearest = hit;
      facade = style;
      face = -direction * step(entry.yx, entry);
    }
  }
  if (nearest >= reach) return fallback;
  vec3 target = p + nearest * ray;
  vec2 repetition = vec2(dot(target.xz, abs(face.yx)), target.y) / vec2(${LOCAL.bay}, ${LOCAL.floor});
  vec2 bay = abs(fract(repetition + vec2(facade.y, 0.0)) - 0.5);
  float footprint = max(blur.x, blur.y) + length(spread) * nearest;
  float w = clamp(0.03 + footprint * 0.18, 0.03, 0.38);
  float aperture = max(bay.x - 0.27, bay.y - 0.30);
  float windows = mix(1.0 - smoothstep(-w, w, aperture), 0.32, smoothstep(0.35, 2.5, footprint)) * facade.z;
  float street = 1.0 - smoothstep(2.6, 3.6, target.y);
  float warmth = max(dot(face, sun), 0.0);
  float overhead = smoothstep(0.0, 1.0, target.y / facade.x);
  vec3 colour = mix(vec3(0.18, 0.19, 0.21), vec3(0.38, 0.31, 0.24), facade.y);
  colour *= vec3(0.43, 0.51, 0.65) + vec3(2.1, 1.6, 1.22) * warmth;
  colour *= 0.5 + 0.5 * overhead;
  vec3 reflected = mix(colour, vec3(0.043, 0.073, 0.108), windows * (0.82 + 0.18 * facade.w));
  reflected *= 1.0 - 0.56 * street;
  vec3 lamps = vec3(0.16, 0.082, 0.032) * (windows * 0.32 + street * 0.48);
  vec3 result = mix(reflected * 0.06 + lamps, reflected, day);
  coverage = 1.0 - smoothstep(${LOCAL.fade.toFixed(1)}, reach, nearest);
  return mix(fallback, result, coverage);
}`;

export function vehicleFacadeFallback(material: THREE.MeshStandardMaterial, active: THREE.IUniform<number>): void {
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}|street-projection`;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    Object.assign(shader.uniforms, streetReflection, { uLocalFallback: active });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uLocalFallback;
${LOCAL_REFLECTION_GLSL}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
if (uLocalFallback > 0.0) {
  vec3 eyeRay = inverseTransformDirection(normalize(vViewPosition), viewMatrix);
  vec3 worldN = inverseTransformDirection(normal, viewMatrix);
  vec3 p = cameraPosition - eyeRay * length(vViewPosition);
  float weight;
  vec3 wall = localReflection(p, reflect(-eyeRay, worldN), vec3(0.0), 1.0, weight);
  float grazing = clamp(1.0 - abs(dot(eyeRay, worldN)), 0.0, 1.0);
  vec3 sheen = mix(material.specularColorBlended, vec3(1.0), pow(max(grazing, 0.0), 5.0));
  float blend = 0.78 * uLocalFallback;
  reflectedLight.indirectSpecular *= 1.0 - blend * weight;
  reflectedLight.indirectSpecular += wall * sheen * blend;
  #ifdef USE_CLEARCOAT
    clearcoatSpecularIndirect *= 1.0 - blend * weight;
    clearcoatSpecularIndirect += wall * (0.04 + 0.96 * pow(max(grazing, 0.0), 5.0)) * blend;
  #endif
}`);
  };
}
