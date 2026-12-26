import * as THREE from 'three';
import { HEDGE_BARE_GLSL, HEDGE_LEAVES, HEDGE_VIEWER } from './hedge-leaves.ts';
import { SKIN } from './residence-draft.ts';
import { RESIDENCE_ROOM_GLSL, RESIDENCE_ROOMS } from './residence-rooms.ts';

export const RESIDENCE_FINISH = {
  roughness: 0.88,
  litShare: 0.52,
  lampGlow: 3.2,
  palette: 4,
} as const;

export const RESIDENCE_RIDGES = {
  batten: { pixels: 0.9, every: 0.42, half: 0.028, edge: 0.007, rise: 0.02, gutter: 0.049, gutterEdge: 0.014, gutterShade: 0.4 },
  seam: { pixels: 1.5, every: 0.45, half: 0.017, edge: 0.01, rise: 0.03, shine: 0.12 },
} as const;

const metres = (value: number): string => value.toFixed(3);

const is = (skin: keyof typeof SKIN): string => `abs(vSkin.x - ${SKIN[skin].toFixed(1)}) < 0.5`;

export const RIDGE_GLSL = `
float skinRidge(float away, float reach, float edge, float spread) {
  float soft = max(edge, spread);
  return (1.0 - smoothstep(reach - soft, reach + soft, away)) * min(1.0, reach / soft);
}
float skinAway(float at, float every) { return abs(fract(at / every) - 0.5) * every; }`;

