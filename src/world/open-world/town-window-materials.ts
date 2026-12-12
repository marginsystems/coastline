import * as THREE from 'three';
import { TOWN_SUN } from '../../../sim/world/town-weather.ts';
import { LOCAL_REFLECTION_GLSL, streetReflection } from '../../render/street-reflections.ts';
import { inkAtlas, LETTERING_FRAGMENT, LETTERING_VERTEX, SHOP_INK } from './shop-glass.ts';
import { WINDOW_ACTIVITY_GLSL } from '../window-activity.ts';

export const ROOM_ACTIVITY_ATTRIBUTE = 'aRoomActivity';
export const PANE_BROKEN_ATTRIBUTE = 'aPaneBroken';

export const BROKEN_PANE_GLSL = `
float shardRim(float along, float seed) {
  float cell = floor(along);
  float roll = fract(sin(cell * 71.73 + seed * 139.47) * 35719.21);
  float peak = mix(0.22, 0.76, fract(roll * 19.07));
  float local = fract(along);
  float shape = min(local / peak, (1.0 - local) / (1.0 - peak));
  return 0.012 + mix(0.024, 0.16, roll) * shape;
}
float brokenPaneCoverage(vec2 uv) {
  float left = uv.x - shardRim(uv.y * 7.5 + 0.13, 1.0);
  float right = 1.0 - uv.x - shardRim(uv.y * 10.1 + 0.67, 2.0);
  float bottom = uv.y - shardRim(uv.x * 12.3 + 0.91, 3.0);
  float top = 1.0 - uv.y - shardRim(uv.x * 8.4 + 0.32, 4.0);
  return min(min(left, right), min(bottom, top));
}
`;
export const brokenPaneFragment = (uv: string) => `
if (vPaneBroken > 0.5) {
  float rim = brokenPaneCoverage(${uv});
  if (rim > 0.0) discard;
  diffuseColor.rgb *= mix(vec3(1.65, 1.85, 1.9), vec3(0.64, 0.78, 0.85), smoothstep(0.0, 0.017, -rim));
}`;

const WINDOW_MATERIAL = {
  paneFootprint: [0.16, 0.50],
  litRoughness: [0.05, 0.36],
  glassRoughness: [0.04, 0.34],
  minPaneEnergy: 0.42,
} as const;

const CASEMENT = `
float sashLine(float d, float w, float pixels) {
  return clamp((min(d + pixels * 0.5, w) - max(d - pixels * 0.5, -w)) / max(0.0001, pixels), 0.0, 1.0);
}
vec3 sash(vec3 light, vec2 uv, vec2 size, vec2 footprint, float day) {
  vec2 p = uv * size;
  vec2 edge = min(p, size - p);
  vec2 pixels = max(footprint * size, vec2(0.0001));
  float lights = clamp(floor(size.x / 1.34 + 0.54), 1.0, 7.0);
  float metre = size.x / lights;
  float x = (fract(uv.x * lights + 0.5) - 0.5) * metre;
  float seam = sashLine(x, 0.033, pixels.x);
  float opening = size.y - p.y - 0.35;
  float vent = sashLine(opening, 0.028, pixels.y) * step(1.24, size.y);
  float rim = max(sashLine(edge.x, 0.073, pixels.x), sashLine(edge.y, 0.073, pixels.y));
  float fit = smoothstep(0.64, 1.0, min(size.x, size.y)) * (1.0 - smoothstep(0.20, 0.63, max(pixels.x, pixels.y)));
  float flash = max(sashLine(x - 0.025, 0.007, pixels.x), sashLine(edge.y - 0.057, 0.011, pixels.y));
  vec3 anodized = vec3(0.021, 0.025, 0.028) * (0.28 + 0.72 * day);
  vec3 reveal = mix(light, anodized, max(max(rim, vent), seam) * 0.97);
  float valance = smoothstep(-0.06, 0.035, opening);
  reveal *= 0.71 + 0.29 * valance;
  return mix(light, reveal + day * flash * vec3(0.15, 0.165, 0.18), fit);
}
`;

