import { TOWN, type Crossing } from '../../sim/world/town.ts';
import { groundOffset } from './ground-layers.ts';
import * as THREE from 'three';
import { finiteRgb } from '../render/lens-pass.ts';
import type { PlanarReflection } from '../render/reflection.ts';
import { ROAD_WAVES, RoadWaves } from './road-waves.ts';
import { standingWater } from './road-water.ts';
import { surfaceMaps } from './surfaces.ts';

export const ROAD = {
  tileMetres: 6,
  scannedTileMetres: 4,
  dryWetness: 0.15,
  tint: 0x8b8d91,
  environmentIntensity: 0.78,
  noiseFootprint: [0.21, 0.68],
  paintFootprint: [0.025, 0.14],
  paintSpecularIntensity: 0.28,
  rippleFootprint: [0.16, 0.85],
  rippleTilt: 0.125, reflectionTravel: 0.32, maxRipple: 0.029,
  filmScatter: 0.037, rainScatter: 0.0011, wetMirror: 0.43,
  canopyFeather: 1.28, carriedFilm: 0.26,
  wetPaintAlpha: 0.48, wetPaintColour: 0.63, wetPaintRoughness: 0.61,
  puddleMip: [0, 2.25],
  asphaltMip: 4.3,
  reflectionDistortion: [0.032, 0.00055],
  puddleRoughness: [0.055, 0.19],
  puddleGlintKnee: 0.48,
  puddleGlintRolloff: 2.1,
  puddleGlintFullCoverage: 0.65,
  specularKernel: 0.5,
  specularKernelMax: 0.18,
  paintPixels: 1.6,
  paintEdgePixels: 1,
  asphaltMipBias: 6,
  aggregateRepeats: 2.37,
  wheelGloss: 0.165,
  dryGlint: 0.4,
  paintLoss: 0.63,
  erosion: [0.55, 0.73],
  roadSweep: 4.7,
  dryTar: 0.82,
  dryTarGlint: 0.35,
} as const;

export const TAR_SNAKES = {
  seamSpacing: 4.3,
  driftMetres: 11,
  drift: 1.1,
  bendMetres: 1.9,
  bend: 0.2,
  jagMetres: 0.35,
  jag: 0.05,
  patchMetres: 34,
  patch: [0.34, 0.56],
  halfWidth: 0.026,
  widthMetres: 0.3,
  widthSpread: [0.55, 1.35],
  crackSpacing: 14,
  crackWander: 0.06,
  crackWanderAcross: 0.45,
  crackWanderAlong: 0.05,
  crackWanderSeed: 13,
  crackKeep: 0.44,
  crackHalfWidth: 0.021,
  colour: [0.028, 0.030, 0.035],
  cover: 0.82,
  roughness: 0.30,
  specularShare: 1.25,
} as const;

const REPAIR = {
  segment: 18, seed: 67, offset: 31, phase: 9, cut: 0.63,
  drift: 1.72, walk: 8.4, widths: [0.47, 1.48], lengths: [0.82, 3.7],
  jag: 0.083, grit: 0.057, edge: 0.024, seam: 0.061,
  shade: [0.65, 0.85], seal: 0.42, marks: 0.083, paintLoss: 0.41, edgeChip: 0.074,
} as const;

const glsl = (value: number): string => (Number.isInteger(value) ? value.toFixed(1) : String(value));

export const TAR_SEAL = `
float tarSeal = 0.0;
if (uTarSeal > 0.5) {
float seamShift = (roadNoise(vec2(roadMetres.y / ${glsl(TAR_SNAKES.driftMetres)}, 5.0)) - 0.5) * ${glsl(TAR_SNAKES.drift)}
  + (roadNoise(vec2(roadMetres.y / ${glsl(TAR_SNAKES.bendMetres)}, 29.0)) - 0.5) * ${glsl(TAR_SNAKES.bend)}
  + (roadNoise(vRoadWorld.xz / ${glsl(TAR_SNAKES.jagMetres)} + 5.0) - 0.5) * ${glsl(TAR_SNAKES.jag)};
float seamRun = (roadMetres.x + seamShift) / ${glsl(TAR_SNAKES.seamSpacing)} + 0.5;
float tarDistance = min(fract(seamRun), 1.0 - fract(seamRun)) * ${glsl(TAR_SNAKES.seamSpacing)};
float tarPatch = smoothstep(${glsl(TAR_SNAKES.patch[0])}, ${glsl(TAR_SNAKES.patch[1])}, roadNoise(vec2(floor(seamRun + 0.5) * 7.3, roadMetres.y / ${glsl(TAR_SNAKES.patchMetres)}) + 77.0));
float tarWidth = ${glsl(TAR_SNAKES.halfWidth)} * mix(${glsl(TAR_SNAKES.widthSpread[0])}, ${glsl(TAR_SNAKES.widthSpread[1])}, roadNoise(vRoadWorld.xz / ${glsl(TAR_SNAKES.widthMetres)} + 61.0));
float tarBand = max(min(tarWidth, tarDistance + roadFootprint * 0.5) - max(-tarWidth, tarDistance - roadFootprint * 0.5), 0.0);
float tarSnake = min(1.0, tarBand / max(roadFootprint, 0.0001)) * tarPatch * (1.0 - shoulder);
float crackRun = roadMetres.y / ${glsl(TAR_SNAKES.crackSpacing)} + (roadNoise(vec2(acrossRoad * ${glsl(TAR_SNAKES.crackWanderAcross)}, roadMetres.y * ${glsl(TAR_SNAKES.crackWanderAlong)}) + ${glsl(TAR_SNAKES.crackWanderSeed)}) - 0.5) * ${glsl(TAR_SNAKES.crackWander)};
float crackDistance = min(fract(crackRun), 1.0 - fract(crackRun)) * ${glsl(TAR_SNAKES.crackSpacing)};
float crackKept = step(${glsl(TAR_SNAKES.crackKeep)}, roadHash(vec2(floor(crackRun + 0.5), 3.0))) * (1.0 - shoulder);
float crackBand = max(min(${glsl(TAR_SNAKES.crackHalfWidth)}, crackDistance + roadFootprint * 0.5) - max(-${glsl(TAR_SNAKES.crackHalfWidth)}, crackDistance - roadFootprint * 0.5), 0.0);
float tarCrack = min(1.0, crackBand / max(roadFootprint, 0.0001)) * crackKept;
tarSeal = max(tarSnake, tarCrack);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${TAR_SNAKES.colour.map(glsl).join(', ')}), tarSeal * ${glsl(TAR_SNAKES.cover)});
}
`;

