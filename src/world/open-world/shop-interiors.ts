import * as THREE from 'three';
import { SHOP_CATALOG, SHOP_TYPES, type ShopType } from '../../../sim/world/shop-catalog.ts';
import { BROKEN_PANE_GLSL, brokenPaneFragment, PANE_BROKEN_ATTRIBUTE } from './town-window-materials.ts';

export const SHOP_INTERIOR = {
  atlasUrl: 'textures/shop-rooms.webp',
  atlasCols: 4,
  atlasRows: 4,
  ceiling: 3.1,
  depth: [4.2, 5.6],
  sideRoom: 0.7,
  dayGlow: 0.57,
  nightGlow: 0.82,
  parallaxStrength: 0.52,
  glassSpecularTint: [0.64, 0.82, 0.96],
} as const;

export const ATLAS_TILE: Record<ShopType, number> = {
  cafe: 0, boutique: 1, hardware: 2, laundromat: 3,
  bakery: 4, deli: 5, icecream: 6, surf: 7,
  bikes: 8, gallery: 9, books: 10, pharmacy: 11,
  market: 12, florist: 13, records: 14,
};

export const interiorCode = (type: ShopType): number => SHOP_TYPES.indexOf(type) + 1;

function loadRoomAtlas(hasAtlas: THREE.IUniform<number>): THREE.Texture | null {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null;
  const texture = new THREE.TextureLoader().load(
    SHOP_INTERIOR.atlasUrl,
    () => { hasAtlas.value = 1; },
    undefined,
    () => { hasAtlas.value = 0; },
  );
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = 8;
  return texture;
}

const ROOM_PARALLAX_GLSL = `
float roomHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

vec2 roomAtlasUv(vec2 roomUv, float tileIndex, float flipX) {
  float col = mod(tileIndex, ${SHOP_INTERIOR.atlasCols.toFixed(1)});
  float row = floor(tileIndex / ${SHOP_INTERIOR.atlasCols.toFixed(1)});
  vec2 clamped = clamp(roomUv, vec2(0.015), vec2(0.985));
  float ux = flipX > 0.5 ? (1.0 - clamped.x) : clamped.x;
  float u = (col + ux) / ${SHOP_INTERIOR.atlasCols.toFixed(1)};
  float v = 1.0 - (row + 1.0 - clamped.y) / ${SHOP_INTERIOR.atlasRows.toFixed(1)};
  return vec2(u, v);
}
`;

export function shopInteriorMaterial() {
  const glow: { value: number } = { value: SHOP_INTERIOR.dayGlow };
  const walls = SHOP_TYPES.map((type) => new THREE.Color(SHOP_CATALOG[type].wall));
  const tiles = SHOP_TYPES.map((type) => ATLAS_TILE[type]);
  const hasAtlas: THREE.IUniform<number> = { value: 0 };
  const atlas = loadRoomAtlas(hasAtlas);
  const material = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.86, metalness: 0 });
  material.customProgramCacheKey = () => 'malibu-shop-interior';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uInteriorGlow = glow;
    shader.uniforms.uRoomWalls = { value: walls };
    shader.uniforms.uRoomTiles = { value: tiles };
    shader.uniforms.uRoomAtlas = { value: atlas };
    shader.uniforms.uHasAtlas = hasAtlas;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float ${PANE_BROKEN_ATTRIBUTE};
varying float vPaneBroken;
varying vec2 vRoomUv;
varying vec3 vRoomWorld;
flat varying vec3 vRoomCentre;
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
uniform float uRoomTiles[${SHOP_TYPES.length}];
uniform sampler2D uRoomAtlas;
uniform float uHasAtlas;
varying float vPaneBroken;
varying vec2 vRoomUv;
varying vec3 vRoomWorld;
flat varying vec3 vRoomCentre;
varying vec3 vRoomRight;
varying vec3 vRoomOut;
varying vec3 vRoomSize;
${BROKEN_PANE_GLSL}
${ROOM_PARALLAX_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
int roomType = int(clamp(floor(vRoomSize.z + 0.5) - 1.0, 0.0, ${(SHOP_TYPES.length - 1).toFixed(1)}));
vec3 wall = uRoomWalls[0];
float tileIndex = 0.0;
for (int i = 0; i < ${SHOP_TYPES.length}; i++) {
  if (i == roomType) { wall = uRoomWalls[i]; tileIndex = uRoomTiles[i]; }
}
float seed = roomHash(vRoomCentre.xz * 0.37);
float flipX = step(0.5, fract(seed * 7.13));
vec3 viewVec = normalize(vRoomWorld - cameraPosition);
vec3 localView = vec3(dot(viewVec, vRoomRight), viewVec.y, min(dot(viewVec, vRoomOut), -0.18));
vec2 parallaxOffset = localView.xy * ${SHOP_INTERIOR.parallaxStrength.toFixed(2)};
float aspect = vRoomSize.x / max(vRoomSize.y, 0.01);
vec2 crop = min(vec2(1.0), vec2(aspect, 1.0 / aspect));
vec2 projectedUv = 0.5 + (vRoomUv - 0.5) * crop * 0.82 + parallaxOffset * (0.4 - crop * 0.25);
if (tileIndex == 14.0 && seed > 0.5) tileIndex = 15.0;
vec3 roomColour = wall * 0.72;
if (uHasAtlas > 0.5) {
  vec2 atlasUv = roomAtlasUv(projectedUv, tileIndex, flipX);
  roomColour = texture2D(uRoomAtlas, atlasUv).rgb;
  float warmShift = mix(0.94, 1.08, seed);
  roomColour *= vec3(warmShift, 0.99, mix(1.04, 0.94, seed));
}
vec2 edge = min(vRoomUv, 1.0 - vRoomUv) * vRoomSize.xy;
float mullionShadow = mix(0.52, 1.0, smoothstep(0.0, 0.16, min(edge.x, edge.y)));
float grazing = pow(max(1.0 - abs(dot(viewVec, vRoomOut)), 0.0), 3.0);
vec3 skyGlint = vec3(${SHOP_INTERIOR.glassSpecularTint.join(', ')}) * grazing * 0.08;
vec3 interior = roomColour * mullionShadow * mix(0.68, 1.0, smoothstep(0.0, 0.24, 1.0 - vRoomUv.y)) + skyGlint;
diffuseColor.rgb = interior * 0.14;
${brokenPaneFragment('vRoomUv')}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance = interior * uInteriorGlow * (1.0 - vPaneBroken);`);
  };
  return { material, glow };
}