const SUN_LITERAL = `vec3(${TOWN_SUN.map((c) => c.toFixed(6)).join(', ')})`;

const INTERIOR_ROOM_GLSL = `
${LOCAL_REFLECTION_GLSL}
float roomNoise2(vec2 p) {
  vec2 c = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453);
  float b = fract(sin(dot(c + vec2(1.0, 0.0), vec2(127.1, 311.7))) * 43758.5453);
  float d = fract(sin(dot(c + vec2(0.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
  float e = fract(sin(dot(c + vec2(1.0, 1.0), vec2(127.1, 311.7))) * 43758.5453);
  return mix(mix(a, b, f.x), mix(d, e, f.x), f.y);
}
vec3 floatGlassReflection(vec3 pos, vec3 viewDir, vec3 worldNormal, vec2 uv, float seed, float dayMix) {
  vec3 refUp = abs(worldNormal.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  vec3 paneRight = normalize(cross(refUp, worldNormal));
  vec2 pillow = (uv - 0.5) * 0.009 + vec2(fract(seed * 17.3) - 0.5, fract(seed * 29.1) - 0.5) * 0.012;
  vec3 glassNorm = normalize(worldNormal + paneRight * pillow.x + vec3(0.0, 1.0, 0.0) * pillow.y);
  vec3 refl = reflect(-viewDir, glassNorm);
  float up = clamp(refl.y, 0.0, 1.0);
  vec3 skyZenith = vec3(0.055, 0.19, 0.48);
  vec3 skyHorizon = vec3(0.38, 0.50, 0.62);
  vec3 sky = mix(skyHorizon, skyZenith, pow(max(up, 0.0), 0.52));
  float cloudDrift = roomNoise2(refl.xz / max(refl.y + 0.28, 0.08) * 1.45 + vec2(0.7, 2.3));
  float cumulus = smoothstep(0.48, 0.80, cloudDrift) * smoothstep(0.03, 0.34, refl.y);
  sky = mix(sky, vec3(0.78, 0.76, 0.72), cumulus * 0.55);
  float sunAlign = max(dot(refl, ${SUN_LITERAL}), 0.0);
  sky += vec3(1.0, 0.84, 0.56) * (pow(max(sunAlign, 0.0), 28.0) * 1.15 + pow(max(sunAlign, 0.0), 6.0) * 0.18);
  vec3 groundRefl = mix(vec3(0.038, 0.042, 0.048), vec3(0.16, 0.15, 0.14), smoothstep(-0.30, 0.02, refl.y));
  vec3 dayRefl = mix(groundRefl, sky, smoothstep(-0.04, 0.08, refl.y));
  vec3 nightRefl = mix(vec3(0.015, 0.018, 0.026), vec3(0.035, 0.055, 0.095), smoothstep(-0.05, 0.35, refl.y));
  float coverage;
  return localReflection(pos, refl, mix(nightRefl, dayRefl, dayMix), dayMix, coverage);
}
vec4 parallaxInteriorRoom(vec2 uv, vec3 viewDir, vec3 worldNormal, vec2 paneMetres, float seed, float style, float lampBoost) {
  vec3 paneRight = normalize(cross(vec3(0.0, 1.0, 0.0), worldNormal));
  vec3 ray = vec3(-dot(viewDir, paneRight), -viewDir.y, max(dot(viewDir, worldNormal), 0.10));
  vec2 paneSize = max(paneMetres, vec2(0.25));
  vec2 rayUv = ray.xy / paneSize;
  float roomDepth = mix(1.35, 2.25, fract(seed * 13.7));
  float tx = abs(rayUv.x) > 0.0001 ? ((rayUv.x > 0.0 ? 1.0 : 0.0) - uv.x) / rayUv.x : 99.0;
  float ty = abs(rayUv.y) > 0.0001 ? ((rayUv.y > 0.0 ? 1.0 : 0.0) - uv.y) / rayUv.y : 99.0;
  float tz = roomDepth / ray.z;
  float hitT = min(min(tx, ty), tz);
  vec2 hitXY = clamp(uv + rayUv * hitT, 0.0, 1.0);
  float depthFrac = clamp(ray.z * hitT / max(roomDepth, 0.01), 0.0, 1.0);
  float palettePick = fract(seed * 7.13);
  vec3 wallBase = mix(vec3(0.18, 0.16, 0.135), vec3(0.125, 0.145, 0.14), smoothstep(0.30, 0.66, palettePick));
  wallBase = mix(wallBase, vec3(0.15, 0.12, 0.095), smoothstep(0.68, 0.95, palettePick));
  vec3 ceilingCol = vec3(0.24, 0.225, 0.205);
  vec3 floorCol = mix(vec3(0.11, 0.075, 0.045), vec3(0.14, 0.125, 0.105), step(0.52, palettePick));
  float lightFalloff = mix(1.12, 0.22, pow(max(depthFrac, 0.0), 0.72));
  float warmLampOn = mix(0.16, 0.95, lampBoost) * step(0.28, fract(seed * 19.3));
  vec3 warmGlow = vec3(1.0, 0.78, 0.46);
  vec3 roomCol = wallBase;
  float emissiveMask = 0.0;
  if (ty <= tx && ty <= tz) {
    if (ray.y > 0.0) {
      float edgeAo = smoothstep(0.0, 0.16, min(hitXY.x, 1.0 - hitXY.x)) * smoothstep(0.0, 0.18, 1.0 - depthFrac);
      roomCol = ceilingCol * mix(0.55, 1.0, edgeAo) * lightFalloff;
      vec2 fixtureDist = vec2(hitXY.x - 0.5, depthFrac - 0.44);
      float downlight = 1.0 - smoothstep(0.04, 0.11, length(fixtureDist * vec2(1.0, 1.35)));
      float halo = 1.0 - smoothstep(0.08, 0.48, length(fixtureDist));
      roomCol += warmGlow * (downlight * 0.85 + halo * 0.18) * warmLampOn;
      emissiveMask = (downlight * 1.15 + halo * 0.22) * warmLampOn;
    } else {
      float planks = 0.90 + 0.10 * sin(hitXY.x * 38.0 + seed * 11.0);
      float sunPatch = (1.0 - smoothstep(0.04, 0.48, depthFrac)) * smoothstep(0.08, 0.22, hitXY.x) * (1.0 - smoothstep(0.78, 0.92, hitXY.x));
      roomCol = floorCol * planks * (lightFalloff * 0.75 + sunPatch * 0.55);
      roomCol += warmGlow * 0.09 * warmLampOn * (1.0 - depthFrac * 0.4);
    }
  } else if (tx <= tz) {
    float wallSide = ray.x > 0.0 ? 1.0 : 0.0;
    float sideSun = mix(0.72, 1.18, wallSide);
    float cornerAo = smoothstep(0.0, 0.14, min(hitXY.y, 1.0 - hitXY.y)) * smoothstep(0.0, 0.16, 1.0 - depthFrac);
    float baseboard = smoothstep(0.06, 0.08, hitXY.y);
    roomCol = wallBase * sideSun * mix(0.52, 1.0, cornerAo) * mix(0.72, 1.0, baseboard) * lightFalloff;
    float frameX = smoothstep(0.28, 0.31, depthFrac) * (1.0 - smoothstep(0.64, 0.67, depthFrac));
    float frameY = smoothstep(0.42, 0.45, hitXY.y) * (1.0 - smoothstep(0.78, 0.81, hitXY.y));
    float art = frameX * frameY * step(0.40, fract(seed * 23.7 + wallSide * 0.5));
    vec3 artCol = mix(vec3(0.08, 0.11, 0.14), vec3(0.22, 0.16, 0.11), fract(seed * 31.1));
    roomCol = mix(roomCol, artCol * lightFalloff, art * 0.84);
    roomCol += warmGlow * 0.12 * warmLampOn * smoothstep(0.12, 0.88, hitXY.y);
    emissiveMask = 0.14 * warmLampOn * smoothstep(0.18, 0.85, hitXY.y);
  } else {
    float cornerAo = smoothstep(0.0, 0.16, min(hitXY.x, 1.0 - hitXY.x)) * smoothstep(0.0, 0.16, min(hitXY.y, 1.0 - hitXY.y));
    roomCol = wallBase * mix(0.48, 0.92, cornerAo) * lightFalloff * 0.72;
    if (style < 0.38) {
      float sofa = (1.0 - smoothstep(0.26, 0.31, hitXY.y)) * smoothstep(0.12, 0.16, hitXY.x) * (1.0 - smoothstep(0.84, 0.88, hitXY.x));
      roomCol = mix(roomCol, vec3(0.045, 0.048, 0.055) * lightFalloff, sofa * 0.88);
      float painting = smoothstep(0.26, 0.29, hitXY.x) * (1.0 - smoothstep(0.71, 0.74, hitXY.x)) * smoothstep(0.48, 0.51, hitXY.y) * (1.0 - smoothstep(0.80, 0.83, hitXY.y));
      roomCol = mix(roomCol, vec3(0.18, 0.14, 0.10) * lightFalloff, painting * 0.78);
    } else if (style < 0.72) {
      float doorX = smoothstep(0.56, 0.59, hitXY.x) * (1.0 - smoothstep(0.86, 0.89, hitXY.x));
      float doorY = 1.0 - smoothstep(0.76, 0.79, hitXY.y);
      roomCol = mix(roomCol, vec3(0.028, 0.026, 0.025), doorX * doorY * 0.90);
      float shelves = step(0.16, hitXY.x) * step(hitXY.x, 0.48) * step(0.14, hitXY.y) * step(hitXY.y, 0.78);
      float shelfLine = smoothstep(0.72, 0.92, abs(sin(hitXY.y * 28.0)));
      roomCol = mix(roomCol, vec3(0.09, 0.065, 0.045) * mix(0.68, 1.2, shelfLine) * lightFalloff, shelves * 0.84);
    } else {
      float credenza = (1.0 - smoothstep(0.28, 0.32, hitXY.y)) * smoothstep(0.08, 0.12, hitXY.x) * (1.0 - smoothstep(0.90, 0.94, hitXY.x));
      roomCol = mix(roomCol, vec3(0.08, 0.055, 0.038) * lightFalloff, credenza * 0.85);
    }
    vec2 lampPos = vec2(mix(0.22, 0.78, fract(seed * 11.9)), 0.52);
    float lampPool = 1.0 - smoothstep(0.04, 0.44, distance(hitXY, lampPos));
    roomCol += warmGlow * (0.14 + lampPool * 0.42) * warmLampOn;
    emissiveMask = (0.14 + lampPool * 0.52) * warmLampOn;
  }
  return vec4(roomCol, emissiveMask);
}
`;

