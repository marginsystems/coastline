import * as THREE from 'three';
import { SHOPFRONT, type ShopStreet, type ShopUnit } from '../../sim/world/shopfronts.ts';
import { SHOP_CATALOG } from '../../sim/world/shop-catalog.ts';
import { ATLAS_TILE, SHOP_INTERIOR } from '../world/open-world/shop-room-tiles.ts';
import { SHOP_SIGN, signCentre, storefrontSign } from '../world/open-world/shop-signs.ts';
import { SHOP_AWNING, awningFrameShape, stripedAwning } from '../world/open-world/shop-awnings.ts';
import type { Block } from '../../sim/world/world.ts';
import { TOWN_SUN } from '../../sim/world/town-weather.ts';

const LOCAL = {
  cell: 24, reach: 70, fade: 18,
  homeReach: 30, home: 0.5,
  channels: 4, texels: 2, maxEntries: 12,
  floor: 3.24, bay: 3.12,
} as const;

const HORIZON = { land: [-0.06, 0.02], sky: [0.16, 0.5] } as const;
const glslFloat = (value: number): string => value.toFixed(3);

type Facade = Pick<Block, 'minX' | 'maxX' | 'minZ' | 'maxZ' | 'height'> & Partial<Pick<Block, 'tone' | 'kind' | 'residence'>>;

export const REFLECTED_SHOPS = {
  samples: 256, styleTexels: 2, channels: 4, door: 0.22, window: 0.9, variation: 0.18, phase: 3.46, maxHeight: 6.5,
} as const;

function displayValue(unit: ShopUnit, u: number): number {
  const { door, window, variation, phase } = REFLECTED_SHOPS;
  for (const bay of unit.bays) {
    if (bay.door && Math.abs(u - bay.door.u) < bay.door.width / 2) return door;
    if (bay.vitrine && Math.abs(u - bay.vitrine.u) < bay.vitrine.width / 2) {
      return window + variation * Math.cos(phase * u + unit.variant);
    }
  }
  return 0;
}

function shopProfiles(street: ShopStreet | undefined, start: number) {
  const { samples, channels } = REFLECTED_SHOPS;
  const addresses = new Map<Facade, number>();
  let next = start;
  if (street) {
    for (const faces of street.faces.values()) next += 1 + faces.size * samples;
    next += street.units.length * REFLECTED_SHOPS.styleTexels;
  }
  const length = next;
  function paint(buffer: Float32Array) {
    if (!street) return;
    let cursor = start;
    for (const [block, faces] of street.faces) {
      const header = cursor++;
      addresses.set(block, header);
      for (const units of faces.values()) {
        const face = units[0]?.face;
        if (!face) continue;
        const nx = Math.round(Math.sin(face.yaw));
        const axis = nx > 0 ? 0 : nx < 0 ? 1 : Math.cos(face.yaw) > 0 ? 2 : 3;
        const strip = cursor;
        cursor += samples;
        buffer[channels * header + axis] = strip;
        for (const unit of units) {
          const style = cursor;
          cursor += REFLECTED_SHOPS.styleTexels;
          const spec = SHOP_CATALOG[unit.type];
          const { mount, overhang } = awningFrameShape(unit);
          const [primary, secondary] = spec.awning;
          buffer.set([spec.fascia, primary, stripedAwning(unit) ? secondary : primary, spec.wall], channels * style);
          const [width] = storefrontSign(unit.width);
          const fraction = 0.5 + (signCentre(unit, width) - unit.u) / unit.width;
          buffer.set([unit.signIndex, width, ATLAS_TILE[unit.type] + fraction, unit.width], channels * (style + 1));
          const scale = samples / face.span;
          const first = Math.max(0, Math.round(samples / 2 + (unit.u - unit.width / 2) * scale));
          const end = Math.min(samples, Math.round(samples / 2 + (unit.u + unit.width / 2) * scale));
          for (let i = first; i < end; i++) {
            const u = (i + 0.5 - samples / 2) / scale;
            buffer.set([style, displayValue(unit, u), unit.u, overhang ? -mount : mount], channels * (strip + i));
          }
        }
      }
    }
  }
  return { addresses, length, paint };
}

export const streetReflection = {
  uFacadeCells: { value: null as THREE.DataTexture | null },
  uFacadeOrigin: { value: new THREE.Vector2() },
  uFacadeRows: { value: 0 },
};