const PATTERN = `${HEDGE_BARE_GLSL}
varying highp vec2 vSkinGround;
varying vec4 vSkin;
varying vec2 vSkinPoint;
varying float vSkinSeed;
uniform float uResidenceNight;
float skinHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float skinNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(skinHash(i), skinHash(i + vec2(1.0, 0.0)), f.x), mix(skinHash(i + vec2(0.0, 1.0)), skinHash(i + 1.0), f.x), f.y);
}
float skinFade(float period, float foot) { return 1.0 - smoothstep(0.22, 0.75, foot / period); }
float skinLip(float t, float period, float foot) { return (1.0 - t) * smoothstep(0.0, max(0.08, 2.5 * foot / period), t); }
${RIDGE_GLSL}
vec3 skinPattern(vec2 p, float foot, float sideFoot) {
  float broad = skinNoise(p * 0.55 + vSkinSeed * 41.0) * 0.6 + skinNoise(p * 2.3 + vSkinSeed * 17.0) * 0.4;
  if (${is('stucco')}) {
    float fine = skinFade(0.05, foot);
    return vec3((skinNoise(p * 24.0) * 0.6 + skinNoise(p * 61.0) * 0.4) * 0.006 * fine, 0.93 + 0.1 * broad, 0.0);
  }
  if (${is('lap')}) {
    float y = p.y / 0.18, t = fract(y), near = skinFade(0.18, foot);
    float board = skinHash(vec2(floor(y), floor(p.x / 3.6 + skinHash(vec2(floor(y), 3.0)) * 5.0)));
    return vec3(skinLip(t, 0.18, foot) * 0.016 * near, mix(0.95, (0.94 + 0.08 * board) * (1.0 - 0.34 * smoothstep(0.86, 0.99, t)), near) * (0.97 + 0.05 * broad), 0.0);
  }
  if (${is('batten')}) {
    float away = skinAway(p.x, ${metres(RESIDENCE_RIDGES.batten.every)}), spread = ${metres(RESIDENCE_RIDGES.batten.pixels)} * sideFoot, near = skinFade(${metres(RESIDENCE_RIDGES.batten.every)}, sideFoot);
    float ridge = skinRidge(away, ${metres(RESIDENCE_RIDGES.batten.half)}, ${metres(RESIDENCE_RIDGES.batten.edge)}, spread);
    float gutter = max(0.0, skinRidge(away, ${metres(RESIDENCE_RIDGES.batten.gutter)}, ${metres(RESIDENCE_RIDGES.batten.gutterEdge)}, spread) - ridge);
    return vec3(ridge * ${metres(RESIDENCE_RIDGES.batten.rise)} * near, mix(0.95, 1.0 - ${metres(RESIDENCE_RIDGES.batten.gutterShade)} * gutter, near), 0.0);
  }
  if (${is('shingle')}) {
    float row = floor(p.y / 0.2), t = fract(p.y / 0.2), near = skinFade(0.22, foot);
    float x = p.x / 0.27 + skinHash(vec2(row, 1.7)) * 7.0, tab = skinHash(vec2(floor(x), row));
    float gap = smoothstep(0.02, 0.09, fract(x)) * smoothstep(0.0, 0.14, t);
    return vec3(skinLip(t, 0.2, foot) * 0.014 * near, mix(0.86, (0.68 + 0.36 * tab) * mix(0.55, 1.0, gap), near) * (0.9 + 0.2 * broad), 0.0);
  }
  if (${is('barrel')}) {
    float col = p.x / 0.27, row = floor(p.y / 0.4), t = fract(p.y / 0.4), near = skinFade(0.27, foot);
    float across = abs(fract(col) - 0.5) * 2.0, dome = sqrt(max(0.0, 1.0 - across * across));
    float tile = skinHash(vec2(floor(col), row + vSkinSeed * 9.0));
    return vec3((dome * 0.07 + skinLip(t, 0.4, foot) * 0.018) * near, mix(0.78, (0.72 + 0.4 * tile) * mix(0.42, 1.0, smoothstep(0.0, 0.55, dome)) * mix(0.66, 1.0, smoothstep(0.0, 0.09, t)), near) * (0.92 + 0.14 * broad), 0.0);
  }
  if (${is('seam')}) {
    float away = skinAway(p.x + ${metres(RESIDENCE_RIDGES.seam.every / 2)}, ${metres(RESIDENCE_RIDGES.seam.every)}), spread = ${metres(RESIDENCE_RIDGES.seam.pixels)} * sideFoot, near = skinFade(${metres(RESIDENCE_RIDGES.seam.every)}, sideFoot);
    float ridge = skinRidge(away, ${metres(RESIDENCE_RIDGES.seam.half)}, ${metres(RESIDENCE_RIDGES.seam.edge)}, spread);
    return vec3(ridge * ${metres(RESIDENCE_RIDGES.seam.rise)} * near, 0.95 + 0.06 * broad + ${metres(RESIDENCE_RIDGES.seam.shine)} * ridge * near, -0.4);
  }
  if (${is('brick')}) {
    float row = floor(p.y / 0.075), near = skinFade(0.1, foot), x = p.x / 0.225 + mod(row, 2.0) * 0.5;
    vec2 cell = vec2(fract(x), fract(p.y / 0.075));
    float face = smoothstep(0.0, 0.06, cell.x) * smoothstep(0.0, 0.17, cell.y);
    return vec3(face * 0.008 * near, mix(0.88, mix(1.32, 0.72 + 0.42 * skinHash(vec2(floor(x), row)), face), near), 0.0);
  }
  if (${is('panel')}) {
    vec2 cell = abs(fract(vec2(p.x / 1.1, p.y / 0.5625)) - 0.5) * 2.0;
    float near = skinFade(0.5, foot), edge = max(cell.x, cell.y);
    return vec3(smoothstep(0.74, 0.8, edge) * 0.018 * near, 1.0 - 0.3 * smoothstep(0.965, 0.99, cell.y) * near - 0.1 * smoothstep(0.7, 0.76, edge) * (1.0 - smoothstep(0.76, 0.84, edge)) * near, 0.0);
  }
  if (${is('gravel')}) return vec3(skinNoise(p * 31.0) * 0.004 * skinFade(0.05, foot), 0.86 + 0.2 * broad + 0.08 * skinNoise(p * 19.0) * skinFade(0.06, foot), 0.0);
  if (${is('plank')}) {
    float row = floor(p.y / 0.14), near = skinFade(0.14, foot), board = skinHash(vec2(row, floor(p.x / 2.4 + skinHash(vec2(row, 5.0)) * 4.0)));
    float grain = skinNoise(vec2(p.x * 2.2 + board * 30.0, p.y * 74.0));
    return vec3(smoothstep(0.0, 0.1, fract(p.y / 0.14)) * 0.007 * near, mix(0.9, (0.72 + 0.3 * board + 0.16 * grain) * mix(0.5, 1.0, smoothstep(0.0, 0.08, fract(p.y / 0.14))), near), 0.0);
  }
  if (${is('leaf')}) {
    float near = skinFade(0.09, foot), tuft = skinNoise(p * 11.0) * 0.55 + skinNoise(p * 27.0) * 0.45;
    float clump = smoothstep(0.1, 0.9, mix(0.5, skinNoise(p * 2.7 + 5.0), skinFade(0.37, foot)) * 0.5 + mix(0.5, skinNoise(p * 6.1), skinFade(0.16, foot)) * 0.5);
    float bare = hedgeBare(vSkinGround), leafy = mix(0.24 + 0.76 * clump, 0.34 + 0.8 * tuft, near * (1.0 - 0.5 * bare));
    return vec3(tuft * 0.018 * near + clump * 0.025 * skinFade(0.37, foot) * bare, leafy * (0.82 + 0.36 * broad) * mix(${HEDGE_LEAVES.under.toFixed(2)}, ${HEDGE_LEAVES.afar.toFixed(2)}, bare), 0.0);
  }
  return vec3(0.0, 1.0, 0.0);
}
vec3 skinBump(vec3 point, vec3 normal, float height, float side) {
  vec3 across = dFdx(point), along = dFdy(point);
  vec3 r1 = cross(along, normal), r2 = cross(normal, across);
  float area = dot(across, r1) * side;
  vec3 slope = sign(area) * (dFdx(height) * r1 + dFdy(height) * r2);
  return normalize(abs(area) * normal - slope);
}
${RESIDENCE_ROOM_GLSL}`;

