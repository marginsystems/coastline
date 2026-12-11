import * as THREE from 'three';
import { SHOP_CATALOG, SHOP_TYPES, type InteriorStyle, type ShopType } from '../../../sim/world/shop-catalog.ts';
import { BROKEN_PANE_GLSL, brokenPaneFragment, PANE_BROKEN_ATTRIBUTE } from './town-window-materials.ts';

export const SHOP_INTERIOR = {
  ceiling: 3.05,
  depth: [5.2, 8.4],
  sideRoom: 0.9,
  dayGlow: 0.4,
  nightGlow: 0.95,
} as const;

const STYLE_CODE: Record<InteriorStyle, number> = { shelves: 0, racks: 1, counter: 2, machines: 3, walls: 4 };
const ACCENT: Record<ShopType, number> = {
  bakery: 0, surf: 1, florist: 2, books: 3, pharmacy: 4, hardware: 5, boutique: 6, cafe: 7,
  deli: 8, bikes: 9, records: 10, icecream: 11, gallery: 12, laundromat: 13, market: 14,
};

export const interiorCode = (type: ShopType): number => SHOP_TYPES.indexOf(type) + 1;

const ROOM_GLSL = `
float roomHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 productTint(float h) {
  vec3 a = mix(vec3(0.82, 0.24, 0.2), vec3(0.95, 0.78, 0.3), step(0.2, h));
  a = mix(a, vec3(0.24, 0.52, 0.78), step(0.4, h));
  a = mix(a, vec3(0.92, 0.9, 0.84), step(0.6, h));
  a = mix(a, vec3(0.3, 0.62, 0.38), step(0.8, h));
  return a;
}
float boxEdge(vec2 p, vec2 lo, vec2 hi) {
  vec2 inside = step(lo, p) * step(p, hi);
  return inside.x * inside.y;
}
vec3 shelfWall(vec2 p, vec3 wall, float seed, float fine) {
  float row = floor(p.y / 0.42);
  float within = fract(p.y / 0.42);
  if (p.y < 0.12 || p.y > 2.25) return wall * 0.9;
  float board = step(within, 0.08);
  float slot = floor(p.x / 0.2 + row * 0.37);
  float h = roomHash(vec2(slot, row + seed));
  float tall = mix(0.45, 0.92, roomHash(vec2(slot + 3.1, row)));
  float filled = step(within, tall) * step(0.1, within) * step(0.12, h + 0.2);
  vec3 goods = productTint(h) * mix(0.8, 1.1, roomHash(vec2(slot, row * 7.0)));
  vec3 colour = mix(wall * 0.35, goods, filled * (1.0 - fine));
  colour = mix(colour, mix(goods, wall * 0.5, 0.5), fine);
  return mix(colour, vec3(0.86, 0.84, 0.8), board);
}
vec3 rackWall(vec2 p, vec3 wall, float seed, float accent) {
  vec3 colour = wall;
  if (accent > 9.5) {
    float sleeve = boxEdge(vec2(fract(p.x / 0.36), p.y), vec2(0.06, 1.25), vec2(0.94, 2.25));
    float tile = floor(p.x / 0.36) + floor(p.y / 0.34) * 9.0;
    colour = mix(colour, productTint(roomHash(vec2(tile, seed))), sleeve * step(0.15, fract(p.y / 0.34)));
    float bins = boxEdge(p, vec2(-99.0, 0.0), vec2(99.0, 0.85));
    float record = step(0.18, fract(p.x / 0.05));
    colour = mix(colour, mix(vec3(0.32, 0.22, 0.14), productTint(roomHash(vec2(floor(p.x / 0.05), 2.0))), record * step(0.7, p.y)), bins);
    return colour;
  }
  float rail = boxEdge(p, vec2(-99.0, 1.58), vec2(99.0, 1.63));
  float garment = floor(p.x / 0.11);
  float hang = roomHash(vec2(garment, seed));
  float drop = mix(0.75, 1.05, roomHash(vec2(garment, seed + 4.0)));
  float cloth = step(1.58 - drop, p.y) * step(p.y, 1.58) * step(0.12, fract(p.x / 0.11)) * step(0.18, hang);
  colour = mix(colour, productTint(fract(hang * 3.7)) * 0.85, cloth);
  float upper = boxEdge(vec2(fract(p.x / 1.6), p.y), vec2(0.2, 1.85), vec2(0.8, 2.35));
  colour = mix(colour, wall * 0.75, upper * 0.6);
  return mix(colour, vec3(0.25), rail);
}
vec3 counterWall(vec2 p, vec3 wall, float seed) {
  vec3 colour = wall;
  float board = boxEdge(p, vec2(-1.1, 1.62), vec2(1.1, 2.4));
  float lines = step(0.55, fract(p.y * 9.0)) * step(abs(p.x), 0.95) * step(fract(p.x * 1.3 + seed), 0.8);
  colour = mix(colour, mix(vec3(0.1, 0.11, 0.1), vec3(0.85, 0.83, 0.75), lines * 0.7), board);
  float shelf = boxEdge(vec2(p.x, fract(p.y / 0.36) * 0.36), vec2(-99.0, 0.0), vec2(99.0, 0.03)) * step(0.95, p.y) * step(p.y, 1.5);
  float jar = step(0.4, fract(p.x / 0.14)) * step(fract(p.y / 0.36), 0.6) * step(0.98, p.y) * step(p.y, 1.5) * (1.0 - board);
  colour = mix(colour, productTint(roomHash(vec2(floor(p.x / 0.14), floor(p.y / 0.36) + seed))), jar);
  return mix(colour, vec3(0.3, 0.22, 0.16), shelf);
}
vec3 machineWall(vec2 p, vec3 wall) {
  vec2 cell = vec2(fract(p.x / 0.72), p.y);
  float body = boxEdge(cell, vec2(0.05, 0.0), vec2(0.95, 1.9));
  vec2 door = vec2((cell.x - 0.5) * 0.72, cell.y - (p.y > 0.95 ? 1.42 : 0.48));
  float porthole = step(length(door), 0.22);
  vec3 colour = mix(wall, vec3(0.9, 0.91, 0.92), body);
  colour = mix(colour, vec3(0.22, 0.3, 0.36), porthole * body);
  return mix(colour, vec3(0.55), step(abs(p.y - 0.95), 0.015) * body);
}
vec3 artWall(vec2 p, vec3 wall, float seed, float accent) {
  if (accent < 1.5) {
    float board = floor(p.x / 0.62);
    vec2 local = vec2(fract(p.x / 0.62) - 0.5, (p.y - 1.25) / 0.95);
    float shape = step(length(vec2(local.x / 0.32, local.y)), 1.0);
    return mix(wall, productTint(roomHash(vec2(board, seed))), shape);
  }
  if (accent > 8.5 && accent < 9.5) {
    float bike = floor(p.x / 1.5);
    vec2 local = vec2(fract(p.x / 1.5) * 1.5, p.y - 1.55);
    float ring = abs(length(local - vec2(0.38, 0.0)) - 0.3);
    float other = abs(length(local - vec2(1.12, 0.0)) - 0.3);
    float wheels = step(min(ring, other), 0.025);
    return mix(wall, vec3(0.12), wheels * step(0.25, roomHash(vec2(bike, seed))));
  }
  float frame = floor(p.x / 1.4);
  vec2 local = vec2(fract(p.x / 1.4), p.y);
  float h = roomHash(vec2(frame, seed));
  float outer = boxEdge(local, vec2(0.18, 1.0), vec2(0.82, mix(1.9, 2.2, h)));
  float inner = boxEdge(local, vec2(0.22, 1.05), vec2(0.78, mix(1.85, 2.15, h)));
  vec3 art = mix(productTint(h), productTint(fract(h * 5.3)), step(0.5, local.y * 1.3 - local.x + h));
  return mix(mix(wall, vec3(0.15), outer), art, inner);
}
`;