export function reflectionCells(blocks: readonly Facade[], shops?: ShopStreet) {
  const { cell, texels, maxEntries, channels } = LOCAL, margin = LOCAL.reach;
  let left = 0, top = 0, right = 0, bottom = 0;
  for (const block of blocks) {
    left = Math.min(left, block.minX - margin);
    top = Math.min(top, block.minZ - margin);
    right = Math.max(right, block.maxX + margin);
    bottom = Math.max(bottom, block.maxZ + margin);
  }
  const cols = Math.max(1, Math.ceil((right - left) / cell));
  const rows = Math.max(1, Math.ceil((bottom - top) / cell));
  const width = texels * maxEntries * cols;
  const profiles = shopProfiles(shops, width * rows);
  const height = Math.ceil(profiles.length / width);
  const packed = new Float32Array(width * height * channels);
  profiles.paint(packed);
  const count = new Uint8Array(cols * rows);
  let overflow = 0;
  for (const b of blocks) {
    if (b.residence && b.residence.part !== 'main') continue;
    const reach = b.residence ? LOCAL.homeReach : margin;
    const address = profiles.addresses.get(b);
    const tower = b.kind === 'tower';
    const selector = b.residence ? LOCAL.home : address === undefined ? Number(tower) : tower ? -address : address;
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
          b.kind === 'warehouse' ? 0 : b.kind === 'house' ? 0.42 : 1, selector], offset);
      }
    }
  }
  const texture = new THREE.DataTexture(packed, width, height, THREE.RGBAFormat, THREE.FloatType);
  texture.name = 'Malibu local reflection geometry';
  texture.needsUpdate = true;
  return { texture, rows, origin: new THREE.Vector2(left, top), overflow };
}

export function installStreetReflections(blocks: readonly Facade[], shops?: ShopStreet): void {
  const cells = reflectionCells(blocks, shops);
  streetReflection.uFacadeRows.value = cells.rows;
  streetReflection.uFacadeCells.value?.dispose();
  streetReflection.uFacadeCells.value = cells.texture;
  streetReflection.uFacadeOrigin.value.copy(cells.origin);
}