export interface ResidencePalette {
  readonly roofs: readonly number[];
  readonly accents: readonly number[];
}

const night = { value: 0 };

export const setResidenceNight = (value: number): void => { night.value = value; };

const shades = (tints: readonly number[]): THREE.Color[] =>
  Array.from({ length: RESIDENCE_FINISH.palette }, (_, i) => new THREE.Color(tints[i % tints.length] ?? 0xffffff));

export function residenceMaterial({ roofs, accents }: ResidencePalette): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: RESIDENCE_FINISH.roughness, vertexColors: true });
  const uRoofs = { value: shades(roofs) }, uAccents = { value: shades(accents) };
  material.customProgramCacheKey = () => 'residence';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uRoofs, uAccents, uResidenceNight: night, uHedgeViewer: HEDGE_VIEWER });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aSkin;
varying highp vec2 vSkinGround;
varying vec4 vSkin;
varying vec2 vSkinPoint;
varying float vSkinSeed;
uniform vec3 uRoofs[${RESIDENCE_FINISH.palette}];
uniform vec3 uAccents[${RESIDENCE_FINISH.palette}];`)
      .replace('#include <color_vertex>', `
vec2 skinRoot = vec2(0.0);
vec3 skinWall = vec3(1.0);
vec4 skinPlace = vec4(position, 1.0);
#ifdef USE_INSTANCING
  skinRoot = instanceMatrix[3].xz;
  skinPlace = instanceMatrix * skinPlace;
#endif
vSkinGround = (modelMatrix * skinPlace).xz;
#ifdef USE_INSTANCING_COLOR
  skinWall = instanceColor.rgb;