export function shopInteriorMaterial() {
  const glow: { value: number } = { value: SHOP_INTERIOR.dayGlow };
  const walls = SHOP_TYPES.map((type) => new THREE.Color(SHOP_CATALOG[type].wall));
  const styles = SHOP_TYPES.map((type) => STYLE_CODE[SHOP_CATALOG[type].interior]);
  const accents = SHOP_TYPES.map((type) => ACCENT[type]);
  const material = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.9, metalness: 0 });
  material.customProgramCacheKey = () => 'malibu-shop-interior';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uInteriorGlow = glow;
    shader.uniforms.uRoomWalls = { value: walls };
    shader.uniforms.uRoomStyles = { value: styles };
    shader.uniforms.uRoomAccents = { value: accents };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float ${PANE_BROKEN_ATTRIBUTE};
varying float vPaneBroken;
varying vec2 vRoomUv;
varying vec3 vRoomWorld;
varying vec3 vRoomCentre;
varying vec3 vRoomRight;
varying vec3 vRoomOut;
varying vec3 vRoomSize;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vPaneBroken = ${PANE_BROKEN_ATTRIBUTE};
vRoomUv = uv;
vec4 roomPos = vec4(transformed, 1.0);
vec4 roomCentre = vec4(0.0, 0.0, 0.0, 1.0);
vRoomRight = vec3(1.0, 0.0, 0.0);
vRoomOut = vec3(0.0, 0.0, 1.0);
vRoomSize = vec3(1.0);
#ifdef USE_INSTANCING
  roomPos = instanceMatrix * roomPos;
  roomCentre = instanceMatrix * roomCentre;
  vRoomRight = normalize(instanceMatrix[0].xyz);
  vRoomOut = normalize(instanceMatrix[2].xyz);
  vRoomSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