export const LOCAL_REFLECTION_GLSL = `
#ifndef FACADE_SPREAD
#define FACADE_SPREAD 0.0
#endif
uniform highp sampler2D uFacadeCells;
uniform vec2 uFacadeOrigin;
uniform int uFacadeRows;

#ifdef SHOP_DETAILS
uniform sampler2D uOppositeSigns;
uniform sampler2D uOppositeRooms;
uniform float uOppositeReady;
#endif

vec4 facadeData(int index) {
  int width = textureSize(uFacadeCells, 0).x;
  return texelFetch(uFacadeCells, ivec2(index % width, index / width), 0);
}

vec3 shopColour(float rgb) {
  ivec3 c = (ivec3(int(rgb)) >> ivec3(16, 8, 0)) & ivec3(255);
  vec3 srgb = vec3(c) / 255.0;
  return srgb * srgb * (0.7 + 0.3 * srgb);
}

vec3 reflectedShop(vec3 base, float address, vec4 bounds, vec2 face, vec3 target, float day, float warmth, float footprint) {
  vec4 offsets = facadeData(int(abs(address)));
  float strip = face.x > 0.0 ? offsets.x : face.x < 0.0 ? offsets.y : face.y > 0.0 ? offsets.z : offsets.w;
  if (strip < 1.0) return base;
  vec2 tangent = vec2(face.y, -face.x);
  float along = dot(target.xz - (bounds.xy + bounds.zw) * 0.5, tangent);
  float span = dot(bounds.zw - bounds.xy, abs(tangent));
  float index = (along / span + 0.5) * ${REFLECTED_SHOPS.samples.toFixed(1)};
  vec4 profile = facadeData(int(strip) + clamp(int(index), 0, ${REFLECTED_SHOPS.samples - 1}));
  if (profile.x == 0.0) return base;
  vec4 colours = facadeData(int(profile.x));
  float mount = abs(profile.w);
  float lip = mount - (profile.w < 0.0 ? ${SHOPFRONT.overhangFall} : ${SHOPFRONT.awningFall});
  float edge = clamp(footprint * 0.6, 0.045, 0.54);
  float top = mount + ${(SHOP_SIGN.fasciaHeight + SHOPFRONT.fasciaGap - SHOPFRONT.awningMount - SHOP_AWNING.clearance).toFixed(2)};
  float y = target.y;
  float resolution = 1.0 - smoothstep(0.2, 1.8, footprint);
  float phase = (along - profile.z) / ${SHOP_AWNING.stripe};
  float band = 0.5 - 0.5 * cos(phase * 6.283185) * (1.0 - smoothstep(0.06, 0.37, footprint));
  vec3 light = mix(vec3(0.085, 0.072, 0.058), vec3(0.48, 0.59, 0.77) + vec3(2.2, 1.75, 1.30) * warmth, day);
  vec3 sign = shopColour(colours.r) * light;
  vec3 canvas = mix(shopColour(colours.g), shopColour(colours.b), band) * light;
  canvas *= mix(0.42, 1.0, smoothstep(lip - edge, lip + edge, y));
  vec3 paint = sign * 0.38;
  float opening = mix(0.63, profile.y, resolution);
  vec3 display = shopColour(colours.a) * vec3(0.52, 0.37, 0.24) + light * 0.08;
  #ifdef SHOP_DETAILS
    vec4 info = facadeData(int(profile.x) + 1);
    float u = along - profile.z;
    float signHeight = info.y / ${SHOP_SIGN.aspect.toFixed(1)};
    float signCentre = top - ${(SHOP_SIGN.fasciaHeight / 2).toFixed(3)};
    float signOffset = (fract(info.z) - 0.5) * info.w;
    vec2 label = vec2((u - signOffset) / info.y, (y - signCentre) / signHeight);
    if (max(abs(label.x), abs(label.y)) < 0.5) {
      vec2 sheet = vec2(textureSize(uOppositeSigns, 0));
      vec2 tile = vec2(${SHOP_SIGN.cellWidth.toFixed(1)}, ${SHOP_SIGN.cellHeight.toFixed(1)});
      const float cols = ${SHOP_SIGN.columns.toFixed(1)};
      vec2 cell = vec2(mod(info.x, cols), floor(info.x / cols));
      vec2 uv = (cell + 0.5 + vec2(label.x, -label.y) * 0.93) * tile / sheet;
      float level = clamp(log2(max(1.0, footprint * tile.y / signHeight)), 1.0, 4.5);
      vec3 ink = textureLod(uOppositeSigns, vec2(uv.x, 1.0 - uv.y), level).rgb;
      sign = mix(sign, ink * (light + vec3(0.29, 0.23, 0.18) * (1.0 - day)), resolution);
    }
    if (uOppositeReady > 0.5 && y < lip && opening > 0.0) {
      const vec2 tiles = vec2(${SHOP_INTERIOR.atlasCols.toFixed(1)}, ${SHOP_INTERIOR.atlasRows.toFixed(1)});
      float roomIndex = floor(info.z);
      vec2 cell = vec2(mod(roomIndex, tiles.x), floor(roomIndex / tiles.x));
      vec2 uv = vec2(u / info.w + 0.5, 1.0 - y / mount);
      vec2 room = (cell + clamp(uv, 0.08, 0.92)) / tiles;
      float density = float(textureSize(uOppositeRooms, 0).y) / (tiles.y * mount);
      float level = clamp(log2(1.0 + footprint * density), 2.2, 5.0);
      vec3 photo = textureLod(uOppositeRooms, vec2(room.x, 1.0 - room.y), level).rgb;
      display = mix(display, photo * mix(0.92, 0.64, day) + light * 0.036, 0.86);
    }
  #endif
  vec3 frontage = mix(paint, display, opening * smoothstep(${SHOPFRONT.sill} - edge, ${SHOPFRONT.sill} + edge, y));
  float hem = lip - ${SHOPFRONT.valance};
  frontage = mix(frontage, canvas, smoothstep(hem - edge, hem + edge, y));
  frontage = mix(frontage, sign, smoothstep(mount - edge, mount + edge, y));
  return mix(base, frontage, (1.0 - smoothstep(top - edge, top + edge, y)) * resolution);
}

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
      cellIndex.x >= textureSize(uFacadeCells, 0).x || cellIndex.y >= uFacadeRows) return fallback;
  vec2 direction = step(vec2(0.0), ray.xz) * 2.0 - 1.0;
  vec2 inv = direction / max(abs(ray.xz), vec2(0.00001));
  float nearest = reach;
  vec4 facade = vec4(0.0);
  vec4 bounds = vec4(0.0);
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
    float limit = style.w == ${LOCAL.home.toFixed(1)} ? ${LOCAL.homeReach.toFixed(1)} : reach;
    if (hit > 0.6 && hit < nearest && hit < limit && hit < min(exitAt.x, exitAt.y) && y > 0.0 && y < style.x) {
      nearest = hit;
      facade = style;
      bounds = rect;
      face = entry.x > entry.y ? vec2(-direction.x, 0.0) : vec2(0.0, -direction.y);
    }
  }
  if (nearest >= reach) return fallback;
  vec3 target = p + nearest * ray;
  vec2 repetition = vec2(dot(target.xz, abs(face.yx)), target.y) / vec2(${LOCAL.bay}, ${LOCAL.floor});
  vec2 bay = abs(fract(repetition + vec2(facade.y, 0.0)) - 0.5);
  float footprint = max(blur.x, blur.y) + (length(spread) + FACADE_SPREAD) * nearest;
  float w = clamp(0.03 + footprint * 0.18, 0.03, 0.38);
  float aperture = max(bay.x - 0.27, bay.y - 0.30);
  float windows = mix(1.0 - smoothstep(-w, w, aperture), 0.32, smoothstep(0.35, 2.5, footprint)) * facade.z;
  float street = 1.0 - smoothstep(2.6, 3.6, target.y);
  float warmth = max(dot(face, sun), 0.0);
  float overhead = smoothstep(0.0, 1.0, target.y / facade.x);
  vec3 colour = mix(vec3(0.18, 0.19, 0.21), vec3(0.38, 0.31, 0.24), facade.y);
  colour *= vec3(0.43, 0.51, 0.65) + vec3(2.1, 1.6, 1.22) * warmth;
  colour *= 0.5 + 0.5 * overhead;
  float tower = facade.w < 0.0 || facade.w == 1.0 ? 1.0 : 0.0;
  vec3 reflected = mix(colour, vec3(0.043, 0.073, 0.108), windows * (0.82 + 0.18 * tower));
  reflected *= 1.0 - 0.56 * street;
  vec3 lamps = vec3(0.16, 0.082, 0.032) * (windows * 0.32 + street * 0.48);
  vec3 result = mix(reflected * 0.06 + lamps, reflected, day);
  if (abs(facade.w) > 1.0 && target.y < ${REFLECTED_SHOPS.maxHeight.toFixed(1)}) {
    result = reflectedShop(result, facade.w, bounds, face, target, day, warmth, footprint);
  }
  float limit = facade.w == ${LOCAL.home.toFixed(1)} ? ${LOCAL.homeReach.toFixed(1)} : reach;
  coverage = 1.0 - smoothstep(limit - ${LOCAL.fade.toFixed(1)}, limit, nearest);
  return mix(fallback, result, coverage);
}`;

