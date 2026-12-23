import * as THREE from 'three';
import { PIECE_LIGHT, swapped } from './furniture-form.ts';
import { interiorSurface } from './interior-materials.ts';

export type FittingShape = 'round' | 'cone' | 'ring' | 'ball' | 'spines' | 'goods';

export const FITTING = {
  roundSides: 16,
  cone: { neck: 0.4, sides: 24 },
  ring: { tube: 0.045, sides: 6, turns: 20 },
  ball: { around: 9, down: 6 },
  roughness: { round: 0.42, cone: 0.62, ring: 0.5, ball: 0.72, spines: 0.74, goods: 0.52 },
  spine: 0.036,
  packet: { width: 0.115, height: 0.17, facings: 3 },
  shadow: 0.1,
  covers: [[0.2, 0.045, 0.04], [0.03, 0.075, 0.14], [0.045, 0.1, 0.055], [0.34, 0.2, 0.05], [0.46, 0.4, 0.3], [0.045, 0.04, 0.05]],
  packets: [[0.48, 0.06, 0.04], [0.035, 0.14, 0.32], [0.6, 0.36, 0.04], [0.06, 0.24, 0.11], [0.6, 0.58, 0.52], [0.24, 0.07, 0.22]],
} as const;

const glsl = (value: number): string => value.toFixed(4);
const palette = (name: string, tints: readonly (readonly [number, number, number])[]): string => `vec3 ${name}(float pick) {
  ${tints.map((tint, i) => `if (pick < ${glsl((i + 1) / tints.length)}) return vec3(${tint.map(glsl).join(', ')});`).join('\n  ')}
  return vec3(${(tints[0] ?? [1, 1, 1]).map(glsl).join(', ')});
}`;

const STOCK_VERTEX = `
varying vec3 vStockPoint;
varying vec3 vStockSize;
varying vec3 vStockNormal;
flat varying float vStockSeed;`;

const STOCK_FRAGMENT = `
varying vec3 vStockPoint;
varying vec3 vStockSize;
varying vec3 vStockNormal;
flat varying float vStockSeed;
${palette('coverTint', FITTING.covers)}
${palette('packetTint', FITTING.packets)}
float spineEdge(float k) { return k + 0.45 * intHash(vec2(k, vStockSeed)); }
vec3 spineColor(vec3 base) {
  float at = (vStockPoint.x + vStockSize.x * 0.5) / ${glsl(FITTING.spine)};
  float k = floor(at);
  if (at < spineEdge(k)) k -= 1.0;
  float low = spineEdge(k), high = spineEdge(k + 1.0);
  float across = clamp((at - low) / (high - low), 0.0, 1.0);
  float pick = intHash(vec2(k * 1.7, vStockSeed + 3.0)), tone = intHash(vec2(k * 2.3, vStockSeed + 7.0));
  vec3 cover = pick < 0.42 ? base * (0.4 + 0.45 * tone) : coverTint(fract(pick * 7.3)) * (0.75 + 0.5 * tone);
  float height = (vStockPoint.y / vStockSize.y + 0.5) / (0.76 + 0.24 * intHash(vec2(k * 3.1, vStockSeed + 11.0)));
  float title = step(0.35, tone) * smoothstep(0.62, 0.64, height) * (1.0 - smoothstep(0.76, 0.78, height));
  cover = mix(cover, mix(vec3(0.8, 0.72, 0.52), cover, 0.35), title * step(abs(across - 0.5), 0.36));
  float body = mix(0.5, 1.0, smoothstep(0.0, 0.2, across) * smoothstep(0.0, 0.2, 1.0 - across));
  float upright = step(abs(vStockNormal.y), 0.5);
  cover *= mix(0.7, 1.0, upright) * body * mix(1.0, ${glsl(FITTING.shadow)}, upright * step(1.0, height));
  return mix(cover, base * 0.62, smoothstep(0.35, 0.95, fwidth(at)));
}
vec3 packetColor(vec3 base) {
  float rows = max(1.0, floor(vStockSize.y / ${glsl(FITTING.packet.height)} + 0.35));
  vec2 at = vec2((vStockPoint.x + vStockSize.x * 0.5) / ${glsl(FITTING.packet.width)}, (vStockPoint.y / vStockSize.y + 0.5) * rows);
  if (abs(vStockNormal.x) > 0.5) at.x = (vStockPoint.z + vStockSize.z * 0.5) / ${glsl(FITTING.packet.width)};
  vec2 cell = floor(at), local = fract(at);
  float product = floor((cell.x + floor(vStockSeed * 3.0)) / ${glsl(FITTING.packet.facings)});
  float pick = intHash(vec2(product * 1.9, vStockSeed + 5.0)), tone = intHash(vec2(product * 4.1, vStockSeed + 9.0));
  vec3 pack = pick < 0.34 ? base * (0.6 + 0.35 * tone) : packetTint(fract(pick * 5.7)) * (0.8 + 0.35 * tone);
  vec2 inset = min(local, 1.0 - local);
  float label = smoothstep(0.14, 0.17, inset.x) * smoothstep(0.2, 0.23, local.y) * (1.0 - smoothstep(0.5 + 0.2 * tone, 0.53 + 0.2 * tone, local.y));
  pack = mix(pack, mix(vec3(0.86, 0.84, 0.78), pack * 0.4, step(0.6, tone)), label * 0.85);
  float upright = step(abs(vStockNormal.y), 0.5);
  float gap = smoothstep(0.02, 0.07, inset.x) * mix(1.0, smoothstep(0.01, 0.05, inset.y), upright);
  pack *= mix(0.8, 1.0, upright) * mix(0.3, 1.0, gap);
  return mix(pack, base * 0.7, smoothstep(0.35, 0.95, max(fwidth(at.x), fwidth(at.y))));
}`;

