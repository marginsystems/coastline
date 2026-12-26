import * as THREE from 'three';
import { loadDecodedTexture } from '../surfaces.ts';
import { STREET_SIDE } from './street-side.ts';

export type InteriorMaterialKind = 'wall' | 'floor' | 'ceiling' | 'furniture' | 'metal' | 'cool-wall' | 'industrial';

export const INTERIOR_LOOK = {
  ambientEmissive: 0x26211b,
  ambientIntensity: 0.34,
  lampEmissiveIntensity: 1.05,
  glassOpacity: 0.26,
  lightmassUrl: 'textures/interior-lightmass.webp',
  storeyHeight: 3.25,
  slab: { across: 1.4, thick: 0.13 },
  wallSpan: 5.5,
  floorSpan: 4.8,
  daylightShare: 0.5,
  surfaceGlow: { knee: 0.5, headroom: 0.5 },
  lampGlow: { knee: 1.4, headroom: 1.4 },
  outlook: {
    metres: 12,
    crown: [1.3, 2.7, 0.7],
    blur: 0.16,
    bar: 0.017,
    day: { zenith: [0.55, 0.85, 1.35], horizon: [1.3, 1.45, 1.6], shade: [0.03, 0.065, 0.02], leaf: [0.24, 0.37, 0.11], lawn: [0.3, 0.42, 0.14], bar: [0.72, 0.7, 0.66] },
    dusk: { zenith: [0.22, 0.24, 0.42], horizon: [1.15, 0.62, 0.34] },
    night: { zenith: [0.012, 0.018, 0.04], horizon: [0.035, 0.045, 0.075], leaf: [0.015, 0.024, 0.05], bar: [0.3, 0.26, 0.2], glare: [0.004, 0.005, 0.009] },
    beach: { shore: 21, foam: 1.6, reach: 260, sand: [1.05, 0.86, 0.6], shallow: [0.26, 0.62, 0.66], deep: [0.07, 0.27, 0.42], surf: [1.25, 1.3, 1.28] },
  },
} as const;

interface LightmassBundle {
  readonly texture: THREE.Texture | null;
  readonly hasAtlas: THREE.IUniform<number>;
  readonly nightMix: THREE.IUniform<number>;
}

let sharedLightmass: LightmassBundle | null = null;

function getLightmassAtlas(): LightmassBundle {
  if (sharedLightmass) return sharedLightmass;
  const hasAtlas: THREE.IUniform<number> = { value: 0 };
  const nightMix: THREE.IUniform<number> = { value: 0 };
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    sharedLightmass = { texture: null, hasAtlas, nightMix };
    return sharedLightmass;
  }
  const texture = loadDecodedTexture(
    INTERIOR_LOOK.lightmassUrl,
    () => { hasAtlas.value = 1; },
    () => { hasAtlas.value = 0; },
  );
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = 4;
  sharedLightmass = { texture, hasAtlas, nightMix };
  return sharedLightmass;
}

export function setInteriorNight(night: number): void {
  getLightmassAtlas().nightMix.value = Math.max(0, Math.min(1, Number.isFinite(night) ? night : 0));
}

const INTERIOR_NOISE_GLSL = `
float intHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float intNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(intHash(i), intHash(i + vec2(1.0, 0.0)), u.x),
    mix(intHash(i + vec2(0.0, 1.0)), intHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
`;

