import * as THREE from 'three';
import { groundShineGlsl } from '../ground-shine.ts';
import { surfaceUrl, tiledTexture } from '../surfaces.ts';

export const LAWN_GROUND = {
  metres: 3.4,
  normalScale: 0.8,
  turned: { across: 0.76, along: 0.65, scale: 0.61, patch: 1.9, edge: [0.3, 0.7] },
  layers: [
    { metres: 8.3, share: 0.5, cos: 0.86, sin: 0.51, shift: 0 },
    { metres: 3.1, share: 0.32, cos: 0.31, sin: 0.95, shift: 71.3 },
    { metres: 1.2, share: 0.18, cos: -0.64, sin: 0.77, shift: 23.9 },
  ],
  lush: [0.24, 0.76],
  dryReach: 0.2,
  dry: [1.25, 1.04, 0.72],
  green: [0.76, 0.98, 0.8],
  stripeMetres: 0.62,
  stripeEdge: 0.35,
  stripeDepth: 0.08,
  stripedShare: 0.45,
  unresolved: [0.3, 1.1],
} as const;

const number = (value: number): string => Number.isInteger(value) ? value.toFixed(1) : String(value);
const list = (values: readonly number[]): string => values.map(number).join(', ');

const growth = ({ metres, share, cos, sin, shift }: typeof LAWN_GROUND.layers[number]): string =>
  `${number(share)} * lawnPatch(x * ${number(cos)} + y * ${number(sin)} + ${number(shift)}, y * ${number(cos)} - x * ${number(sin)}, ${number(metres)}, pixel)`;

export const LAWN_SCALAR_GLSL = `
float lawnStir(float a, float b) { return a * (b + 33.33) + b * (a + 33.33) + a * (a + 33.33); }
float lawnSpin(float a, float b, float d) { return fract((a + b + 2.0 * d) * (a + d)); }
float lawnHash(float x, float y) { return lawnSpin(fract(x * 0.1031), fract(y * 0.1031), lawnStir(fract(x * 0.1031), fract(y * 0.1031))); }
float lawnEase(float t) { return t * t * (3.0 - 2.0 * t); }
float lawnBlend(float a, float b, float t) { return a + (b - a) * t; }
float lawnRow(float x, float y, float t) { return lawnBlend(lawnHash(x, y), lawnHash(x + 1.0, y), t); }
float lawnNoise(float x, float y) { return lawnBlend(lawnRow(floor(x), floor(y), lawnEase(fract(x))), lawnRow(floor(x), floor(y) + 1.0, lawnEase(fract(x))), lawnEase(fract(y))); }
float lawnDetail(float pixel, float metres) { return 1.0 - smoothstep(${list(LAWN_GROUND.unresolved)}, pixel / metres); }
float lawnPatch(float x, float y, float metres, float pixel) { return (lawnNoise(x / metres, y / metres) - 0.5) * lawnDetail(pixel, metres); }
float lawnGrowth(float x, float y, float pixel) { return ${LAWN_GROUND.layers.map(growth).join(' + ')}; }
float lawnLush(float x, float y, float pixel, float dryness) { return smoothstep(${list(LAWN_GROUND.lush)}, 0.5 + lawnGrowth(x, y, pixel) + (0.5 - dryness) * ${number(LAWN_GROUND.dryReach)}); }
float lawnStripe(float across, float pixel) { return (2.0 * smoothstep(-${number(LAWN_GROUND.stripeEdge)}, ${number(LAWN_GROUND.stripeEdge)}, sin(across * ${number(Math.PI / LAWN_GROUND.stripeMetres)})) - 1.0) * lawnDetail(pixel, ${number(LAWN_GROUND.stripeMetres)}); }
`;

const { turned } = LAWN_GROUND;

export const turnedTurfGlsl = (uv: string): string => `mat2(${list([turned.across, -turned.along, turned.along, turned.across])}) * ${uv} * ${number(turned.scale)}`;
export const turnedShareGlsl = (at: string): string => `smoothstep(${list(turned.edge)}, lawnNoise(${at}.x / ${number(turned.patch)}, ${at}.y / ${number(turned.patch)}))`;

const LAWN_FRAGMENT = `
vec2 lawnAt = vMapUv * ${number(LAWN_GROUND.metres)};
float lawnPixel = max(length(dFdx(lawnAt)), length(dFdy(lawnAt)));
vec3 turf = texture2D(map, vMapUv).rgb;
vec3 turnedTurf = texture2D(map, ${turnedTurfGlsl('vMapUv')}).rgb;
turf = mix(turf, turnedTurf, ${turnedShareGlsl('lawnAt')});
turf *= mix(vec3(${list(LAWN_GROUND.dry)}), vec3(${list(LAWN_GROUND.green)}), lawnLush(lawnAt.x, lawnAt.y, lawnPixel, vMow.w));
diffuseColor.rgb *= turf * (1.0 + ${number(LAWN_GROUND.stripeDepth)} * vMow.z * lawnStripe(dot(lawnAt, vMow.xy), lawnPixel));`;

export type Mowing = readonly [number, number, number, number];

const spread = (tone: number, by: number): number => tone * by - Math.floor(tone * by);

export function mowing({ yaw, tone }: { readonly yaw: number; readonly tone: number }): Mowing {
  return [Math.cos(yaw), Math.sin(yaw), spread(tone, 17.31) < LAWN_GROUND.stripedShare ? 1 : 0, spread(tone, 41.77)];
}

export function lawnMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    map: tiledTexture(surfaceUrl('grass', 'diff'), true, 1, 1),
    normalMap: tiledTexture(surfaceUrl('grass', 'nor_gl'), false, 1, 1),
    normalScale: new THREE.Vector2(LAWN_GROUND.normalScale, LAWN_GROUND.normalScale),
    vertexColors: true,
    roughness: 0.96,
  });
  material.customProgramCacheKey = () => 'mown-lawn';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 mow;\nvarying vec4 vMow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMow = mow;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec4 vMow;\n${LAWN_SCALAR_GLSL}`)
      .replace('#include <map_fragment>', LAWN_FRAGMENT)
      .replace('#include <lights_fragment_end>', groundShineGlsl());
  };
  return material;
}