export function townWindowMaterials() {
  const lit = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffe9c2, emissiveIntensity: 0.32, roughness: WINDOW_MATERIAL.litRoughness[0], metalness: 0.04, envMapIntensity: 0.62 });
  const paneDay = { value: 0 };
  const paneSeconds = { value: 0 };
  const paneActivityVertex = `attribute float ${ROOM_ACTIVITY_ATTRIBUTE};\nattribute float ${PANE_BROKEN_ATTRIBUTE};\nvarying float vRoomActivity;\nvarying float vPaneBroken;`;
  const paneActivityFragment = `uniform float uPaneSeconds;
varying float vRoomActivity;
varying float vPaneBroken;
${BROKEN_PANE_GLSL}
${WINDOW_ACTIVITY_GLSL}
${INTERIOR_ROOM_GLSL}`;
  lit.customProgramCacheKey = () => 'malibu-lit-window-v4';
  lit.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, streetReflection);
    shader.uniforms.uPaneDay = paneDay;
    shader.uniforms.uPaneSeconds = paneSeconds;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${paneActivityVertex}\nvarying vec2 vPaneUv;\nvarying vec3 vPaneWorld;\nflat varying vec3 vPaneCentre;\nvarying vec3 vPaneFacing;\nvarying vec2 vPaneMetres;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vPaneUv = uv;