const ROAD_NOISE = `float roadHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float roadNoise(vec2 p){
  vec2 cell = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(roadHash(cell), roadHash(cell + vec2(1.0, 0.0)), f.x), mix(roadHash(cell + vec2(0.0, 1.0)), roadHash(cell + vec2(1.0, 1.0)), f.x), f.y);
}
float filteredRoadNoise(vec2 p, float footprint){
  float detail = 1.0 - smoothstep(${ROAD.noiseFootprint.join(', ')}, footprint);
  if (detail <= 0.0) return 0.5;
  return mix(0.5, roadNoise(p), detail);
}`;

const COVERAGE = `uniform vec4 uRoadCover;
uniform float uCoverWidth;
float rainExposure(vec2 world, float footprint) {
  if (uCoverWidth <= 0.0) return 1.0;
  vec2 d = world - uRoadCover.xy;
  float across = abs(dot(d, vec2(-uRoadCover.w, uRoadCover.z))) - uCoverWidth;
  float along = abs(dot(d, uRoadCover.zw)) - ${TOWN.bridge.halfLength};
  float feather = ${ROAD.canopyFeather} + min(footprint, 1.0);
  return smoothstep(-feather, feather, max(across, along));
}`;

const ROAD_PARS = `uniform sampler2D tReflection;
uniform mat4 uReflectionMatrix;
uniform float uWetness;
uniform float uStandingWater;
uniform float uRoadTime;
uniform float uRainRate;
uniform float uMirror;
uniform float uMirrorGain;
uniform float uTarSeal;
uniform float uLaneWidth;
uniform float uRoadEdge;
varying vec4 vReflectionCoord;
varying vec3 vRoadWorld;
${ROAD_NOISE}
${COVERAGE}
vec3 sampleRoadReflection(vec2 uv, float surfaceMip, float scatter) {
  vec2 size = vec2(textureSize(tReflection, 0));
  vec2 dx = dFdx(uv) * size, dy = dFdy(uv) * size;
  vec2 vertical = (uReflectionMatrix[1].xy - uv * uReflectionMatrix[1].w) * size;
  vec2 streak = vertical * (scatter * size.y / max(1.0, length(vertical)));
  vec2 variance = dx * dx + dy * dy + streak * streak;
  vec2 tilt = vec2(variance.x - variance.y, 2.0 * (dx.x * dx.y + dy.x * dy.y + streak.x * streak.y));
  float spread = length(tilt);
  vec2 axis = vec2(1.0, 0.0);
  if (spread > 0.0001) {
    axis = normalize(vec2(spread + abs(tilt.x), tilt.y));
    if (tilt.x < 0.0) axis = axis.yx;
  }
  vec2 principal = 0.5 * (variance.x + variance.y + vec2(spread, -spread));
  vec2 radii = sqrt(max(principal, vec2(exp2(2.0 * surfaceMip))));
  return textureGrad(tReflection, uv, axis * radii.x / size, vec2(-axis.y, axis.x) * radii.y / size).rgb;
}
vec2 waterProjection(vec3 viewDir, vec2 slope) {
  if (all(equal(slope, vec2(0.0)))) return vec2(0.0);
  vec3 flatRay = reflect(-viewDir, vec3(0.0, 1.0, 0.0));
  vec3 waterRay = reflect(-viewDir, normalize(vec3(slope.x, 1.0, slope.y)));
  vec4 a = uReflectionMatrix * vec4(flatRay, 0.0);
  vec4 b = uReflectionMatrix * vec4(waterRay, 0.0);
  vec2 offset = (b.xy / max(b.w, 0.05) - a.xy / max(a.w, 0.05)) * ${ROAD.reflectionTravel};
  return offset * inversesqrt(1.0 + dot(offset, offset) / ${ROAD.maxRipple ** 2});
}
vec2 puddleRipples(vec2 pos, float time, float detail) {
  if (detail <= 0.01) return vec2(0.0);
  vec2 offset = vec2(0.0);
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    vec2 p = pos * mix(1.85, 3.15, fi) + vec2(fi * 17.3, fi * 9.7);
    vec2 cell = floor(p);
    vec2 f = fract(p);
    float h1 = roadHash(cell + fi * 31.0);
    float h2 = roadHash(cell * 1.7 + vec2(7.3, 19.1) + fi * 13.0);
    float cycle = time * mix(1.02, 1.37, h1) + h2;
    float life = fract(cycle);
    vec2 center = 0.21 + 0.58 * fract(vec2(h1, h2) + floor(cycle) * vec2(0.61803, 0.41421));
    vec2 delta = f - center;
    float d = length(delta);
    float radius = life * 0.46;
    float ring = sin((d - radius) * 44.0) * exp(-abs(d - radius) * 18.0) * (1.0 - life) * smoothstep(0.0, 0.08, life) * (1.0 - smoothstep(0.32, 0.48, d));
    float fadeEdge = smoothstep(0.0, 0.09, min(min(f.x, f.y), min(1.0 - f.x, 1.0 - f.y)));
    offset += delta * inversesqrt(dot(delta, delta) + 0.0004) * ring * fadeEdge;
  }
  return offset * detail;
}`;

