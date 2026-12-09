import * as THREE from 'three';
import { surfaceMaps } from '../surfaces.ts';

export const MASONRY_TILE = { stucco: 4, brick: 1.4 } as const;

const CLADDING = { tileMetres: 2.6, roughness: 0.86 } as const;

const TINT = {
  luma: [0.213, 0.715, 0.072],
  stucco: { base: 0.65, gain: 1.7 },
  brick: { gain: 1.25 },
  facade: { colour: [0.95, 0.93, 0.89], mix: 0.36, gain: 1.18 },
} as const;

const SPLASH = {
  drift: [0.71, 0.47],
  ripple: [0.17, 0.31],
  rippleGain: 1.7,
  edgeStart: 0.15,
  edgeMin: 0.48,
  edgeMax: 1.12,
  tint: [0.69, 0.65, 0.59],
} as const;

export function townMasonry(tileMetres: number = CLADDING.tileMetres, finish: 'facade' | 'stucco' | 'brick' = 'facade'): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ ...surfaceMaps(finish), roughness: CLADDING.roughness });
  const colour = finish === 'stucco'
    ? `diffuseColor.rgb = diffuse * (${TINT.stucco.base} + ${TINT.stucco.gain} * dot(sampledDiffuseColor.rgb, vec3(${TINT.luma.join(', ')})));`
    : finish === 'brick' ? `diffuseColor.rgb *= ${TINT.brick.gain};`
      : `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${TINT.facade.colour.join(', ')}), ${TINT.facade.mix}) * ${TINT.facade.gain};`;
  material.customProgramCacheKey = () => `malibu-building-wall-${finish}-${tileMetres}`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWallWorld;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vec4 wallPos = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  wallPos = instanceMatrix * wallPos;
#endif
vWallWorld = (modelMatrix * wallPos).xyz;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
#ifdef USE_INSTANCING
  mat4 wallModel = modelMatrix * instanceMatrix;
  vec3 world = (wallModel * vec4(position, 1.0)).xyz;
  vec3 axis = normalize(mat3(wallModel) * normal);
  vec2 courses = abs(axis.y) > 0.5 ? vec2(world.x, -world.z * sign(axis.y))
    : vec2(abs(axis.x) > 0.5 ? -world.z * sign(axis.x) : world.x * sign(axis.z), world.y);
  courses /= ${tileMetres.toFixed(3)};
  #ifdef USE_MAP
    vMapUv = courses;
  #endif
  #ifdef USE_NORMALMAP
    vNormalMapUv = courses;
  #endif
  #ifdef USE_ROUGHNESSMAP
    vRoughnessMapUv = courses;
  #endif
#endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWallWorld;')
      .replace('#include <map_fragment>', `#include <map_fragment>
#ifdef USE_MAP
  ${colour}
#endif
vec2 street = vWallWorld.xz;
float damp = 0.5 + 0.5 * sin(dot(street, vec2(${SPLASH.drift.join(', ')})) + ${SPLASH.rippleGain} * sin(dot(street, vec2(${SPLASH.ripple.join(', ')}))));
float splash = 1.0 - smoothstep(${SPLASH.edgeStart}, mix(${SPLASH.edgeMin}, ${SPLASH.edgeMax}, damp), vWallWorld.y);
diffuseColor.rgb *= mix(vec3(1.0), vec3(${SPLASH.tint.join(', ')}), splash);`);
  };
  return material;
}
