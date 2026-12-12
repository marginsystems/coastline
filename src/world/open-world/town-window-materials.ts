import * as THREE from 'three';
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
  paneFootprint: [0.18, 0.54],
  litRoughness: [0.18, 0.50],
  glassRoughness: [0.14, 0.46],
  minPaneEnergy: 0.42,
} as const;

export function townWindowMaterials() {
  const lit = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff8eb, emissiveIntensity: 0.32, roughness: WINDOW_MATERIAL.litRoughness[0], metalness: 0.22 });
  const paneDay = { value: 0 };
  const paneSeconds = { value: 0 };
  const paneActivityVertex = `attribute float ${ROOM_ACTIVITY_ATTRIBUTE};\nattribute float ${PANE_BROKEN_ATTRIBUTE};\nvarying float vRoomActivity;\nvarying float vPaneBroken;`;
  const paneActivityFragment = `uniform float uPaneSeconds;
varying float vRoomActivity;
varying float vPaneBroken;
${BROKEN_PANE_GLSL}
${WINDOW_ACTIVITY_GLSL}`;
  lit.customProgramCacheKey = () => 'malibu-lit-window';
  lit.onBeforeCompile = (shader) => {
    shader.uniforms.uPaneDay = paneDay;
    shader.uniforms.uPaneSeconds = paneSeconds;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${paneActivityVertex}\nvarying vec2 vPaneUv;\nflat varying vec3 vPaneCentre;\nvarying vec3 vPaneFacing;\nvarying float vPaneExtent;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vPaneUv = uv;
vRoomActivity = aRoomActivity;
vPaneBroken = aPaneBroken;
vPaneExtent = 0.0;
vPaneFacing = normal;
vec4 paneCentre = vec4(0.0, 0.0, 0.0, 1.0);
#ifdef USE_INSTANCING
  paneCentre = instanceMatrix * paneCentre;
  vPaneFacing = normalize(mat3(modelMatrix * instanceMatrix) * normal);
  vPaneExtent = min(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz));