const asphalt = (localLanes: boolean): string => `vec2 roadMetres = vMapUv * ${(localLanes ? ROAD.scannedTileMetres : ROAD.tileMetres).toFixed(1)};
float acrossRoad = abs(roadMetres.x);
float roadEdge = ${localLanes ? 'vRoadProfile.y' : 'uRoadEdge'};
float lanePosition = ${localLanes ? 'acrossRoad - vRoadProfile.x' : 'mod(acrossRoad, uLaneWidth) - uLaneWidth * 0.5'};
float shoulder = smoothstep(roadEdge - 0.54, roadEdge + 0.38, acrossRoad);
float wheelPath = (1.0 - smoothstep(0.17, 0.59, abs(abs(lanePosition) - 0.81))) * (1.0 - shoulder);
float oilStrip = (1.0 - smoothstep(0.08, 0.44, abs(lanePosition))) * (1.0 - shoulder);
vec2 drainCell = roadMetres * vec2(0.83, ${localLanes ? '0.24' : '0.11'});
float roadFootprint = length(fwidth(vRoadWorld.xz));
float exposed = rainExposure(vRoadWorld.xz, roadFootprint);
float streetWetness = mix(${ROAD.dryWetness}, uWetness, mix(${ROAD.carriedFilm}, 1.0, exposed));
float drainage = filteredRoadNoise(drainCell, length(fwidth(drainCell)));
float aggregate = filteredRoadNoise(vRoadWorld.xz * 1.3 + 17.0, roadFootprint * 1.3);
float resurfacing = filteredRoadNoise(vRoadWorld.xz * 0.09 + 41.0, roadFootprint * 0.09);
float pooling = drainage * 0.74 + aggregate * 0.14 + resurfacing * 0.12 + shoulder * 0.07 - wheelPath * 0.14;
float puddle = smoothstep(0.59, 0.87, pooling) * smoothstep(0.22, 0.94, streetWetness);
float damp = streetWetness * mix(0.56, 1.0, drainage);
float joinWidth = max(fwidth(acrossRoad), 0.035);
float joinCoverage = 1.0 - smoothstep(0.03, 0.11 + joinWidth, abs(acrossRoad - roadEdge + 0.34));
float pavingJoin = joinCoverage * (1.0 - smoothstep(0.12, 0.42, joinWidth)) * smoothstep(0.24, 0.62, drainage);
float binder = mix(0.82, 1.14, smoothstep(0.21, 0.79, resurfacing));
float distanceFilter = smoothstep(${ROAD.rippleFootprint.join(', ')}, roadFootprint);
#include <map_fragment>
diffuseColor.rgb *= binder * mix(1.06, 0.68, damp)
  * (1.0 - wheelPath * 0.12 - oilStrip * (0.09 + 0.06 * drainage) - puddle * 0.16 - pavingJoin * 0.22)
  * mix(0.91, 1.11, aggregate);`;