const INTERIOR_SURFACE_GLSL = `${INTERIOR_NOISE_GLSL}
vec2 intQuadUv(vec2 uv, vec2 tile) {
  vec2 clamped = clamp(uv, vec2(0.016), vec2(0.984));
  return (tile + clamped) * 0.5;
}

vec3 intFallbackLightmass(vec3 wp, vec3 wn, float cool) {
  float h = fract(max(wp.y - 0.04, 0.0) / ${INTERIOR_LOOK.storeyHeight.toFixed(2)});
  float wallBand = (0.58 + 0.42 * smoothstep(0.0, 0.24, h)) * (0.76 + 0.24 * (1.0 - smoothstep(0.84, 1.0, h)));
  vec3 tint = mix(vec3(1.02, 0.93, 0.80), vec3(0.90, 0.95, 1.03), cool);
  if (wn.y > 0.65) return tint * 0.92;
  if (wn.y < -0.65) return tint * 0.86;
  return tint * wallBand;
}

vec3 intAtlas(sampler2D atlas, vec2 uv, float metres, float span) {
  float texels = metres / span * 0.5 * float(textureSize(atlas, 0).x);
  return textureLod(atlas, uv, log2(max(texels, 1.0))).rgb;
}

vec3 intSampleLightmass(vec3 wp, vec3 wn, float cool, float hasAtlas, sampler2D atlas) {
  float metres = 0.5 * (length(dFdx(wp)) + length(dFdy(wp)));
  if (hasAtlas < 0.5) return intFallbackLightmass(wp, wn, cool);
  if (wn.y > 0.65) {
    vec2 fuv = fract(wp.xz / ${INTERIOR_LOOK.floorSpan.toFixed(2)});
    return intAtlas(atlas, intQuadUv(fuv, vec2(1.0, 0.0)), metres, ${INTERIOR_LOOK.floorSpan.toFixed(2)});
  }
  if (wn.y < -0.65) {
    vec2 cuv = fract(wp.xz / ${INTERIOR_LOOK.floorSpan.toFixed(2)});
    return intAtlas(atlas, intQuadUv(cuv, vec2(0.0, 1.0)), metres, ${INTERIOR_LOOK.floorSpan.toFixed(2)});
  }
  float run = abs(wn.x) > abs(wn.z) ? wp.z : wp.x;
  float wu = fract(run / ${INTERIOR_LOOK.wallSpan.toFixed(2)});
  float wv = clamp(fract(max(wp.y - 0.04, 0.0) / ${INTERIOR_LOOK.storeyHeight.toFixed(2)}), 0.02, 0.98);
  vec2 tile = cool > 0.5 ? vec2(1.0, 1.0) : vec2(0.0, 0.0);
  return intAtlas(atlas, intQuadUv(vec2(wu, wv), tile), metres, ${INTERIOR_LOOK.wallSpan.toFixed(2)});
}

vec2 intMicroDetail(vec3 wp, vec3 wn, float mode, float slab) {
  if (mode > 1.5) {
    vec2 p = abs(wn.y) > 0.65 ? wp.xz : vec2(abs(wn.x) > abs(wn.z) ? wp.z : wp.x, wp.y);
    float brushed = intNoise(vec2(p.x * 26.0, p.y * 4.5));
    return vec2(0.93 + 0.14 * brushed, (brushed - 0.5) * 0.12);
  }
  if (wn.y > 0.65) {
    float floorH = fract(max(wp.y, 0.0) / ${INTERIOR_LOOK.storeyHeight.toFixed(2)});
    float isSlab = max(slab, 1.0 - smoothstep(0.07, 0.16, floorH));
    if (mode > 0.5) {
      float speck = intNoise(wp.xz * 7.5) * 0.6 + intNoise(wp.xz * 21.0) * 0.4;
      vec2 tileUv = fract(wp.xz / 1.2);
      float grout = min(min(tileUv.x, 1.0 - tileUv.x), min(tileUv.y, 1.0 - tileUv.y));
      float seam = smoothstep(0.008, 0.024, grout);
      float shade = mix(1.0, (0.86 + 0.22 * speck) * mix(0.84, 1.0, seam), isSlab);
      return vec2(shade, (0.5 - speck) * 0.14 * isSlab);
    }
    vec2 plank = wp.xz / vec2(0.22, 1.35);
    plank.y += fract(floor(plank.x) * 0.6180339);
    vec2 seam = min(fract(plank), 1.0 - fract(plank));
    float groove = smoothstep(0.022, 0.06, seam.x) * smoothstep(0.006, 0.018, seam.y);
    float boardTone = 0.90 + 0.20 * intHash(floor(plank));
    float grain = 0.95 + 0.10 * intNoise(vec2(wp.x * 28.0, wp.z * 3.5));
    float woodShade = mix(0.94 + 0.12 * intNoise(wp.xz * 8.0), boardTone * grain * mix(0.76, 1.0, groove), isSlab);
    return vec2(woodShade, (1.0 - groove) * 0.18 * isSlab);
  }
  if (wn.y < -0.65) {
    float plaster = intNoise(wp.xz * 4.5);
    return vec2(0.95 + 0.09 * plaster, 0.04);
  }
  float run = abs(wn.x) > abs(wn.z) ? wp.z : wp.x;
  vec2 wuv = vec2(run, wp.y);
  float fine = intNoise(wuv * 9.0) * 0.6 + intNoise(wuv * 24.0) * 0.4;
  float broad = intNoise(wuv * 1.4);
  float shade = (0.91 + 0.11 * fine) * (0.94 + 0.12 * broad);
  return vec2(shade, (0.5 - fine) * 0.10);
}
`;

