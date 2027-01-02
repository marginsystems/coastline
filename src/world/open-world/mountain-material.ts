import * as THREE from 'three';
import { RELIEF_UNIFORM } from '../../render/relief.ts';
import { PANORAMA_UV_GLSL } from '../../render/sky-panorama.ts';
import { releaseAfterUpload } from '../../render/texture-release.ts';
import { surfaceUrl, tiledTexture } from '../surfaces.ts';
import { RANGE_FORMAT, type MountainSurface } from './santa-monica-data.ts';

export const MOUNTAIN = {
  drawDepth: [1540, 1596],
  distance: [670, 18400],
  skyLod: 7,
  shadowSoftness: 0.065,
  aerial: [0.000044, 0.000065],
  wet: [0.0008, 1200],
  grassMetres: 179,
  rockMetres: 255,
  normalStrength: [1.15, 1.65],
  cloudHeight: 1850,
  coverMetres: 215,
  cliff: [0.14, 0.43],
  scrub: [0.033, 0.051, 0.017],
  straw: [0.203, 0.144, 0.047],
  stone: [0.264, 0.196, 0.132],
  anisotropy: 16,
} as const;

const VERTEX = `
#include <common>
#ifndef COAST_RELIEF
uniform vec4 uRelief;
#endif
varying vec2 vGrid;
varying vec3 vMountain;
varying vec3 vRay;
void main() {
  vGrid = uv;
  vMountain = position;
  vRay = position - cameraPosition;
  vRay.y -= uRelief.x * uRelief.y;
  float metres = max(length(vRay), 1.0);
  float depth = clamp(log(metres / ${MOUNTAIN.distance[0]}.0) / ${Math.log(MOUNTAIN.distance[1] / MOUNTAIN.distance[0])}, 0.0, 1.0);
  vec3 view = mat3(viewMatrix) * vRay;
  float clipDepth = mix(${MOUNTAIN.drawDepth[0]}.0, ${MOUNTAIN.drawDepth[1]}.0, depth);
  gl_Position = projectionMatrix * vec4(view, max(1.0, -view.z) / clipDepth);
}`;

