import * as THREE from 'three';
import { PIXEL_STRIPE } from '../render/pixel-stripe.ts';
import { WALL_WETNESS } from './open-world/wall-wetness.ts';

export const ROOF_DECK = {
  gravel: [0.25, 0.235, 0.21],
  felt: [0.125, 0.128, 0.132],
  membrane: [0.36, 0.35, 0.325],
  share: [0.42, 0.78],
  spread: 5.37,
  roll: 1.05,
  lap: 9,
  seam: 0.03,
  seamShade: [0.93, 0.68, 0.8],
  rollTint: 0.12,
  flashing: 0.45,
  flashingShade: 0.62,
  dirt: 3.2,
  dirtShade: 0.84,
  stainMetres: [11, 3.4],
  stain: 0.26,
  puddleMetres: 7.5,
  puddle: [0.63, 0.7, 0.78],
  puddleShade: 0.74,
  puddleRim: 1.12,
  patch: [7.3, 4.1],
  patchShare: 0.9,
  patchShade: 0.76,
  grainMetres: 0.07,
  grain: [0.5, 0.2, 0.08],
  grainFade: [0.02, 0.12],
  roughness: 0.93,
  wetRoughness: 0.38,
  wetShade: 0.68,
} as const;

const glsl = (value: number): string => Number.isInteger(value) ? `${value}.0` : `${value}`;
const vec = (values: readonly number[]): string => `vec${values.length}(${values.map(glsl).join(', ')})`;

export const ROOF_DECK_GLSL = `
float deckHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float deckNoise(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(deckHash(cell), deckHash(cell + vec2(1.0, 0.0)), f.x), mix(deckHash(cell + vec2(0.0, 1.0)), deckHash(cell + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 roofDeck(vec2 at, vec2 size, float seed, vec2 pixel) {
  float pick = fract(seed * ${glsl(ROOF_DECK.spread)});
  float felt = step(${glsl(ROOF_DECK.share[0])}, pick), pale = step(${glsl(ROOF_DECK.share[1])}, pick);
  vec3 weights = vec3(1.0 - felt, felt - pale, pale);
  vec3 colour = ${vec(ROOF_DECK.gravel)} * weights.x + ${vec(ROOF_DECK.felt)} * weights.y + ${vec(ROOF_DECK.membrane)} * weights.z;
  vec2 laid = size.x > size.y ? at.yx : at;
  vec2 shift = laid + seed * vec2(61.0, 37.0);
  vec2 footprint = size.x > size.y ? pixel.yx : pixel;
  float roll = floor(laid.x / ${glsl(ROOF_DECK.roll)});
  float run = laid.y / ${glsl(ROOF_DECK.lap)} + deckHash(vec2(roll, seed * 31.0));
  float side = abs(fract(laid.x / ${glsl(ROOF_DECK.roll)} + 0.5) - 0.5) * ${glsl(ROOF_DECK.roll)};
  float end = abs(fract(run + 0.5) - 0.5) * ${glsl(ROOF_DECK.lap)};
  float seams = max(stripeCoverage(side, ${glsl(ROOF_DECK.seam)}, footprint.x), stripeCoverage(end, ${glsl(ROOF_DECK.seam)}, footprint.y));
  float rolls = 1.0 - smoothstep(0.3, 0.9, footprint.x / ${glsl(ROOF_DECK.roll)});
  colour *= 1.0 + (deckHash(vec2(roll, floor(run)) + seed) - 0.5) * ${glsl(ROOF_DECK.rollTint)} * rolls * (1.0 - weights.x);
  colour *= mix(1.0, dot(weights, ${vec(ROOF_DECK.seamShade)}), seams);
  float stains = deckNoise(shift / ${glsl(ROOF_DECK.stainMetres[0])}) * 0.65 + deckNoise(shift / ${glsl(ROOF_DECK.stainMetres[1])}) * 0.35;
  colour *= 1.0 + (stains - 0.5) * 2.0 * ${glsl(ROOF_DECK.stain)};
  float pool = deckNoise(shift / ${glsl(ROOF_DECK.puddleMetres)} + 17.0) * 0.8 + deckNoise(shift / 1.3) * 0.2;
  float wetline = smoothstep(${glsl(ROOF_DECK.puddle[0])}, ${glsl(ROOF_DECK.puddle[1])}, pool), silt = smoothstep(${glsl(ROOF_DECK.puddle[1])}, ${glsl(ROOF_DECK.puddle[2])}, pool);
  colour *= mix(1.0, mix(${glsl(ROOF_DECK.puddleRim)}, ${glsl(ROOF_DECK.puddleShade)}, silt), wetline);
  vec2 patchAt = shift / ${vec(ROOF_DECK.patch)};
  vec2 patchBox = abs(fract(patchAt) - 0.5) - 0.18 - 0.22 * deckHash(floor(patchAt) + 5.0);
  float patched = step(${glsl(ROOF_DECK.patchShare)}, deckHash(floor(patchAt) + seed)) * (1.0 - smoothstep(-0.01, 0.01, max(patchBox.x, patchBox.y)));
  colour *= mix(1.0, ${glsl(ROOF_DECK.patchShade)}, patched);
  float grit = deckNoise(laid / ${glsl(ROOF_DECK.grainMetres)}) + deckHash(floor(laid / ${glsl(ROOF_DECK.grainMetres / 2)})) - 1.0;
  colour *= 1.0 + grit * dot(weights, ${vec(ROOF_DECK.grain)}) * (1.0 - smoothstep(${ROOF_DECK.grainFade.map(glsl).join(', ')}, max(footprint.x, footprint.y)));
  vec2 rim = min(at, size - at);
  float edge = min(rim.x, rim.y);
  colour *= mix(${glsl(ROOF_DECK.dirtShade)}, 1.0, smoothstep(0.0, ${glsl(ROOF_DECK.dirt)}, edge));
  return colour * mix(${glsl(ROOF_DECK.flashingShade)}, 1.0, smoothstep(${glsl(ROOF_DECK.flashing - 0.06)}, ${glsl(ROOF_DECK.flashing + 0.06)}, edge));
}`;

export function roofDeckMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: ROOF_DECK.roughness });
  material.customProgramCacheKey = () => 'malibu-roof-deck';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWallWet = WALL_WETNESS;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vDeck;\nflat varying float vDeckSeed;\nvarying float vDeckUp;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
mat4 deckFrame = modelMatrix;
#ifdef USE_INSTANCING
  deckFrame = modelMatrix * instanceMatrix;
#endif
vec2 deckSize = vec2(length(deckFrame[0].xyz), length(deckFrame[2].xyz));
vDeck = vec4((position.xz + 0.5) * deckSize, deckSize);
vDeckSeed = fract(dot(deckFrame[3].xz, vec2(0.01731, 0.02917)));
vDeckUp = normal.y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vDeck;
flat varying float vDeckSeed;
varying float vDeckUp;
uniform float uWallWet;
${PIXEL_STRIPE}
${ROOF_DECK_GLSL}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float deckTop = step(0.5, vDeckUp);
vec2 deckPixel = fwidth(vDeck.xy);
if (deckTop > 0.5) diffuseColor.rgb = roofDeck(vDeck.xy, vDeck.zw, vDeckSeed, deckPixel) * mix(1.0, ${glsl(ROOF_DECK.wetShade)}, uWallWet);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, ${glsl(ROOF_DECK.wetRoughness)}, uWallWet * deckTop);`);
  };
  return material;
}