vRoomActivity = aRoomActivity;
vPaneBroken = aPaneBroken;
vPaneMetres = vec2(1.0);
vPaneFacing = normal;
vec4 panePos = vec4(transformed, 1.0);
vec4 paneCentre = vec4(0.0, 0.0, 0.0, 1.0);
#ifdef USE_INSTANCING
  panePos = instanceMatrix * panePos;
  paneCentre = instanceMatrix * paneCentre;
  vPaneFacing = normalize(mat3(modelMatrix * instanceMatrix) * normal);
  vPaneMetres = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
#endif
vPaneWorld = (modelMatrix * panePos).xyz;
vPaneCentre = (modelMatrix * paneCentre).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vPaneUv;
varying vec3 vPaneWorld;
flat varying vec3 vPaneCentre;
varying vec3 vPaneFacing;
varying vec2 vPaneMetres;
uniform float uPaneDay;
${paneActivityFragment}
${CASEMENT}
float paneHash(vec3 p){ return fract(sin(dot(p, vec3(41.7, 87.6, 289.3))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 paneTint = diffuseColor.rgb;
float roomSeed = paneHash(vPaneCentre);
float roomStyle = paneHash(vPaneCentre + vec3(2.7, 8.2, 1.5));
vec2 edgeDistance = min(vPaneUv, 1.0 - vPaneUv);
float frameFade = smoothstep(0.0, 0.075, min(edgeDistance.x, edgeDistance.y));
vec2 paneFootprint = fwidth(vPaneUv);
float paneSoftening = smoothstep(${WINDOW_MATERIAL.paneFootprint.join(', ')}, max(paneFootprint.x, paneFootprint.y));
vec3 viewDir = normalize(cameraPosition - vPaneWorld);
vec3 faceNorm = normalize(vPaneFacing);
float ndotv = abs(dot(faceNorm, viewDir));
float fresnel = 0.055 + 0.945 * pow(max(1.0 - ndotv, 0.0), 4.0);
vec3 roomRadiance = vec3(0.045, 0.048, 0.055);
float roomLamp = 0.52;
float treatCoverage = 0.0;
vec3 treatAlbedo = vec3(0.04);
if (abs(faceNorm.y) < 0.5 && paneSoftening < 0.95) {
  vec4 room = parallaxInteriorRoom(vPaneUv, viewDir, faceNorm, vPaneMetres, roomSeed, roomStyle, 1.0 - uPaneDay * 0.42);
  roomRadiance = mix(room.rgb * mix(paneTint, vec3(1.0), 0.55), roomRadiance * paneTint, paneSoftening);
  roomLamp = mix(max(room.a, 0.28), 0.42, paneSoftening);
}
if (roomStyle < 0.34) {
  float hem = mix(0.24, 0.80, roomSeed);
  float blindMask = smoothstep(hem - 0.02, hem + 0.02, vPaneUv.y);
  float band = 0.78 + 0.22 * cos(vPaneUv.y * 56.0) * (1.0 - smoothstep(1.5, 3.14, paneFootprint.y * 56.0));
  treatCoverage = blindMask * 0.90;
  treatAlbedo = vec3(0.28, 0.255, 0.22) * band;
  roomRadiance = mix(roomRadiance, vec3(0.11, 0.10, 0.085) * band, treatCoverage);
  roomLamp *= mix(1.0, 0.36, blindMask);
} else if (roomStyle < 0.68) {
  float gapFrom = mix(0.08, 0.30, roomSeed);
  float gapTo = mix(0.70, 0.92, roomSeed);
  float fabric = 1.0 - smoothstep(gapFrom - 0.025, gapFrom + 0.025, vPaneUv.x) * (1.0 - smoothstep(gapTo - 0.025, gapTo + 0.025, vPaneUv.x));
  float folds = 0.76 + 0.24 * cos(vPaneUv.x * 72.0) * (1.0 - smoothstep(1.5, 3.14, paneFootprint.x * 72.0));
  treatCoverage = fabric * 0.88;
  treatAlbedo = mix(vec3(0.26, 0.23, 0.19), vec3(0.30, 0.28, 0.25), fract(roomSeed * 11.3)) * folds;
  roomRadiance = mix(roomRadiance, vec3(0.10, 0.09, 0.08) * folds, treatCoverage);
  roomLamp *= mix(1.0, 0.44, fabric);
}
float lintelShade = mix(0.46, 1.0, smoothstep(0.0, 0.18, 1.0 - vPaneUv.y));
roomRadiance *= lintelShade * mix(0.32, 1.0, frameFade);
vec3 glassRefl = floatGlassReflection(vPaneWorld, viewDir, faceNorm, vPaneUv, roomSeed, uPaneDay);
float glassShare = clamp(0.15 + uPaneDay * 0.12 + fresnel * 0.71, 0.0, 0.88);
diffuseColor.rgb = paneTint * mix(vec3(0.024, 0.028, 0.034), treatAlbedo * 0.65, treatCoverage * (1.0 - glassShare * 0.65)) * lintelShade * mix(0.38, 1.0, frameFade);
${brokenPaneFragment('vPaneUv')}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, ${WINDOW_MATERIAL.litRoughness[1]}, paneSoftening);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance *= (1.0 - vPaneBroken) * roomLamp * frameFade * mix(1.0, 0.36, uPaneDay) * mix(1.0, ${WINDOW_MATERIAL.minPaneEnergy}, paneSoftening);
if (vPaneBroken < 0.5 && vRoomActivity > 0.5) totalEmissiveRadiance += windowActivity(uPaneSeconds, roomSeed) * frameFade * (1.0 - paneSoftening) * (1.0 - fresnel * 0.55);`)
      .replace('#include <opaque_fragment>', `vec3 paneFinal = mix(roomRadiance, glassRefl, glassShare) * mix(0.38, 1.0, frameFade);
outgoingLight = (outgoingLight - totalEmissiveRadiance) * mix(0.24, 0.74, treatCoverage) + totalEmissiveRadiance + paneFinal * (1.0 - vPaneBroken * 0.85);
outgoingLight = sash(outgoingLight, vPaneUv, vPaneMetres, paneFootprint, uPaneDay);
#include <opaque_fragment>`);
  };
  const glass = new THREE.MeshStandardMaterial({ roughness: WINDOW_MATERIAL.glassRoughness[0], metalness: 0.04, envMapIntensity: 0.68 });
  glass.customProgramCacheKey = () => 'malibu-architectural-glass-v4';
  glass.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, streetReflection);
    shader.uniforms.uPaneDay = paneDay;
    shader.uniforms.uPaneSeconds = paneSeconds;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vGlassUv;\nvarying vec3 vGlassWorld;\nvarying vec3 vGlassNormal;\nflat varying vec3 vGlassCentre;\nvarying vec2 vPaneMetres;\n${paneActivityVertex}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vGlassUv = uv;