const UTILITY_CUTS = `
float section = (roadMetres.y + ${glsl(REPAIR.phase)}) / ${glsl(REPAIR.segment)};
float job = floor(section) + floor(vRoadProfile.z + 0.5) * ${glsl(REPAIR.seed)} + step(0.0, roadMetres.x) * ${glsl(REPAIR.offset)};
vec4 cut = fract(job * vec4(0.1031, 0.1030, 0.0973, 0.1099));
cut += dot(cut, cut.yzwx + 13.3);
cut = fract((cut + cut.yzwx) * cut.zwxy);
vec2 trench = vec2(lanePosition, (fract(section) - 0.5) * ${glsl(REPAIR.segment)});
trench -= (cut.yz - 0.5) * vec2(${glsl(REPAIR.drift)}, ${glsl(REPAIR.walk)});
vec2 sides = abs(trench) - vec2(mix(${REPAIR.widths.join(', ')}, cut.w), mix(${REPAIR.lengths.join(', ')}, cut.y));
float saw = max(sides.x, sides.y) + (exposedStone - 0.5) * ${REPAIR.jag} + (scan.r - 0.5) * ${REPAIR.grit} * nearGrit;
float cutWidth = max(${REPAIR.edge}, roadFootprint * 0.5);
float repaired = step(${REPAIR.cut}, cut.x) * (1.0 - distanceFilter);
float newMat = (1.0 - smoothstep(-cutWidth, cutWidth, saw)) * repaired;
float sealBand = (1.0 - smoothstep(0.0, cutWidth + ${REPAIR.seam}, abs(saw))) * min(1.0, ${REPAIR.seam} / cutWidth) * repaired;
float newBinder = mix(${REPAIR.shade.join(', ')}, aggregate);
diffuseColor.rgb *= mix(vec3(1.0), vec3(0.94, 0.98, 1.03) * newBinder, newMat);
diffuseColor.rgb *= 1.0 - ${REPAIR.seal} * sealBand - ${REPAIR.marks} * wheelPath * rubber;`;

const WAVE_FIELD = `uniform sampler2D tRoadWaves;
uniform vec3 uWaveRegion;
vec3 contactWater(vec2 world, float footprint) {
  if (uWaveRegion.z <= 0.0) return vec3(0.0);
  vec2 uv = (world - uWaveRegion.xy) * uWaveRegion.z;
  vec2 edge = min(uv, 1.0 - uv);
  float fade = smoothstep(0.0, ${ROAD_WAVES.margin} * uWaveRegion.z, min(edge.x, edge.y))
    * (1.0 - smoothstep(${ROAD_WAVES.slopeFade.join(', ')}, footprint));
  if (fade <= 0.0) return vec3(0.0);
  vec2 cell = vec2(${ROAD_WAVES.pitch} * uWaveRegion.z, 0.0);
  float x = textureLod(tRoadWaves, uv - cell.xy, 0.0).r - textureLod(tRoadWaves, uv + cell.xy, 0.0).r;
  float z = textureLod(tRoadWaves, uv - cell.yx, 0.0).r - textureLod(tRoadWaves, uv + cell.yx, 0.0).r;
  return vec3(x, z, textureLod(tRoadWaves, uv, 0.0).g) * fade;
}`;

const MALIBU_ASPHALT = `
vec3 pavingMean = textureLod(map, vMapUv, ${ROAD.asphaltMipBias.toFixed(1)}).rgb;
vec3 mineral = texture2D(map, (mat2(0.8, -0.6, 0.6, 0.8) * vRoadWorld.xz) * ${ROAD.aggregateRepeats} / ${ROAD.scannedTileMetres.toFixed(1)}).rgb;
vec3 pavingBase = mix(pavingMean, mineral, 0.39);
vec3 roadGrain = (sampledDiffuseColor.rgb - pavingMean) * mix(0.69, 0.33, distanceFilter);
float laneFilth = (1.0 - shoulder) * (0.97 - 0.058 * wheelPath - 0.07 * oilStrip) + shoulder;
diffuseColor.rgb = diffuse * max(vec3(0.018), pavingBase + roadGrain) * laneFilth
  * mix(0.92, 1.08, resurfacing) * mix(0.98, 0.65, damp) * (1.0 - pavingJoin * 0.29);
vec2 pathScale = vec2(${ROAD.roadSweep}, 0.215);
float rubber = filteredRoadNoise(roadMetres * pathScale, length(fwidth(roadMetres * pathScale)));
float wheelTrace = (1.0 - smoothstep(0.095, 0.36, abs(abs(lanePosition) - 0.81 + (aggregate - 0.5) * 0.18))) * wheelPath;
float traffic = smoothstep(0.20, 0.72, drainage * 0.38 + rubber * 0.62);
diffuseColor.rgb *= 1.0 - 0.22 * traffic * wheelTrace - 0.04 * wheelPath;
vec4 scan = texture2D(roughnessMap, vRoughnessMapUv);
float gutter = 1.0 - smoothstep(0.2, 2.05, abs(roadEdge - acrossRoad));
float basin = 0.56 * drainage + 0.24 * resurfacing + 0.13 * aggregate + 0.24 * gutter + 0.055 * wheelPath;
float depression = basin + (0.49 - scan.r) * 0.23;
float poolDepth = uStandingWater * exposed;
float level = depression - mix(1.10, 0.565, poolDepth);
float projectedEdge = smoothstep(0.08, 0.49, roadFootprint);
float edgeWidth = max(0.031 + projectedEdge * 0.15, fwidth(level) * 1.35);
puddle = smoothstep(-edgeWidth, edgeWidth, level) * smoothstep(0.02, 0.18, poolDepth);
vec3 displaced = puddle > 0.0 ? contactWater(vRoadWorld.xz, roadFootprint) * puddle : vec3(0.0);
puddle *= 1.0 - displaced.z * ${ROAD_WAVES.drawdown};
float dampRim = smoothstep(-0.12 - edgeWidth, -edgeWidth, level);
dampRim *= smoothstep(0.0, 0.12, poolDepth);
damp = max(damp, dampRim * 0.84);
diffuseColor.rgb *= mix(1.0, 0.54, dampRim) * mix(1.0, 0.78, puddle);
float nearGrit = 1.0 - smoothstep(0.035, 0.19, roadFootprint);
float exposedStone = smoothstep(0.38, 0.72, filteredRoadNoise(vRoadWorld.xz * 5.8 + 31.0, roadFootprint * 5.8));
float microQuartz = smoothstep(0.62, 0.88, filteredRoadNoise(vRoadWorld.xz * 19.0 + 7.3, roadFootprint * 19.0));
float vergeWear = smoothstep(0.24, 0.84, mix(aggregate, resurfacing, 0.42)) * max(shoulder, gutter * 0.55);
diffuseColor.rgb *= mix(1.0, mix(0.96, 1.04, exposedStone) + microQuartz * 0.18, nearGrit);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.20, 0.145), vergeWear * 0.25 * (1.0 - uWetness * 0.48));
float roadLip = 1.0 - smoothstep(0.06, 0.38, abs(roadEdge - acrossRoad - 0.09));
diffuseColor.rgb *= 1.0 - roadLip * (0.16 + 0.24 * exposedStone) * (1.0 - distanceFilter);
${UTILITY_CUTS}
${TAR_SEAL}`;