export function markInteriorMaterial<T extends THREE.Material>(material: T): T {
  material.userData.skipBuildingSun = true;
  return material;
}

export function limitGlow(fragmentShader: string, glow: { readonly knee: number; readonly headroom: number }): string {
  return fragmentShader.replace('#include <opaque_fragment>', `float intLuma = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
float intOver = max(intLuma - ${glow.knee.toFixed(2)}, 0.0);
outgoingLight *= 1.0 - intOver * intOver / ((intOver + ${glow.headroom.toFixed(2)}) * max(intLuma, 0.0001));
#include <opaque_fragment>`);
}

export function interiorSurface(
  color: number,
  roughness = 0.82,
  metalness = 0,
  emissive: number = INTERIOR_LOOK.ambientEmissive,
  emissiveIntensity: number = INTERIOR_LOOK.ambientIntensity,
  kind: InteriorMaterialKind = 'wall',
): THREE.MeshStandardMaterial {
  const bundle = getLightmassAtlas();
  const cool = kind === 'cool-wall' || kind === 'industrial' ? 1 : 0;
  const mode = kind === 'metal' || metalness >= 0.35 ? 2 : kind === 'industrial' || kind === 'cool-wall' ? 1 : 0;
  const bounce = kind === 'metal' || metalness >= 0.35 ? 0.26 : 0.42;

  const material = markInteriorMaterial(new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity,
  }));

  material.customProgramCacheKey = () => 'interior-lightmass';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uIntLightmass = { value: bundle.texture };
    shader.uniforms.uIntHasAtlas = bundle.hasAtlas;
    shader.uniforms.uIntCool = { value: cool };
    shader.uniforms.uIntMode = { value: mode };
    shader.uniforms.uIntBounce = { value: bounce };
    shader.uniforms.uIntNight = bundle.nightMix;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
varying vec3 vIntWorld;
varying vec3 vIntNorm;
varying float vIntSlab;
#ifdef ${STREET_SIDE.define}
attribute vec2 ${STREET_SIDE.attribute};
varying float vStreetSide;
#endif`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vec4 intPos = vec4(transformed, 1.0);
vec3 intNrm = objectNormal;
vIntSlab = 0.0;
#ifdef USE_INSTANCING
  vIntSlab = step(${INTERIOR_LOOK.slab.across.toFixed(2)}, min(length(instanceMatrix[0].xyz), length(instanceMatrix[2].xyz))) * step(length(instanceMatrix[1].xyz), ${INTERIOR_LOOK.slab.thick.toFixed(2)});
  intPos = instanceMatrix * intPos;
  intNrm = mat3(instanceMatrix) * intNrm;