export interface FacadeFinish {
  readonly spread: number;
  readonly treeline: number;
}

const POLISHED: FacadeFinish = { spread: 0, treeline: 1 };

export function vehicleFacadeFallback(material: THREE.MeshStandardMaterial, active: THREE.IUniform<number>, daylight: THREE.IUniform<number>, finish: FacadeFinish = POLISHED): void {
  const previous = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}|street-projection:${finish.spread}:${finish.treeline}`;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    Object.assign(shader.uniforms, streetReflection, { uLocalFallback: active, uVehicleDay: daylight });
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uLocalFallback, uVehicleDay;
#define FACADE_SPREAD ${finish.spread.toFixed(3)}
${LOCAL_REFLECTION_GLSL}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
if (uLocalFallback > 0.0) {
  vec3 eyeRay = inverseTransformDirection(normalize(vViewPosition), viewMatrix);
  vec3 worldN = inverseTransformDirection(normal, viewMatrix);
  vec3 p = cameraPosition - eyeRay * length(vViewPosition);
  float weight;
  vec3 ray = reflect(-eyeRay, worldN);
  vec3 wall = localReflection(p, ray, vec3(0.0), uVehicleDay, weight);
  float skyline = smoothstep(${HORIZON.land.map(glslFloat).join(', ')}, ray.y) * (1.0 - smoothstep(${HORIZON.sky.map(glslFloat).join(', ')}, ray.y));
  float open = mix(1.0, ${glslFloat(finish.treeline)}, skyline * (1.0 - weight));
  float grazing = clamp(1.0 - abs(dot(eyeRay, worldN)), 0.0, 1.0);
  vec3 sheen = mix(material.specularColorBlended, vec3(1.0), pow(max(grazing, 0.0), 5.0));
  float blend = 0.78 * uLocalFallback;
  reflectedLight.indirectSpecular *= (1.0 - blend * weight) * open;
  reflectedLight.indirectSpecular += wall * sheen * blend;
  #ifdef USE_CLEARCOAT
    clearcoatSpecularIndirect *= (1.0 - blend * weight) * open;
    clearcoatSpecularIndirect += wall * (0.04 + 0.96 * pow(max(grazing, 0.0), 5.0)) * blend;
  #endif
}`);
  };
}