const SPECULAR_ANTIALIAS = `vec3 roadMipNormal = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
float roadMipLength = clamp(length(roadMipNormal), 0.001, 1.0);
float roadToksvig = (1.0 - roadMipLength) / roadMipLength;
vec3 roadNormalDx = dFdx(normal), roadNormalDy = dFdy(normal);
float roadKernel = min(${glsl(ROAD.specularKernel)} * (dot(roadNormalDx, roadNormalDx) + dot(roadNormalDy, roadNormalDy)) + 2.0 * roadToksvig, ${glsl(ROAD.specularKernelMax)});
float roadAlpha = roughnessFactor * roughnessFactor;
roughnessFactor = sqrt(sqrt(roadAlpha * roadAlpha + roadKernel));`;

const PAINT_FOOTPRINT = `vec4 paintEdge = vec4(0.0);
#ifdef USE_INSTANCING
mat4 paintClip = projectionMatrix * modelViewMatrix * instanceMatrix;
vec4 paintCentre = paintClip * vec4(0.0, transformed.y, 0.0, 1.0);
vec4 paintSideX = paintClip * vec4(1.0, transformed.y, 0.0, 1.0);
vec4 paintSideZ = paintClip * vec4(0.0, transformed.y, 1.0, 1.0);
if (paintCentre.w > 0.0 && paintSideX.w > 0.0 && paintSideZ.w > 0.0) {
  vec2 paintScreen = paintCentre.xy / paintCentre.w;
  float paintX = max(length((paintSideX.xy / paintSideX.w - paintScreen) * uPaintViewport * 0.5), 0.0001);
  float paintZ = max(length((paintSideZ.xy / paintSideZ.w - paintScreen) * uPaintViewport * 0.5), 0.0001);
  transformed.x *= (max(paintX, ${glsl(ROAD.paintPixels)}) + 2.0 * ${glsl(ROAD.paintEdgePixels)}) / paintX;
  transformed.z *= (max(paintZ, ${glsl(ROAD.paintPixels)}) + 2.0 * ${glsl(ROAD.paintEdgePixels)}) / paintZ;
  paintEdge = vec4(transformed.x, transformed.z, 1.0, 1.0);
}
#else
vec3 paintSpan = vec3(aPaintAcross.x, 0.0, aPaintAcross.y);
if (dot(paintSpan, paintSpan) > 0.0) {
  mat4 paintClip = projectionMatrix * modelViewMatrix;
  vec4 paintHere = paintClip * vec4(transformed, 1.0);
  vec4 paintThere = paintClip * vec4(transformed + paintSpan, 1.0);
  if (paintHere.w > 0.0 && paintThere.w > 0.0) {
    float paintWidth = max(length((paintThere.xy / paintThere.w - paintHere.xy / paintHere.w) * uPaintViewport * 0.5), 0.0001);
    float paintGrow = (max(paintWidth, ${glsl(ROAD.paintPixels)}) + 2.0 * ${glsl(ROAD.paintEdgePixels)}) / paintWidth;
    transformed -= paintSpan * (paintGrow - 1.0) * 0.5;
    paintEdge = vec4(mix(-paintGrow, paintGrow, uv.x) * 0.5, 0.0, 1.0, 0.0);
  }
}
#endif
vPaintEdge = paintEdge;`;

const PAINT_COVERAGE = `float paintAxis(float across, float footprint, float enabled) {
  float halfPixels = max(0.5 / footprint, ${glsl(ROAD.paintPixels)} * 0.5);
  float covered = clamp(halfPixels - abs(across) / footprint + 0.5, 0.0, 1.0) * min(1.0, 0.5 / footprint / halfPixels);
  return mix(1.0, covered, enabled);
}`;