#endif
vIntWorld = (modelMatrix * intPos).xyz;
vIntNorm = normalize(mat3(modelMatrix) * intNrm);
#ifdef ${STREET_SIDE.define}
vStreetSide = dot(vIntNorm.xz, ${STREET_SIDE.attribute});
#endif`);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uIntLightmass;
uniform float uIntHasAtlas;
uniform float uIntCool;
uniform float uIntMode;
uniform float uIntBounce;
uniform float uIntNight;
varying vec3 vIntWorld;
varying vec3 vIntNorm;
varying float vIntSlab;
#ifdef ${STREET_SIDE.define}
varying float vStreetSide;
#endif
${INTERIOR_SURFACE_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 intN = normalize(vIntNorm);
vec3 intLm = intSampleLightmass(vIntWorld, intN, uIntCool, uIntHasAtlas, uIntLightmass);
vec2 intTex = intMicroDetail(vIntWorld, intN, uIntMode, vIntSlab);
float intDark = mix(0.62, 0.48, uIntNight);
float intLit = mix(1.18, 1.24, uIntNight);
float intIndoor = 1.0;
#ifdef ${STREET_SIDE.define}
intIndoor -= smoothstep(${STREET_SIDE.from.toFixed(2)}, ${STREET_SIDE.to.toFixed(2)}, vStreetSide);
#endif
diffuseColor.rgb *= intTex.x * mix(vec3(1.0), mix(vec3(intDark), vec3(intLit), intLm), intIndoor);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor + intTex.y, 0.08, 0.98);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
vec3 intNightTint = mix(vec3(1.0), mix(vec3(1.18, 1.03, 0.84), vec3(0.94, 1.02, 1.12), uIntCool), uIntNight);
totalEmissiveRadiance += diffuseColor.rgb * intLm * intNightTint * uIntBounce * (1.0 + 0.34 * uIntNight);
totalEmissiveRadiance *= intIndoor;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
float intSky = mix(${INTERIOR_LOOK.daylightShare.toFixed(2)}, 1.0, uIntNight);
intSky = mix(1.0, intSky, intIndoor);
reflectedLight.indirectDiffuse *= intSky;
reflectedLight.indirectSpecular *= intSky;`);
    shader.fragmentShader = limitGlow(shader.fragmentShader, INTERIOR_LOOK.surfaceGlow);
  };

  return material;
}

export function interiorGlass(
  color = 0x9ab4b8,
  opacity: number = INTERIOR_LOOK.glassOpacity,
  side: THREE.Side = THREE.FrontSide,
): THREE.MeshStandardMaterial {
  return markInteriorMaterial(new THREE.MeshStandardMaterial({
    color,
    roughness: 0.14,
    metalness: 0.12,
    transparent: true,
    opacity,
    depthWrite: false,
    side,
    forceSinglePass: true,
  }));
}

export function interiorLamp(color = 0xffebd0, intensity: number = INTERIOR_LOOK.lampEmissiveIntensity): THREE.MeshStandardMaterial {
  const material = markInteriorMaterial(new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.35,
  }));
  material.customProgramCacheKey = () => 'interior-lamp';
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = limitGlow(shader.fragmentShader, INTERIOR_LOOK.lampGlow).replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
#if defined(USE_COLOR) || defined(USE_COLOR_ALPHA) || defined(USE_INSTANCING_COLOR)
totalEmissiveRadiance *= vColor.rgb;
#endif`);
  };
  return material;
}

const vec3 = (parts: readonly [number, number, number]): string => `vec3(${parts.map((part) => part.toFixed(3)).join(', ')})`;

const OUTLOOK = INTERIOR_LOOK.outlook;

export type OutlookPlace = 'garden' | 'beach';

const SKY_GLSL = `
vec3 outlookSky(vec3 ray, float night) {
  float dusk = 4.0 * night * (1.0 - night);
  vec3 zenith = mix(mix(${vec3(OUTLOOK.day.zenith)}, ${vec3(OUTLOOK.night.zenith)}, night), ${vec3(OUTLOOK.dusk.zenith)}, dusk * 0.7);
  vec3 horizon = mix(mix(${vec3(OUTLOOK.day.horizon)}, ${vec3(OUTLOOK.night.horizon)}, night), ${vec3(OUTLOOK.dusk.horizon)}, dusk * 0.7);
  return mix(horizon, zenith, smoothstep(0.02, 0.75, ray.y));
}`;

const BEACH_GLSL = `${INTERIOR_NOISE_GLSL}${SKY_GLSL}
vec3 outlook(vec3 from, vec3 ray, vec3 outward, float seed, float night) {
  vec3 sky = outlookSky(ray, night), light = mix(vec3(1.0), ${vec3(OUTLOOK.night.leaf)}, night);
  float drop = max(-ray.y, 0.0001);
  vec3 ground = ray * (max(from.y, 0.0) / drop);
  float out0 = dot(ground, outward), along = dot(from.xz + ground.xz, vec2(-outward.z, outward.x));
  float shore = ${OUTLOOK.beach.shore.toFixed(1)} + 3.0 * intNoise(vec2(along * 0.09, seed)), past = out0 - shore, soft = max(fwidth(past), 0.05);
  vec3 sand = ${vec3(OUTLOOK.beach.sand)} * (0.86 + 0.22 * intNoise((from.xz + ground.xz) * 1.7)) * mix(1.0, 0.72, smoothstep(-3.5, 0.0, past));
  vec3 water = mix(${vec3(OUTLOOK.beach.shallow)}, ${vec3(OUTLOOK.beach.deep)}, smoothstep(0.0, 60.0, past)) * (0.9 + 0.2 * intNoise(vec2(along * 0.12, past * 0.5)));
  float foam = 1.0 - smoothstep(0.0, ${OUTLOOK.beach.foam.toFixed(1)}, abs(past - 0.8));
  vec3 view = mix(sand, mix(water, ${vec3(OUTLOOK.beach.surf)}, foam * 0.8), smoothstep(-soft, soft, past));
  float far = smoothstep(${(OUTLOOK.beach.shore * 2).toFixed(1)}, ${OUTLOOK.beach.reach.toFixed(1)}, length(ground.xz));
  return mix(mix(view * light, sky, far * 0.35), sky, smoothstep(-0.0035, 0.0005, ray.y));
}
`;