#endif
vSkin = aSkin;
vSkinPoint = uv;
vSkinSeed = fract(dot(skinRoot, vec2(0.1371, 0.2193)));
int roofPick = int(fract(dot(skinRoot, vec2(0.0719, 0.0437))) * ${RESIDENCE_FINISH.palette.toFixed(1)});
int accentPick = int(fract(dot(skinRoot, vec2(0.0531, 0.0917))) * ${RESIDENCE_FINISH.palette.toFixed(1)});
vec3 skinCoat = aSkin.y < 0.5 || abs(aSkin.x - ${SKIN.glass.toFixed(1)}) < 0.5 ? vec3(1.0) : aSkin.y < 1.5 ? skinWall : aSkin.y < 2.5 ? uRoofs[roofPick] : uAccents[accentPick];
vColor = vec4(color * skinCoat, 1.0);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PATTERN}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec2 skinStep = fwidth(vSkinPoint);
float skinFoot = max(skinStep.x, skinStep.y);
vec3 skinLook = skinPattern(vSkinPoint, skinFoot, skinStep.x);
diffuseColor.rgb *= skinLook.y;
float skinGlass = 0.0, skinGlow = 0.0;
vec3 skinRoom = vec3(0.0);
vec2 skinTilt = vec2(0.0);
if (${is('glow')}) skinGlow = 1.0;
if (${is('glass')}) {
  vec2 grid = fract(vSkinPoint * vSkin.zw);
  vec2 bar = fwidth(vSkinPoint * vSkin.zw) + 0.035 * vec2(1.0, vSkin.w / max(1.0, vSkin.z) * 0.8);
  vec2 edge = min(grid, 1.0 - grid);
  float mullion = 1.0 - min(smoothstep(bar.x * 0.5, bar.x, edge.x), smoothstep(bar.y * 0.5, bar.y, edge.y));
  skinGlass = 1.0 - mullion;
  float home = skinHash(vec2(vSkinSeed * 913.0, floor(vSkin.y + 0.5))), windowSeed = skinHash(vec2(vSkinSeed * 377.0, floor(vSkin.y + 0.5) + 0.5));
  float curtain = homeClosed(windowSeed) ? 1.0 : smoothstep(0.34, 0.3, abs(abs(vSkinPoint.x - 0.5) - 0.5) + 0.12 * skinHash(vec2(vSkinSeed, vSkin.z)));
  vec3 inside;
  skinRoom = homeWindow(vSkinPoint, -dFdx(vViewPosition), -dFdy(vViewPosition), dFdx(vSkinPoint), dFdy(vSkinPoint), normalize(-vViewPosition), windowSeed, curtain, skinFoot, inside) * step(home, ${RESIDENCE_FINISH.litShare.toFixed(2)});
  diffuseColor.rgb = mix(diffuseColor.rgb, inside, skinGlass);
  skinTilt = (vec2(skinHash(floor(vSkinPoint * vSkin.zw) + windowSeed * 91.0), skinHash(floor(vSkinPoint * vSkin.zw) + windowSeed * 47.0 + 9.0)) - 0.5) * ${RESIDENCE_ROOMS.paneTilt.toFixed(3)} * skinGlass;
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(clamp(roughnessFactor + skinLook.z, 0.05, 1.0), 0.07, skinGlass);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = skinBump(-vViewPosition, normal, skinLook.x, faceDirection);
normal = normalize(normal + vec3(skinTilt, 0.0));`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
vec3 glassShine = vec3(mix(${RESIDENCE_ROOMS.glassShine.day.toFixed(3)}, ${RESIDENCE_ROOMS.glassShine.night.toFixed(3)}, uResidenceNight));
material.specularColor = mix(material.specularColor, glassShine, skinGlass);
material.specularColorBlended = mix(material.specularColorBlended, glassShine, skinGlass);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
reflectedLight.indirectSpecular /= 1.0 + reflectedLight.indirectSpecular * skinGlass * uResidenceNight / ${RESIDENCE_ROOMS.nightGlint.toFixed(3)};`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += skinRoom * skinGlass * uResidenceNight;
totalEmissiveRadiance += vColor.rgb * skinGlow * (0.12 + uResidenceNight * ${RESIDENCE_FINISH.lampGlow.toFixed(2)});`);
  };
  return material;
}