#endif
vRoomWorld = (modelMatrix * roomPos).xyz;
vRoomCentre = (modelMatrix * roomCentre).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uInteriorGlow;
uniform vec3 uRoomWalls[${SHOP_TYPES.length}];
uniform float uRoomStyles[${SHOP_TYPES.length}];
uniform float uRoomAccents[${SHOP_TYPES.length}];
varying float vPaneBroken;
varying vec2 vRoomUv;
varying vec3 vRoomWorld;
varying vec3 vRoomCentre;
varying vec3 vRoomRight;
varying vec3 vRoomOut;
varying vec3 vRoomSize;
${BROKEN_PANE_GLSL}
${ROOM_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
int roomType = int(clamp(floor(vRoomSize.z + 0.5) - 1.0, 0.0, ${(SHOP_TYPES.length - 1).toFixed(1)}));
vec3 wall = uRoomWalls[0];
float style = 0.0;
float accent = 0.0;
for (int i = 0; i < ${SHOP_TYPES.length}; i++) {
  if (i == roomType) { wall = uRoomWalls[i]; style = uRoomStyles[i]; accent = uRoomAccents[i]; }
}
float seed = roomHash(vRoomCentre.xz * 0.37);
float halfWidth = vRoomSize.x * 0.5 + ${SHOP_INTERIOR.sideRoom.toFixed(2)};
float depth = mix(${SHOP_INTERIOR.depth[0].toFixed(2)}, ${SHOP_INTERIOR.depth[1].toFixed(2)}, seed);
vec3 local = vec3(dot(vRoomWorld - vRoomCentre, vRoomRight), vRoomWorld.y, 0.0);
vec3 ray = vRoomWorld - cameraPosition;
vec3 dir = normalize(vec3(dot(ray, vRoomRight), ray.y, dot(ray, vRoomOut)));
dir.z = min(dir.z, -0.04);
float tSide = ((dir.x > 0.0 ? halfWidth : -halfWidth) - local.x) / (abs(dir.x) > 1e-4 ? dir.x : 1e-4);
float tFloor = dir.y < 0.0 ? (0.0 - local.y) / dir.y : (${SHOP_INTERIOR.ceiling.toFixed(2)} - local.y) / max(dir.y, 1e-4);
float tBack = (-depth - local.z) / dir.z;
float tCounter = (-depth * 0.52 - local.z) / dir.z;
float t = min(min(tSide, tFloor), tBack);
vec3 hit = local + dir * t;
vec3 roomColour;
float lightFall = 1.0;
vec2 footprint = fwidth(vRoomUv) * vRoomSize.xy;
float fine = smoothstep(0.015, 0.06, max(footprint.x, footprint.y));
if (t == tBack) {
  vec2 p = vec2(hit.x, hit.y);
  if (style < 0.5) roomColour = shelfWall(p, wall, seed, fine);
  else if (style < 1.5) roomColour = rackWall(p, wall, seed, accent);
  else if (style < 2.5) roomColour = counterWall(p, wall, seed);
  else if (style < 3.5) roomColour = machineWall(p, wall);
  else roomColour = artWall(p, wall, seed, accent);
  lightFall = 0.82;
} else if (t == tSide) {
  vec2 p = vec2(-hit.z, hit.y);
  roomColour = style < 0.5 ? shelfWall(p, wall, seed + 9.0, fine) : style < 1.5 ? rackWall(p, wall, seed + 9.0, accent) : wall * 0.92;
  lightFall = 0.88;
} else if (dir.y < 0.0) {
  vec2 tile = floor(vec2(hit.x, hit.z) / (style > 2.5 ? 0.5 : 0.9));
  float checker = mod(tile.x + tile.y, 2.0);
  vec3 floorTone = style > 1.5 && style < 2.5 ? vec3(0.42, 0.3, 0.2) : vec3(0.62, 0.6, 0.56);
  roomColour = floorTone * mix(0.86, 1.04, checker * (1.0 - fine)) * mix(0.75, 1.0, smoothstep(0.0, 1.4, -hit.z));
} else {
  vec2 panel = fract(vec2(hit.x / 1.6, hit.z / 1.8));
  float lamp = boxEdge(panel, vec2(0.25, 0.3), vec2(0.75, 0.7)) * (1.0 - fine * 0.5);
  roomColour = mix(wall * 0.8, vec3(2.4, 2.3, 2.1), lamp);
}
if (style > 1.5 && style < 2.5 && tCounter > 0.0 && tCounter < t) {
  vec3 front = local + dir * tCounter;
  if (front.y < 1.05 && abs(front.x) < halfWidth * 0.75) {
    roomColour = mix(vec3(0.36, 0.26, 0.18), vec3(0.85, 0.82, 0.76), step(0.96, front.y));
    roomColour = mix(roomColour, vec3(0.7, 0.75, 0.78), boxEdge(front.xy, vec2(-0.5, 1.05), vec2(0.4, 1.05)));
    lightFall = 0.95;
  }
}
if (style < 0.5 && tCounter > 0.0 && tCounter < t) {
  vec3 front = local + dir * tCounter;
  if (front.y < 1.45 && abs(front.x) < halfWidth * 0.55) {
    roomColour = shelfWall(vec2(front.x, front.y + 0.4), wall, seed + 5.0, fine) * 0.95;
  }
}
float aisle = clamp(1.0 - t * 0.045, 0.55, 1.0);
vec3 interior = roomColour * aisle * lightFall;
interior = mix(interior, wall * 0.7, fine * 0.35);
vec2 edge = min(vRoomUv, 1.0 - vRoomUv) * vRoomSize.xy;
interior *= mix(0.45, 1.0, smoothstep(0.0, 0.14, min(edge.x, edge.y)));
diffuseColor.rgb = interior * 0.08;
${brokenPaneFragment('vRoomUv')}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance = interior * uInteriorGlow * (1.0 - vPaneBroken);`);
  };
  return { material, glow };
}