const GARDEN_GLSL = `${INTERIOR_NOISE_GLSL}${SKY_GLSL}
vec3 outlook(vec3 from, vec3 ray, vec3 outward, float seed, float night) {
  float facing = max(dot(ray, outward), 0.06);
  vec3 at = from + ray * (${OUTLOOK.metres.toFixed(1)} / facing);
  float along = dot(at.xz, vec2(-outward.z, outward.x));
  vec3 sky = outlookSky(ray, night);
  float crown = ${OUTLOOK.crown[0].toFixed(2)} + ${OUTLOOK.crown[1].toFixed(2)} * intNoise(vec2(along * 0.21, seed)) + ${OUTLOOK.crown[2].toFixed(2)} * intNoise(vec2(along * 1.4, seed + 7.0));
  vec3 light = mix(vec3(1.0), ${vec3(OUTLOOK.night.leaf)}, night);
  float clump = 0.6 * intNoise(vec2(along, at.y) * 1.3) + 0.4 * intNoise(vec2(along, at.y) * 4.7);
  vec3 leaves = mix(${vec3(OUTLOOK.day.shade)}, ${vec3(OUTLOOK.day.leaf)}, clump * smoothstep(-0.5, 3.0, at.y)) * light;
  vec3 view = mix(leaves, sky, smoothstep(-${OUTLOOK.blur.toFixed(2)}, ${OUTLOOK.blur.toFixed(2)}, at.y - crown));
  float drop = max(-ray.y, 0.0001);
  vec3 ground = from + ray * (max(from.y, 0.0) / drop);
  float lawn = step(dot(ground - from, outward), ${OUTLOOK.metres.toFixed(1)}) * step(ray.y, 0.0);
  return mix(view, ${vec3(OUTLOOK.day.lawn)} * light * (0.8 + 0.4 * intNoise(ground.xz * 0.7)), lawn);
}
`;

export function interiorOutlook(place: OutlookPlace = 'garden'): THREE.MeshBasicMaterial {
  const bundle = getLightmassAtlas();
  const material = markInteriorMaterial(new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }));
  material.customProgramCacheKey = () => `interior-outlook|${place}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uIntNight = bundle.nightMix;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec3 aPane;
varying vec3 vPane;
varying vec3 vPaneAt;
varying vec3 vPaneRay;
varying vec3 vPaneOut;
varying vec2 vPaneUv;
varying vec2 vPaneSize;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
vPane = aPane;
vPaneUv = uv;
vPaneAt = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
vPaneRay = mvPosition.xyz;
vPaneOut = -normalize(mat3(modelMatrix) * instanceMatrix[2].xyz);
vPaneSize = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uIntNight;
varying vec3 vPane;
varying vec3 vPaneAt;
varying vec3 vPaneRay;
varying vec3 vPaneOut;
varying vec2 vPaneUv;
varying vec2 vPaneSize;
${place === 'beach' ? BEACH_GLSL : GARDEN_GLSL}`)
      .replace('#include <opaque_fragment>', `vec3 paneRay = normalize((vec4(vPaneRay, 0.0) * viewMatrix).xyz);
outgoingLight = outlook(vPaneAt, paneRay, normalize(vPaneOut), vPane.z, uIntNight) + ${vec3(OUTLOOK.night.glare)} * uIntNight;
vec2 paneCell = vPaneUv * vPane.xy;
vec2 paneGap = abs(paneCell - floor(paneCell + 0.5)) * vPaneSize / vPane.xy;
float paneEdge = min(paneGap.x, paneGap.y), paneSoft = max(fwidth(paneEdge), 0.001);
outgoingLight = mix(mix(${vec3(OUTLOOK.day.bar)}, ${vec3(OUTLOOK.night.bar)}, uIntNight), outgoingLight, smoothstep(${OUTLOOK.bar.toFixed(3)} - paneSoft, ${OUTLOOK.bar.toFixed(3)} + paneSoft, paneEdge));
#include <opaque_fragment>`);
  };
  return material;
}