const roadReflection = (retained: boolean): string => `if (uMirror > 0.0) {
  vec3 roadView = normalize(cameraPosition - vRoadWorld);
  vec3 poolNormal = normalize(vec3(dropTilt.x, 1.0, dropTilt.y));
  float facing = clamp(dot(roadView, poolNormal), 0.0, 1.0);
  float roadFresnel = 0.032 + 0.968 * pow(max(1.0 - facing, 0.0), 4.8);
  vec2 roadRipple = roadMipNormal.xy * mix(${ROAD.reflectionDistortion.join(', ')}, puddle) * (1.0 - distanceFilter) + waterProjection(roadView, dropTilt);
  vec2 roadUv = vReflectionCoord.xy / max(vReflectionCoord.w, 0.0001) + roadRipple;
  vec2 roadBorder = smoothstep(vec2(0.0), vec2(0.016), min(roadUv, 1.0 - roadUv));
  float puddleMip = mix(${ROAD.puddleMip.map(glsl).join(', ')}, distanceFilter);
  float surfaceMip = mix(${ROAD.asphaltMip}, puddleMip, puddle);
  float scatter = mix(${ROAD.filmScatter} * damp, ${ROAD.rainScatter} * uRainRate, puddle);
  vec3 roadSample = sampleRoadReflection(roadUv, surfaceMip, scatter);
  vec3 roadMirror = ${finiteRgb('roadSample')};
  if (vReflectionCoord.w > 0.0) {
    float film = ${retained ? 'max(max(damp, puddle), wheelTrace * 0.14)' : 'max(damp, wheelPath * 0.12)'};
    float reflected = min(0.92, roadFresnel * mix(mix(0.28, ${ROAD.wetMirror}, damp), 1.0, puddle) * film * uMirror * uMirrorGain * roadBorder.x * roadBorder.y);
    outgoingLight = mix(outgoingLight, roadMirror + reflectedLight.directSpecular, reflected);
  }
}`;

const MALIBU_SPECULAR = `#include <lights_fragment_end>
float drySurface = 1.0 - smoothstep(0.08, 0.65, max(damp, puddle));
float tarReflectance = mix(mix(1.0, ${TAR_SNAKES.specularShare}, tarSeal * (1.0 - puddle)), ${ROAD.dryGlint} * mix(1.0, ${ROAD.dryTarGlint}, tarSeal), drySurface);
reflectedLight.directSpecular *= tarReflectance;
reflectedLight.indirectSpecular *= tarReflectance;
vec3 puddleGlint = reflectedLight.directSpecular;
float puddlePeak = max(puddleGlint.r, max(puddleGlint.g, puddleGlint.b));
float puddleRolloff = smoothstep(0.0, ${ROAD.puddleGlintFullCoverage}, puddle) * ${ROAD.puddleGlintRolloff};
reflectedLight.directSpecular /= 1.0 + max(0.0, puddlePeak - ${ROAD.puddleGlintKnee}) * puddleRolloff;`;

export interface RoadSurface {
  readonly waves: RoadWaves;
  readonly cover: THREE.Vector4;
  readonly coverWidth: number;
  readonly material: THREE.MeshStandardMaterial;
  readonly retained: THREE.IUniform<number>;
  readonly wetness: THREE.IUniform<number>;
  readonly tarSeal: THREE.IUniform<number>;
  updateRain(rain: number, seconds: number, frameSeconds?: number): void;
}