#endif
vPaneCentre = (modelMatrix * paneCentre).xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vPaneUv;
flat varying vec3 vPaneCentre;
varying vec3 vPaneFacing;
varying float vPaneExtent;
uniform float uPaneDay;
${paneActivityFragment}
float paneHash(vec3 p){ return fract(sin(dot(p, vec3(41.7, 87.6, 289.3))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float roomSeed = paneHash(vPaneCentre);
float roomStyle = paneHash(vPaneCentre + vec3(2.7, 8.2, 1.5));
vec2 edgeDistance = min(vPaneUv, 1.0 - vPaneUv);
float frameFade = smoothstep(0.0, 0.08, min(edgeDistance.x, edgeDistance.y));
vec2 paneFootprint = fwidth(vPaneUv);
float paneSoftening = smoothstep(${WINDOW_MATERIAL.paneFootprint.join(', ')}, max(paneFootprint.x, paneFootprint.y));
float interiorShade = mix(0.57, 1.16, smoothstep(0.05, 0.93, vPaneUv.y));
if (roomStyle < 0.36) {
  float hem = mix(0.17, 0.83, roomSeed);
  float band = 0.87 + 0.13 * cos(vPaneUv.y * 46.0) * (1.0 - smoothstep(1.5, 3.14, paneFootprint.y * 46.0));
  interiorShade *= mix(1.0, band * 0.46, smoothstep(hem - 0.02, hem + 0.02, vPaneUv.y));
} else if (roomStyle < 0.72) {
  float gapFrom = mix(0.02, 0.39, roomSeed);
  float gapTo = mix(0.53, 0.98, roomSeed);
  float fabric = 1.0 - smoothstep(gapFrom - 0.02, gapFrom + 0.02, vPaneUv.x) * (1.0 - smoothstep(gapTo - 0.02, gapTo + 0.02, vPaneUv.x));
  float folds = 0.79 + 0.21 * cos(vPaneUv.x * 63.0) * (1.0 - smoothstep(1.5, 3.14, paneFootprint.x * 63.0));
  interiorShade *= mix(1.0, folds * 0.42, fabric);
} else {
  float hotspot = 1.0 - smoothstep(0.08, 0.86, distance(vPaneUv, vec2(mix(0.2, 0.79, roomSeed), 0.77)));
  interiorShade *= mix(0.53, 1.05, hotspot);
}
interiorShade = mix(interiorShade * mix(0.39, 1.0, frameFade), 0.74, paneSoftening) * mix(0.53, 1.19, roomSeed);
diffuseColor.rgb *= interiorShade;
float daylightPane = uPaneDay * smoothstep(0.65, 1.05, vPaneExtent);
float facing = abs(dot(normalize(cameraPosition - vPaneCentre), normalize(vPaneFacing)));
float skyShare = (1.0 - facing) * (1.0 - facing) * daylightPane;
vec3 skyGlass = mix(vec3(0.56, 0.48, 0.40), vec3(0.32, 0.54, 0.78), smoothstep(0.05, 0.92, vPaneUv.y));
diffuseColor.rgb = mix(diffuseColor.rgb * mix(1.0, 0.62, daylightPane), skyGlass, skyShare);
${brokenPaneFragment('vPaneUv')}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, ${WINDOW_MATERIAL.litRoughness[1]}, paneSoftening);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance *= (1.0 - vPaneBroken) * interiorShade * diffuseColor.rgb * mix(1.0, ${WINDOW_MATERIAL.minPaneEnergy}, paneSoftening);
if (vPaneBroken < 0.5 && vRoomActivity > 0.5) totalEmissiveRadiance += windowActivity(uPaneSeconds, roomSeed) * frameFade * (1.0 - paneSoftening) * interiorShade;`);
  };
  const glass = new THREE.MeshStandardMaterial({ roughness: WINDOW_MATERIAL.glassRoughness[0], metalness: 0.22, envMapIntensity: 1.4 });
  glass.customProgramCacheKey = () => 'malibu-architectural-glass';
  glass.onBeforeCompile = (shader) => {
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
      .replace('#include <common>', `#include <common>\nvarying vec2 vGlassUv;\nvarying vec3 vGlassWorld;\nvarying vec3 vGlassNormal;\nflat varying vec3 vGlassCentre;\nvarying vec2 vPaneMetres;\n${paneActivityFragment}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 glassView = normalize(cameraPosition - vGlassWorld);
float fresnel = pow(max(1.0 - abs(dot(normalize(vGlassNormal), glassView)), 0.0), 2.4);
vec2 edgeDistance = min(vGlassUv, 1.0 - vGlassUv);
vec2 glassFootprint = fwidth(vGlassUv);
float glassSoftening = smoothstep(${WINDOW_MATERIAL.paneFootprint.join(', ')}, max(glassFootprint.x, glassFootprint.y));
float frameEdge = smoothstep(0.0, 0.08, min(edgeDistance.x, edgeDistance.y));
vec3 skyTint = mix(vec3(0.46, 0.44, 0.40), vec3(0.36, 0.58, 0.80), smoothstep(0.06, 0.94, vGlassUv.y));
float lintelShade = mix(0.68, 1.0, smoothstep(0.0, 0.18, 1.0 - vGlassUv.y));
vec3 paneTone = mix(diffuseColor.rgb * 0.72, skyTint, 0.28 + 0.60 * fresnel);
float shadeStyle = fract(sin(dot(vGlassCentre, vec3(14.1, 57.3, 83.7))) * 12515.3);
float treatment = fract(shadeStyle * 8.31);
float reveal = smoothstep(0.85, 1.5, min(vPaneMetres.x, vPaneMetres.y)) * (1.0 - fresnel) * (1.0 - glassSoftening);
if (reveal > 0.0 && abs(vGlassNormal.y) < 0.5) {
  vec3 paneRight = normalize(cross(vec3(0.0, 1.0, 0.0), vGlassNormal));
  vec2 acrossPane = vec2(dot(glassView, paneRight), glassView.y);
  vec2 rearUv = vGlassUv - acrossPane * (mix(0.65, 1.35, treatment) / max(dot(glassView, vGlassNormal), 0.15)) / max(vPaneMetres, vec2(0.1));
  vec2 feather = max(glassFootprint * 1.5, vec2(0.009));
  vec2 backWall = smoothstep(-feather, feather, rearUv) * (1.0 - smoothstep(1.0-feather, 1.0+feather, rearUv));
  vec3 jamb = mix(vec3(0.24, 0.20, 0.16), vec3(0.44, 0.39, 0.32), smoothstep(0.08, 0.88, rearUv.y));
  vec3 inside = mix(jamb, vec3(0.18, 0.19, 0.20) * mix(0.85, 1.40, treatment), backWall.x * backWall.y);
  paneTone = mix(paneTone, inside, reveal * 0.62);
}
if (shadeStyle < 0.42) {
  float bottomBar = mix(0.22, 0.83, treatment);
  float hem = max(0.025, 0.5 * glassFootprint.y);
  float shade = smoothstep(bottomBar - hem, bottomBar + hem, vGlassUv.y);
  float slats = 0.84 + 0.16 * cos(vGlassUv.y * 46.0) * (1.0 - smoothstep(1.5, 3.14, glassFootprint.y * 46.0));
  paneTone = mix(paneTone, vec3(0.50, 0.46, 0.39) * slats, shade * (0.72 - fresnel * 0.34));
} else if (shadeStyle < 0.68) {
  float curtain = 1.0 - smoothstep(0.03, 0.08, min(abs(vGlassUv.x - treatment * 0.34), abs(1.0 - vGlassUv.x)));
  paneTone = mix(paneTone, vec3(0.56, 0.51, 0.44), curtain * 0.54);
}
diffuseColor.rgb = mix(paneTone * lintelShade * mix(0.44, 1.0, frameEdge), skyTint * 0.74, glassSoftening);
${brokenPaneFragment('vGlassUv')}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, ${WINDOW_MATERIAL.glassRoughness[1]}, glassSoftening);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (vPaneBroken < 0.5 && vRoomActivity > 0.5) totalEmissiveRadiance += windowActivity(uPaneSeconds, shadeStyle) * frameEdge * (1.0 - glassSoftening) * (1.0 - fresnel);`);
  };
  const displayGlass = new THREE.MeshPhysicalMaterial({ transparent: true, opacity: 0.11, depthWrite: false, roughness: 0.14, metalness: 0.12 });
  displayGlass.customProgramCacheKey = () => 'malibu-display-glass';
  displayGlass.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float ${PANE_BROKEN_ATTRIBUTE};\nvarying float vPaneBroken;\nvarying vec2 vDisplayUv;`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaneBroken = aPaneBroken;\nvDisplayUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vPaneBroken;\nvarying vec2 vDisplayUv;\n${BROKEN_PANE_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\nfloat grazing = 1.0 - abs(dot(normalize(vViewPosition), normalize(vNormal)));
diffuseColor.a += 0.24 * grazing * grazing;
${brokenPaneFragment('vDisplayUv')}`);
  };
  return { lit, glass, displayGlass, paneDay, paneSeconds };
}