vRoomActivity = aRoomActivity;
vPaneBroken = aPaneBroken;
vec4 glassPos = vec4(transformed, 1.0);
vec3 glassNorm = objectNormal;
vPaneMetres = vec2(1.0);
vec4 glassCentre = vec4(0.0, 0.0, 0.0, 1.0);
#ifdef USE_INSTANCING
  glassPos = instanceMatrix * glassPos;
  glassCentre = instanceMatrix * glassCentre;
  glassNorm = mat3(instanceMatrix) * glassNorm;
  vPaneMetres = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
#endif
vGlassWorld = (modelMatrix * glassPos).xyz;
vGlassCentre = (modelMatrix * glassCentre).xyz;
vGlassNormal = normalize(mat3(modelMatrix) * glassNorm);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uPaneDay;\nvarying vec2 vGlassUv;\nvarying vec3 vGlassWorld;\nvarying vec3 vGlassNormal;\nflat varying vec3 vGlassCentre;\nvarying vec2 vPaneMetres;\n${paneActivityFragment}
${CASEMENT}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 paneTint = diffuseColor.rgb;
vec3 glassView = normalize(cameraPosition - vGlassWorld);
vec3 glassNorm = normalize(vGlassNormal);
float ndotv = abs(dot(glassNorm, glassView));
float fresnel = 0.055 + 0.945 * pow(max(1.0 - ndotv, 0.0), 4.0);
vec2 edgeDistance = min(vGlassUv, 1.0 - vGlassUv);
vec2 glassFootprint = fwidth(vGlassUv);
float glassSoftening = smoothstep(${WINDOW_MATERIAL.paneFootprint.join(', ')}, max(glassFootprint.x, glassFootprint.y));
float frameEdge = smoothstep(0.0, 0.075, min(edgeDistance.x, edgeDistance.y));
float lintelShade = mix(0.42, 1.0, smoothstep(0.0, 0.18, 1.0 - vGlassUv.y));
float shadeStyle = fract(sin(dot(vGlassCentre, vec3(14.1, 57.3, 83.7))) * 12515.3);
float treatment = fract(shadeStyle * 8.31);
vec3 glassRefl = floatGlassReflection(vGlassWorld, glassView, glassNorm, vGlassUv, shadeStyle, uPaneDay);
vec3 interiorTone = paneTint * 0.065;
float roomLamp = 0.0;
float treatCoverage = 0.0;
vec3 treatAlbedo = vec3(0.035);
float reveal = smoothstep(0.38, 0.78, min(vPaneMetres.x, vPaneMetres.y)) * (1.0 - glassSoftening);
if (reveal > 0.0 && abs(glassNorm.y) < 0.5) {
  vec4 room = parallaxInteriorRoom(vGlassUv, glassView, glassNorm, vPaneMetres, shadeStyle, treatment, 0.22 + (1.0 - uPaneDay) * 0.68);
  interiorTone = mix(interiorTone, room.rgb * mix(vec3(1.0), paneTint, 0.45), reveal);
  roomLamp = room.a * reveal;
}
if (shadeStyle < 0.36) {
  float bottomBar = mix(0.26, 0.80, treatment);
  float hem = max(0.022, 0.5 * glassFootprint.y);
  float shade = smoothstep(bottomBar - hem, bottomBar + hem, vGlassUv.y);
  float slats = 0.78 + 0.22 * cos(vGlassUv.y * 56.0) * (1.0 - smoothstep(1.5, 3.14, glassFootprint.y * 56.0));
  treatCoverage = shade * 0.90;
  treatAlbedo = mix(vec3(0.28, 0.26, 0.22), vec3(0.22, 0.21, 0.19), step(0.5, treatment)) * slats;
  interiorTone = mix(interiorTone, vec3(0.095, 0.088, 0.076) * slats, treatCoverage);
  roomLamp *= mix(1.0, 0.25, shade);
} else if (shadeStyle < 0.68) {
  float gapL = mix(0.08, 0.30, treatment);
  float gapR = mix(0.70, 0.92, fract(treatment * 3.7));
  float curtain = 1.0 - smoothstep(gapL - 0.025, gapL + 0.025, vGlassUv.x) * (1.0 - smoothstep(gapR - 0.025, gapR + 0.025, vGlassUv.x));
  float folds = 0.76 + 0.24 * cos(vGlassUv.x * 70.0) * (1.0 - smoothstep(1.5, 3.14, glassFootprint.x * 70.0));
  treatCoverage = curtain * 0.86;
  treatAlbedo = mix(vec3(0.28, 0.25, 0.21), vec3(0.22, 0.23, 0.23), step(0.55, treatment)) * folds;
  interiorTone = mix(interiorTone, vec3(0.092, 0.086, 0.078) * folds, treatCoverage);
  roomLamp *= mix(1.0, 0.36, curtain);
}
if (vPaneMetres.x > 0.95 && shadeStyle > 0.44) {
  float midBar = 1.0 - smoothstep(0.014, max(0.024, glassFootprint.x * 1.4), abs(vGlassUv.x - 0.5));
  interiorTone = mix(interiorTone, vec3(0.025, 0.026, 0.028), midBar * (1.0 - glassSoftening) * 0.85);
}
float glassMix = clamp(0.18 + uPaneDay * 0.11 + fresnel * 0.70, 0.0, 0.90);
diffuseColor.rgb = paneTint * mix(vec3(0.022, 0.026, 0.032), treatAlbedo * 0.58, treatCoverage * (1.0 - glassMix * 0.65)) * lintelShade * mix(0.36, 1.0, frameEdge);
${brokenPaneFragment('vGlassUv')}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, ${WINDOW_MATERIAL.glassRoughness[1]}, glassSoftening);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (vPaneBroken < 0.5) {
  totalEmissiveRadiance += vec3(1.0, 0.80, 0.52) * roomLamp * frameEdge * (1.0 - fresnel * 0.65) * mix(0.48, 0.16, uPaneDay);
  if (vRoomActivity > 0.5) totalEmissiveRadiance += windowActivity(uPaneSeconds, shadeStyle) * frameEdge * (1.0 - glassSoftening) * (1.0 - fresnel * 0.5);
}`)
      .replace('#include <opaque_fragment>', `vec3 glassFinal = mix(mix(interiorTone * lintelShade, glassRefl * mix(vec3(1.0), paneTint, 0.22), glassMix), glassRefl * 0.48, glassSoftening) * mix(0.32, 1.0, frameEdge);