export function fittingGeometry(shape: FittingShape): THREE.BufferGeometry {
  switch (shape) {
    case 'round': return new THREE.CylinderGeometry(0.5, 0.5, 1, FITTING.roundSides);
    case 'cone': return new THREE.CylinderGeometry(0.5 * FITTING.cone.neck, 0.5, 1, FITTING.cone.sides);
    case 'ring': return new THREE.TorusGeometry(0.5 - FITTING.ring.tube, FITTING.ring.tube, FITTING.ring.sides, FITTING.ring.turns);
    case 'ball': return new THREE.SphereGeometry(0.5, FITTING.ball.around, FITTING.ball.down);
    case 'spines':
    case 'goods': return new THREE.BoxGeometry(1, 1, 1);
  }
}

export function fittingMaterial(shape: FittingShape): THREE.MeshStandardMaterial {
  const material = interiorSurface(0xffffff, FITTING.roughness[shape], 0, undefined, undefined, 'furniture');
  const room = material.onBeforeCompile, stock = shape === 'spines' || shape === 'goods';
  material.customProgramCacheKey = () => `interior-fitting-${stock ? shape : 'plain'}`;
  material.onBeforeCompile = (shader, renderer) => {
    room.call(material, shader, renderer);
    let fragment = swapped(shader.fragmentShader, 'intSampleLightmass(vIntWorld, intN, uIntCool, uIntHasAtlas, uIntLightmass)', PIECE_LIGHT);
    fragment = swapped(fragment, 'intMicroDetail(vIntWorld, intN, uIntMode, vIntSlab)', 'vec2(1.0, 0.0)');
    if (stock) {
      shader.vertexShader = swapped(shader.vertexShader, '#include <common>', `#include <common>${STOCK_VERTEX}`);
      shader.vertexShader = swapped(shader.vertexShader, '#include <begin_vertex>', `#include <begin_vertex>
vStockSize = vec3(1.0);
vStockSeed = 0.0;
#ifdef USE_INSTANCING
  vStockSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vStockSeed = floor(fract(dot(instanceMatrix[3].xyz, vec3(0.731, 1.317, 0.913))) * 97.0);
#endif
vStockPoint = position * vStockSize;
vStockNormal = normal;`);
      fragment = swapped(fragment, 'diffuseColor.rgb *= intTex.x', `diffuseColor.rgb = ${shape === 'spines' ? 'spineColor' : 'packetColor'}(diffuseColor.rgb);
diffuseColor.rgb *= intTex.x`);
      fragment = swapped(fragment, 'vec3 intFallbackLightmass', `${STOCK_FRAGMENT.trim()}\n\nvec3 intFallbackLightmass`);
    }
    shader.fragmentShader = fragment;
  };
  return material;
}