export function createRoadSurface(reflection: PlanarReflection, laneWidth: number, edge: number, mirrorGain: number = 1, wornMalibu: boolean = false, bridge?: Crossing | null): RoadSurface {
  const cover = bridge ? new THREE.Vector4(bridge.x, bridge.z, bridge.tx, bridge.tz) : new THREE.Vector4();
  const coverWidth = bridge ? bridge.road.halfWidth + TOWN.bridge.beyondCurb : 0;
  const wetness: THREE.IUniform<number> = { value: 1 };
  const tarSeal: THREE.IUniform<number> = { value: 1 };
  const retained = { value: 0 };
  const waves = new RoadWaves();
  const roadTime = { value: 0 };
  const rainRate = { value: 0 };
  const material = new THREE.MeshStandardMaterial({
    ...surfaceMaps('asphalt', wornMalibu ? ROAD.tileMetres / ROAD.scannedTileMetres : 1),
    color: ROAD.tint,
    roughness: 1,
    metalness: 0,
    envMapIntensity: ROAD.environmentIntensity,
  });
  material.addEventListener('dispose', () => waves.texture.dispose());
  material.customProgramCacheKey = () => wornMalibu ? 'malibu-worn-asphalt' : 'pbr-wet-road';
  material.onBeforeCompile = (shader) => {
    const profile = wornMalibu ? '\nvarying vec3 vRoadProfile;' : '';
    const profileAttribute = wornMalibu ? '\nattribute vec3 aRoadProfile;' : '';
    const assignProfile = wornMalibu ? '\nvRoadProfile = aRoadProfile;' : '';
    shader.uniforms['tReflection'] = { value: reflection.target.texture };
    shader.uniforms['uReflectionMatrix'] = { value: reflection.textureMatrix };
    shader.uniforms['uWetness'] = wetness;
    shader.uniforms['uRoadCover'] = { value: cover };
    shader.uniforms['uCoverWidth'] = { value: coverWidth };
    if (wornMalibu) {
      shader.uniforms['tRoadWaves'] = { value: waves.texture };
      shader.uniforms['uWaveRegion'] = { value: waves.region };
    }
    shader.uniforms['uTarSeal'] = tarSeal;
    shader.uniforms['uStandingWater'] = retained;
    shader.uniforms['uRoadTime'] = roadTime;
    shader.uniforms['uRainRate'] = rainRate;
    shader.uniforms['uMirror'] = reflection.strength;
    shader.uniforms['uMirrorGain'] = { value: mirrorGain };
    shader.uniforms['uLaneWidth'] = { value: laneWidth };
    shader.uniforms['uRoadEdge'] = { value: edge };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform mat4 uReflectionMatrix;\nvarying vec4 vReflectionCoord;\nvarying vec3 vRoadWorld;' + profile + profileAttribute)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec4 roadWorld = modelMatrix * vec4(transformed, 1.0);\nvRoadWorld = roadWorld.xyz;\nvReflectionCoord = uReflectionMatrix * vec4(roadWorld.x, roadWorld.y - reliefLift(roadWorld.xz), roadWorld.z, 1.0);' + assignProfile);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${ROAD_PARS}${profile}${wornMalibu ? WAVE_FIELD : ''}`)
      .replace('#include <map_fragment>', asphalt(wornMalibu) + (wornMalibu ? MALIBU_ASPHALT : ''))
      .replace('#include <roughnessmap_fragment>', (wornMalibu ? `float roughnessFactor = mix(roughness * mix(0.78, 0.96, scan.g) - wheelTrace * traffic * ${ROAD.wheelGloss}, mix(${ROAD.dryTar}, ${glsl(TAR_SNAKES.roughness)}, damp), tarSeal);` : '#include <roughnessmap_fragment>') + `\nfloat wetRoughness = mix(${ROAD.puddleRoughness.join(', ')}, distanceFilter);
roughnessFactor = clamp(mix(roughnessFactor * mix(1.0, 0.66, damp) * (1.0 - wheelPath * ${wornMalibu ? "0.11" : "0.16"} - oilStrip * 0.09) + shoulder * 0.12, wetRoughness, puddle), ${ROAD.puddleRoughness[0]}, 1.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
float grainClose = (1.0 - smoothstep(0.025, 0.15, roadFootprint)) * (1.0 - puddle * 0.92);
if (grainClose > 0.01) {
  vec2 microGrain = (texture2D(normalMap, vNormalMapUv * 6.4 + vec2(0.37, 0.71)).xy * 2.0 - 1.0) * 0.55 * grainClose;
  normal = normalize(normal + (viewMatrix * vec4(microGrain.x, 0.0, microGrain.y, 0.0)).xyz);
}
${SPECULAR_ANTIALIAS}
float dropNormMask = (1.0 - smoothstep(0.03, 0.16, roadFootprint)) * puddle * uRainRate;
vec2 dropWave = puddleRipples(vRoadWorld.xz, uRoadTime, dropNormMask);
vec2 dropTilt = dropWave * ${ROAD.rippleTilt}${wornMalibu ? ` + displaced.xy * ${ROAD_WAVES.tilt}` : ''};
normal = normalize(mix(normal, nonPerturbedNormal, max(puddle * 0.94, distanceFilter)) + (viewMatrix * vec4(dropTilt.x, 0.0, dropTilt.y, 0.0)).xyz);`)
      .replace('#include <opaque_fragment>', `${roadReflection(wornMalibu)}\n#include <opaque_fragment>`);
    if (wornMalibu) shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', MALIBU_SPECULAR);
  };
  return { material, waves, cover, coverWidth, wetness, retained, tarSeal, updateRain(rain, seconds, frameSeconds = seconds) {
    const amount = Math.max(0, Math.min(1, rain));
    wetness.value = THREE.MathUtils.lerp(ROAD.dryWetness, 1, amount);
    rainRate.value = amount;
    roadTime.value += Math.min(Math.max(0, frameSeconds), 0.1);
    if (wornMalibu) {
      retained.value = standingWater(retained.value, amount, seconds);
      reflection.setWater(amount, retained.value);
    }
  } };
}