outgoingLight = (outgoingLight - totalEmissiveRadiance) * mix(0.20, 0.70, treatCoverage) + totalEmissiveRadiance + glassFinal * (1.0 - vPaneBroken * 0.85);
outgoingLight = sash(outgoingLight, vGlassUv, vPaneMetres, glassFootprint, uPaneDay);
#include <opaque_fragment>`);
  };
  const displayGlass = new THREE.MeshPhysicalMaterial({ transparent: true, opacity: 0.11, depthWrite: false, roughness: 0.14, metalness: 0.12 });
  const ink = inkAtlas();
  displayGlass.addEventListener('dispose', () => ink?.dispose());
  displayGlass.customProgramCacheKey = () => 'malibu-display-glass-v3';
  displayGlass.onBeforeCompile = (shader) => {
    shader.uniforms.uShopInk = { value: ink };
    Object.assign(shader.uniforms, streetReflection);
    shader.uniforms.uPaneDay = paneDay;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float ${PANE_BROKEN_ATTRIBUTE};\nvarying float vPaneBroken;\nvarying vec2 vDisplayUv;\nattribute float aShopInk;\nvarying vec3 vInk;\nflat varying vec2 vInkTile;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvPaneBroken = aPaneBroken;\nvDisplayUv = uv;\n${LETTERING_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vPaneBroken;\nvarying vec2 vDisplayUv;\nvarying vec3 vInk;\nflat varying vec2 vInkTile;\nuniform sampler2D uShopInk;\nuniform float uPaneDay;\n${BROKEN_PANE_GLSL}\n${INTERIOR_ROOM_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\nfloat grazing = 1.0 - abs(dot(normalize(vViewPosition), normalize(vNormal)));
vec3 displayView = inverseTransformDirection(normalize(vViewPosition), viewMatrix);
vec3 displayNormal = inverseTransformDirection(normalize(vNormal), viewMatrix);
vec3 displayWorld = cameraPosition - displayView * length(vViewPosition);
vec3 streetImage = floatGlassReflection(displayWorld, displayView, displayNormal, vDisplayUv, 0.5, uPaneDay);
float deposit = 1.0 - smoothstep(0.0, 0.12, vDisplayUv.y);
diffuseColor.a += 0.48 * grazing * grazing + 0.055 * deposit + 0.10 * uPaneDay;
${brokenPaneFragment('vDisplayUv')}`)
      .replace('#include <opaque_fragment>', `if (vPaneBroken < 0.5) {
  outgoingLight = outgoingLight * (0.06 + 0.08 * deposit) + streetImage * vec3(1.05, 1.14, 1.19);
}
${LETTERING_FRAGMENT}
#include <opaque_fragment>`);
  };
  return { lit, glass, displayGlass, paneDay, paneSeconds };
}

export function attachPaneAttributes(geometry: THREE.BufferGeometry, count: number, room: boolean) {
  for (const name of [room ? ROOM_ACTIVITY_ATTRIBUTE : SHOP_INK, PANE_BROKEN_ATTRIBUTE]) {
    geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(count), 1).setUsage(THREE.DynamicDrawUsage));
  }
}
