import * as THREE from 'three';
import { matteGround } from '../ground-shine.ts';
import { surfaceMaps, type SurfaceName } from '../surfaces.ts';

export const SLAB = {
  scatter: [0.618, 0.367],
  roughness: [0.84, 0.98],
  mottle: { scale: 1.3, depth: 0.12 },
  kinds: {
    pavement: { surface: 'sidewalk', tile: 2.4, normal: 0.14, gain: 2, variety: 0.1, edge: { width: 0.035, shade: 0.16 } },
    mulch: { surface: 'gravel', tile: 1.6, normal: 0.6, gain: 4, variety: 0.05, edge: { width: 0.06, shade: 0.2 } },
  },
} as const satisfies { readonly kinds: Readonly<Record<string, { readonly surface: SurfaceName; readonly [key: string]: unknown }>>; readonly [key: string]: unknown };

export type SlabKind = keyof typeof SLAB.kinds;

const glsl = (value: number): string => value.toFixed(3);

export function slabMaterial(kind: SlabKind): THREE.MeshStandardMaterial {
  const { scatter, roughness: [low, high], mottle } = SLAB, { surface, tile, normal, gain, variety, edge } = SLAB.kinds[kind];
  const material = new THREE.MeshStandardMaterial({ ...surfaceMaps(surface, 1, 1), color: new THREE.Color(gain, gain, gain), roughness: 1, normalScale: new THREE.Vector2(normal, normal) });
  material.customProgramCacheKey = () => `cast-slab-${kind}`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vSlabAt;\nvarying vec2 vSlabHalf;\nvarying float vSlabPick;')
      .replace('#include <uv_vertex>', `#include <uv_vertex>
vec3 slabSize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
vec3 slabSide = abs(normal), slabPoint = position * slabSize;
vSlabAt = slabSide.y > 0.5 ? slabPoint.xz : slabSide.x > 0.5 ? slabPoint.zy : slabPoint.xy;
vSlabHalf = 0.5 * (slabSide.y > 0.5 ? slabSize.xz : slabSide.x > 0.5 ? slabSize.zy : slabSize.xy);
vSlabPick = fract(float(gl_InstanceID) * ${glsl(scatter[0])});
vec2 slabUv = vSlabAt / ${glsl(tile)} + vec2(vSlabPick, fract(float(gl_InstanceID) * ${glsl(scatter[1])}));
vMapUv = slabUv;
vNormalMapUv = slabUv;
vRoughnessMapUv = slabUv;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec2 vSlabAt;
varying vec2 vSlabHalf;
varying float vSlabPick;
float slabHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float slabNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(slabHash(i), slabHash(i + vec2(1.0, 0.0)), f.x), mix(slabHash(i + vec2(0.0, 1.0)), slabHash(i + vec2(1.0, 1.0)), f.x), f.y);
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
vec2 slabGap = vSlabHalf - abs(vSlabAt);
float slabReach = ${glsl(edge.width)} + fwidth(vSlabAt.x) + fwidth(vSlabAt.y);
float slabRim = (1.0 - smoothstep(0.0, slabReach, min(slabGap.x, slabGap.y))) * ${glsl(edge.width)} / slabReach;
float slabMottle = slabNoise((vSlabAt + vSlabPick * 40.0) * ${glsl(mottle.scale)}) - 0.5;
diffuseColor.rgb *= (1.0 + (vSlabPick - 0.5) * ${glsl(variety)} + slabMottle * ${glsl(mottle.depth)}) * (1.0 - slabRim * ${glsl(edge.shade)});`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(${glsl(low)}, ${glsl(high)}, roughnessFactor);`);
  };
  return matteGround(material);
}