const FRAGMENT = `
#include <common>
#include <lights_pars_begin>
#include <fog_pars_fragment>
varying vec2 vGrid;
varying vec3 vMountain;
varying vec3 vRay;
uniform highp sampler2D uRangeNormals;
uniform sampler2D uRangeSun;
uniform sampler2D uRangeSky;
uniform sampler2D uDryBrush;
uniform sampler2D uBedrock;
uniform sampler2D uStoneNormal;
uniform sampler2D uBrushNormal;
uniform float uTime;
uniform sampler2D uDaySky;
uniform vec2 uEnergy;
uniform vec3 uSun;
uniform float uDay;
uniform float uSunset;
uniform float uClouds;
${PANORAMA_UV_GLSL}

float rangeHash(vec2 p) {
  vec3 v = fract(p.xyx * 0.1031);
  v += dot(v, v.yzx + 33.33);
  return fract((v.x + v.y) * v.z);
}

float rangeNoise(vec2 st) {
  vec2 p = floor(st), t = fract(st);
  t *= t * (3.0 - 2.0 * t);
  float a = mix(rangeHash(p), rangeHash(p + vec2(1.0, 0.0)), t.x);
  float b = mix(rangeHash(p + vec2(0.0, 1.0)), rangeHash(p + 1.0), t.x);
  return mix(a, b, t.y);
}

float filteredNoise(float value, float footprint) {
  return mix(value, 0.5, smoothstep(0.36, 1.25, footprint));
}

vec3 slopeColour(inout vec3 up, float openness) {
  vec2 soil = vMountain.xz;
  vec2 plot = soil / ${MOUNTAIN.coverMetres}.0;
  mat2 spin = mat2(0.8, -0.6, 0.6, 0.8);
  float bluff = rangeNoise(plot + 0.64 * rangeNoise(plot * 1.67));
  float shrub = rangeNoise(spin * plot * 4.5 + 0.94 * bluff);
  float grain = rangeNoise(plot * 12.3 + 1.4 * shrub);
  vec3 warped = vMountain + 54.0 * vec3(bluff, 0.42 * shrub, 0.65 * shrub + 0.35 * bluff);
  vec2 growth = spin * (warped.xz + grain * 7.0) / ${MOUNTAIN.grassMetres}.0;
  float footprint = length(fwidth(plot));
  float patches = filteredNoise(bluff, footprint);
  float thickets = filteredNoise(shrub, footprint * 4.5);
  float speckle = filteredNoise(grain, footprint * 12.3);
  float patchMix = 0.46 * patches + 0.28 * thickets + 0.26 * speckle;
  vec3 cover = texture2D(uDryBrush, growth).rgb;
  vec2 brushNormal = texture2D(uBrushNormal, growth).xy * 2.0 - 1.0;
  float leaves = clamp(dot(cover, vec3(1.7, 3.3, 0.95)), 0.0, 1.0);
  float slope = 1.0 - up.y;
  float dryness = patchMix + up.z * 0.14 + (openness - 0.53) * 0.8 - slope * 0.38 + (leaves - 0.5) * 0.44;
  vec3 grass = mix(vec3(${MOUNTAIN.scrub.join(', ')}), vec3(${MOUNTAIN.straw.join(', ')}), smoothstep(0.48, 0.74, dryness));
  grass *= mix(0.53, 1.22, leaves);
  vec3 p = warped / ${MOUNTAIN.rockMetres}.0;
  vec3 w = up * up;
  w *= w;
  w /= max(dot(w, vec3(1.0)), 0.001);
  vec3 stone = texture2D(uBedrock, p.zy).rgb * w.x + texture2D(uBedrock, p.xz).rgb * w.y + texture2D(uBedrock, p.xy).rgb * w.z;
  vec2 nx = texture2D(uStoneNormal, p.zy).xy * 2.0 - 1.0;
  vec2 ny = texture2D(uStoneNormal, p.xz).xy * 2.0 - 1.0;
  vec2 nz = texture2D(uStoneNormal, p.xy).xy * 2.0 - 1.0;
  vec3 crag = vec3(0.0, nx.y, nx.x) * w.x + vec3(ny.x, 0.0, ny.y) * w.y + vec3(nz, 0.0) * w.z;
  vec3 brush = vec3(brushNormal * spin, 0.0).xzy;
  float stratum = warped.y + 0.15 * soil.x - 0.07 * soil.y + 8.0 * grain;
  vec2 beds = vec2((soil.x + soil.y) / 64.0, stratum / 13.0);
  float layers = filteredNoise(rangeNoise(beds), length(fwidth(beds)));
  float weathering = smoothstep(${MOUNTAIN.cliff.join(', ')}, slope + 0.24 * (thickets - 0.5) + 0.27 * (speckle - 0.5) + 0.35 * (stone.r - 0.2));
  vec3 rock = mix(vec3(${MOUNTAIN.stone.join(', ')}), stone, 0.75) * mix(0.56, 1.17, layers);
  vec3 tilt = mix(brush * ${MOUNTAIN.normalStrength[0]}, crag * ${MOUNTAIN.normalStrength[1]}, weathering);
  up = normalize(up + tilt - up * dot(up, tilt));
  return mix(grass, rock, weathering) * mix(0.52, 1.32, patchMix);
}

float sunBreaks() {
  vec2 sky = vMountain.xz + uSun.xz * ((${MOUNTAIN.cloudHeight}.0 - vMountain.y) / max(0.1, uSun.y));
  vec2 field = sky / 920.0 + vec2(uTime * 0.003, 0.0);
  float clouds = 0.6 * rangeNoise(field) + 0.4 * rangeNoise(field * 2.3 + 7.0);
  float limit = mix(0.87, 0.24, uClouds);
  return 1.0 - 0.58 * smoothstep(limit - 0.18, limit + 0.18, clouds);
}

vec3 mountainLight(vec3 up, float sky, vec4 field) {
  vec3 fill = ambientLightColor;
  #if NUM_HEMI_LIGHTS > 0
    fill += mix(hemisphereLights[0].groundColor, hemisphereLights[0].skyColor, up.y * 0.5 + 0.5);
  #endif
  vec3 ambient = fill * sky * vec3(0.62, 0.75, 1.05);
  vec3 solar = vec3(0.0);
  #if NUM_DIR_LIGHTS > 0
    solar = directionalLights[0].color;
  #endif
  float west = 1.0 - smoothstep(-0.48, 0.48, uSun.x);
  float horizon = mix(field.x, field.y, west);
  float soft = ${MOUNTAIN.shadowSoftness} + min(0.14, length(fwidth(vGrid) * vec2(textureSize(uRangeSun, 0))) * 0.021);
  float sunlight = smoothstep(horizon - soft, horizon + soft, uSun.y) * smoothstep(-0.025, 0.08, uSun.y);
  float slope = max(dot(up, uSun), 0.0);
  float rebound = mix(field.z * field.z, field.w * field.w, west) * uEnergy.y;
  float fade = smoothstep(-0.025, 0.25, uSun.y);
  vec3 reflected = rebound * fade * vec3(1.0, 0.90, 0.64) / 10.8;
  float sunlit = slope * sunlight;
  return ambient + solar * uDay * sunBreaks() * (sunlit * RECIPROCAL_PI + reflected);
}

vec3 aerialPerspective(vec3 light) {
  vec3 ray = normalize(vRay);
  float d = length(vRay);
  float low = exp(-max(vMountain.y, 0.0) * 0.0026);
  float facing = pow(max(dot(ray, uSun), 0.0), 8.0);
  float scattering = mix(${MOUNTAIN.aerial.join(', ')}, low);
  float haze = 1.0 - exp(-scattering * max(d - 1250.0, 0.0) * (1.0 + 0.74 * uClouds + 0.77 * facing * uDay));
  vec3 photo = textureLod(uDaySky, panoramaUv(ray), ${MOUNTAIN.skyLod}.0).rgb;
  photo /= max(dot(photo, vec3(0.2126, 0.7152, 0.0722)), 0.45);
  vec3 dayAir = mix(vec3(0.37, 0.52, 0.77), photo * 0.6, 0.3 + 0.32 * facing);
  dayAir = mix(dayAir, mix(vec3(0.44, 0.31, 0.38), vec3(0.95, 0.39, 0.17), facing), uSunset);
  dayAir *= 0.84 + 0.16 * low;
  #if defined(USE_FOG) && defined(FOG_EXP2)
    float storm = max(0.0, fogDensity - ${MOUNTAIN.wet[0]}) * ${MOUNTAIN.wet[1]}.0;
    vec3 air = mix(fogColor, dayAir, uDay);
    return mix(mix(light, air, haze), fogColor, 1.0 - exp(-storm * storm));
  #else
    return mix(light, dayAir, haze * uDay);
  #endif
}

void main() {
  vec2 dim = vec2(textureSize(uRangeNormals, 0));
  vec2 centre = (vGrid * (dim - 1.0) + 0.5) / dim;
  vec2 slope = (texture2D(uRangeNormals, centre).xy * 255.0 - ${RANGE_FORMAT.centre}.0) / ${RANGE_FORMAT.gain}.0;
  vec3 up = normalize(vec3(slope.x, sqrt(max(0.005, 1.0 - dot(slope, slope))), slope.y));
  float sky = texture2D(uRangeSky, vGrid).r * uEnergy.x;
  vec4 field = texture2D(uRangeSun, vGrid);
  vec3 surface = slopeColour(up, sky);
  vec3 lit = surface * mountainLight(up, sky, field);
  gl_FragColor = vec4(aerialPerspective(lit), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function mountainTexture(name: string, bytes: Uint8Array, width: number, height: number, format: THREE.PixelFormat): THREE.DataTexture {
  const texture = new THREE.DataTexture(bytes, width, height, format);
  texture.name = name;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = MOUNTAIN.anisotropy;
  texture.needsUpdate = true;
  return releaseAfterUpload(texture);
}

export function mountainMaterial(surface: MountainSurface, sky: THREE.ShaderMaterial): THREE.ShaderMaterial {
  const { width, height, skyScale, bounceScale } = surface.grid;
  const normal = mountainTexture('Santa Monica slopes', surface.normal, 2 * width + 1, 2 * height + 1, THREE.RGFormat);
  const sun = mountainTexture('Ridge horizons and reflected sunlight', surface.sunlight, width, height, THREE.RGBAFormat);
  const ambient = mountainTexture('Mountain skylight', surface.skylight, width, height, THREE.RedFormat);
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.lights, THREE.UniformsLib.fog]);
  for (const key of ['uTime', 'uSun', 'uSunset', 'uDay', 'uClouds', 'uDaySky', 'uSkyProjection']) {
    const value = sky.uniforms[key];
    if (value) uniforms[key] = value;
  }
  Object.assign(uniforms, {
    uRangeNormals: { value: normal },
    uRangeSun: { value: sun },
    uRangeSky: { value: ambient },
    uEnergy: { value: new THREE.Vector2(skyScale, bounceScale) },
    uRelief: RELIEF_UNIFORM,
    uDryBrush: { value: tiledTexture(surfaceUrl('hill_grass', 'diff'), true, 1, 1) },
    uBedrock: { value: tiledTexture(surfaceUrl('hill_rock', 'diff'), true, 1, 1) },
    uStoneNormal: { value: tiledTexture(surfaceUrl('hill_rock', 'nor_gl'), false, 1, 1) },
    uBrushNormal: { value: tiledTexture(surfaceUrl('hill_grass', 'nor_gl'), false, 1, 1) },
  });
  const material = new THREE.ShaderMaterial({ uniforms, lights: true, fog: true, depthFunc: THREE.LessDepth, vertexShader: VERTEX, fragmentShader: FRAGMENT });
  material.name = 'Santa Monica Mountains';
  material.addEventListener('dispose', () => {
    normal.dispose();
    sun.dispose();
    ambient.dispose();
  });
  return material;
}