export function roadPaint(colour: number, roughness: number, scuffed = false, water?: Pick<RoadSurface, 'retained' | 'cover' | 'coverWidth'>): THREE.MeshStandardMaterial {
  const material = new THREE.MeshPhysicalMaterial({
    color: colour, roughness, specularIntensity: ROAD.paintSpecularIntensity,
    transparent: true,
    depthWrite: false,
    ...groundOffset('paint'),
  });
  material.customProgramCacheKey = () => scuffed ? 'malibu-road-paint-scuffed' : 'malibu-road-paint';
  const viewport: THREE.IUniform<THREE.Vector2> = { value: new THREE.Vector2(1, 1) };
  material.onBeforeRender = (renderer) => {
    const target = renderer.getRenderTarget();
    if (target) viewport.value.set(target.width, target.height);
    else renderer.getDrawingBufferSize(viewport.value);
  };
  const scuffShader = scuffed ? `
float midPaint = 1.0 - smoothstep(0.06, 0.42, paintFootprint);
float macroWear = filteredRoadNoise(vPaintWorld * 0.88 + vec2(11.3, 4.7), paintFootprint * 0.88);
float tireBands = filteredRoadNoise(vec2(vPaintWorld.x * 1.45, vPaintWorld.y * 0.36) + vec2(3.1, 19.4), paintFootprint * 1.1);
float tireGrime = smoothstep(0.36, 0.76, tireBands * 0.68 + macroWear * 0.32);
float ragged = (1.0 - smoothstep(0.01, 0.14, edgeDistance)) * ${REPAIR.edgeChip};
float scuffFlake = smoothstep(0.51, 0.79, ragged + flecks * 0.46 + paintWeather * 0.32 + tireGrime * 0.38 - edgeDistance * 0.22) * midPaint;
diffuseColor.rgb *= vec3(0.90, 0.89, 0.85) * mix(1.0, 0.64, tireGrime * 0.72);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.088, 0.089, 0.091), scuffFlake * 0.74);
diffuseColor.a *= 1.0 - scuffFlake * ${REPAIR.paintLoss};` : `
diffuseColor.rgb *= vec3(0.92, 0.91, 0.88);`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms['uPaintViewport'] = viewport;
    shader.uniforms['uPaintWater'] = water?.retained ?? { value: 0 };
    shader.uniforms['uRoadCover'] = { value: water?.cover ?? new THREE.Vector4() };
    shader.uniforms['uCoverWidth'] = { value: water?.coverWidth ?? 0 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uPaintViewport;\nattribute vec2 aPaintAcross;\nvarying vec2 vPaintWorld;\nvarying float vPaintAcross;\nvarying vec4 vPaintEdge;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
${PAINT_FOOTPRINT}
vec4 paintPosition = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  paintPosition = instanceMatrix * paintPosition;
#endif
vPaintWorld = (modelMatrix * paintPosition).xz;
vPaintAcross = uv.x;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vPaintWorld;\nvarying float vPaintAcross;\nvarying vec4 vPaintEdge;\nuniform float uPaintWater;\n${ROAD_NOISE}\n${COVERAGE}\n${PAINT_COVERAGE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float paintFootprint = length(fwidth(vPaintWorld));
float nearPaint = 1.0 - smoothstep(${ROAD.paintFootprint.join(', ')}, paintFootprint);
float flecks = filteredRoadNoise(vPaintWorld * 37.0, paintFootprint * 37.0);
float paintWeather = filteredRoadNoise(vPaintWorld * 3.6, paintFootprint * 3.6);
float edgeDistance = min(vPaintAcross, 1.0 - vPaintAcross);
float chipped = smoothstep(0.56, 0.82, flecks * 0.66 + paintWeather * 0.34 - edgeDistance * 0.32);
diffuseColor.rgb = mix(diffuseColor.rgb * (0.8 + 0.2 * paintWeather), vec3(0.078, 0.079, 0.081), chipped * nearPaint * 0.85);${scuffShader}
vec2 paintEdgeFootprint = max(fwidth(vPaintEdge.xy), vec2(0.00001));
float chipScale = max(length(dFdx(vPaintWorld)), length(dFdy(vPaintWorld)));
float edgeBias = smoothstep(0.22, 0.5, max(abs(vPaintEdge.x), abs(vPaintEdge.y)));
float flakes = filteredRoadNoise(vPaintWorld * 17.33 + 3.58, chipScale * 17.33);
float abrasion = filteredRoadNoise(vPaintWorld * 1.28 + 18.4, chipScale * 1.28);
float bare = smoothstep(${ROAD.erosion.join(', ')}, 0.44 * flakes + 0.34 * flecks + 0.22 * abrasion + 0.14 * edgeBias);
float readable = 1.0 - smoothstep(0.017, 0.16, chipScale);
diffuseColor.a *= 1.0 - ${ROAD.paintLoss} * bare * readable;
diffuseColor.rgb *= mix(0.77, 1.0, smoothstep(0.13, 0.84, abrasion));
float paintWater = smoothstep(0.06, 0.96, uPaintWater * rainExposure(vPaintWorld, paintFootprint)) * mix(0.54, 1.0, abrasion);
diffuseColor.a *= mix(1.0, ${ROAD.wetPaintAlpha}, paintWater);
diffuseColor.rgb *= mix(1.0, ${ROAD.wetPaintColour}, paintWater);
diffuseColor.a *= paintAxis(vPaintEdge.x, paintEdgeFootprint.x, vPaintEdge.z) * paintAxis(vPaintEdge.y, paintEdgeFootprint.y, vPaintEdge.w);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, ${ROAD.wetPaintRoughness}, paintWater);`);
  };
  return material;
}
