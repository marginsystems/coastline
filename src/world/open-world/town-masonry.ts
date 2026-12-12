import * as THREE from 'three';
import { surfaceMaps } from '../surfaces.ts';

export const MASONRY_TILE = { stucco: 4, brick: 1.4 } as const;

const CLADDING = {
  tileMetres: 2.6,
  roughness: 0.88,
  normalScale: { stucco: 1.32, brick: 1.48, facade: 1.28 },
} as const;

const TINT = {
  luma: [0.213, 0.715, 0.072],
  stucco: { base: 0.62, gain: 1.76 },
  brick: { gain: 1.28 },
  facade: { colour: [0.95, 0.92, 0.87], mix: 0.32, gain: 1.16 },
} as const;

const SPLASH = {
  drift: [0.71, 0.47],
  ripple: [0.17, 0.31],
  rippleGain: 1.7,
  edgeStart: 0.15,
  edgeMin: 0.52,
  edgeMax: 1.22,
  tint: [0.64, 0.60, 0.54],
} as const;

export function townMasonry(tileMetres: number = CLADDING.tileMetres, finish: 'facade' | 'stucco' | 'brick' = 'facade'): THREE.MeshStandardMaterial {
  const relief = CLADDING.normalScale[finish];
  const material = new THREE.MeshStandardMaterial({
    ...surfaceMaps(finish),
    roughness: CLADDING.roughness,
    normalScale: new THREE.Vector2(relief, relief),
  });
  const colour = finish === 'stucco'
    ? `diffuseColor.rgb = diffuse * (${TINT.stucco.base} + ${TINT.stucco.gain} * dot(sampledDiffuseColor.rgb, vec3(${TINT.luma.join(', ')})));`
    : finish === 'brick' ? `diffuseColor.rgb *= ${TINT.brick.gain};`
      : `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${TINT.facade.colour.join(', ')}), ${TINT.facade.mix}) * ${TINT.facade.gain};`;
  material.customProgramCacheKey = () => `malibu-building-wall-${finish}-${tileMetres}`;
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWallWorld;\nvarying vec3 vWallNormal;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vec4 wallPos = vec4(transformed, 1.0);
vec3 wallNorm = normal;
#ifdef USE_INSTANCING
  wallPos = instanceMatrix * wallPos;
  wallNorm = mat3(instanceMatrix) * wallNorm;
#endif
vWallWorld = (modelMatrix * wallPos).xyz;
vWallNormal = normalize(mat3(modelMatrix) * wallNorm);`)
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
      .replace('#include <common>', `#include <common>
varying vec3 vWallWorld;
varying vec3 vWallNormal;
float wallHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wallNoise(vec2 p){
  vec2 cell = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wallHash(cell), wallHash(cell + vec2(1.0, 0.0)), f.x), mix(wallHash(cell + vec2(0.0, 1.0)), wallHash(cell + vec2(1.0, 1.0)), f.x), f.y);
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
#ifdef USE_MAP
  ${colour}
#endif
vec2 street = vWallWorld.xz;
float wallAlong = abs(vWallNormal.x) > 0.5 ? vWallWorld.z : vWallWorld.x;
float wallMacro = wallNoise(vec2(wallAlong, vWallWorld.y) * 0.075 + 3.1);
float wallMed = wallNoise(vec2(wallAlong, vWallWorld.y) * 0.28 + 19.7);
float wallPatina = wallMacro * 0.62 + wallMed * 0.38;
float sunBleach = mix(0.94, 1.07, smoothstep(1.8, 13.0, vWallWorld.y));
vec3 plasterShift = mix(vec3(0.96, 0.95, 0.94), vec3(1.045, 1.015, 0.97), wallMacro);
float dripBand = wallNoise(vec2(wallAlong * 0.92, vWallWorld.y * 0.09) + 47.0);
float storyPhase = fract((vWallWorld.y - 0.25) / 3.45);
float ledgeShadow = (1.0 - smoothstep(0.0, 0.16, 1.0 - storyPhase)) * smoothstep(2.4, 4.2, vWallWorld.y);
float rainStreak = smoothstep(0.58, 0.88, dripBand) * (1.0 - smoothstep(0.0, 0.68, 1.0 - storyPhase)) * smoothstep(2.2, 4.5, vWallWorld.y);
float damp = 0.5 + 0.5 * sin(dot(street, vec2(${SPLASH.drift.join(', ')})) + ${SPLASH.rippleGain} * sin(dot(street, vec2(${SPLASH.ripple.join(', ')}))));
float splash = 1.0 - smoothstep(${SPLASH.edgeStart}, mix(${SPLASH.edgeMin}, ${SPLASH.edgeMax}, damp), vWallWorld.y);
diffuseColor.rgb *= plasterShift * sunBleach * mix(0.89, 1.08, wallPatina);
diffuseColor.rgb *= (1.0 - ledgeShadow * 0.16 - rainStreak * 0.14);
diffuseColor.rgb *= mix(vec3(1.0), vec3(${SPLASH.tint.join(', ')}), splash);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor * mix(0.86, 1.12, wallPatina) + splash * 0.08, 0.44, 0.98);`);
  };
  return material;
}
