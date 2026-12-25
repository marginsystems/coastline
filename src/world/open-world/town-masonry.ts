import * as THREE from 'three';
import { surfaceMaps } from '../surfaces.ts';

export const MASONRY_TILE = { stucco: 4, brick: 1.4 } as const;

const FINISH_SURFACE = { stucco: 'stucco', brick: 'brick', facade: 'brick', cast: 'concrete' } as const;

const CLADDING = {
  tileMetres: MASONRY_TILE.brick,
  roughness: 0.88,
  normalScale: { stucco: 1.32, brick: 1.48, facade: 1.28, cast: 0.86 },
} as const;

const TINT = {
  luma: [0.213, 0.715, 0.072],
  cast: { base: 0.54, gain: 1.06 },
  stucco: { base: 0.62, gain: 1.76 },
  brick: { gain: 1.28 },
  facade: { base: 0.06, gain: 2.3, clay: 0.28 },
} as const;

const EVEN = { blurLevel: 7.5, meanLevel: 11, share: 0.9 } as const;

const EVEN_BRICK = `
vec3 brickPatch = textureLod(map, vMapUv, ${EVEN.blurLevel.toFixed(1)}).rgb, brickMean = textureLod(map, vMapUv, ${EVEN.meanLevel.toFixed(1)}).rgb;
vec3 bricks = sampledDiffuseColor.rgb * mix(vec3(1.0), brickMean / max(brickPatch, vec3(0.02)), ${EVEN.share});`;

const RELIEF_FADE = { pixels: 2048, levels: [3, 5.4] } as const;

const FADING_RELIEF = THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;', `
float brickLevel = 0.5 * log2(max(length(dFdx(vNormalMapUv)) * length(dFdy(vNormalMapUv)), 1e-12)) + ${Math.log2(RELIEF_FADE.pixels).toFixed(1)};
mapN.xy *= normalScale * (1.0 - smoothstep(${RELIEF_FADE.levels[0].toFixed(1)}, ${RELIEF_FADE.levels[1].toFixed(1)}, brickLevel));`);

const PRECAST = {
  course: 0.87,
  seam: 0.014,
  reveal: 0.052,
  depth: 0.37,
  bleed: 0.1536,
  grain: 4.7,
} as const;

const STAINED_WALL = `
vec2 jointUv = vec2(wallAlong, vWallWorld.y - 0.2);
vec2 jointPixels = max(fwidth(jointUv), vec2(0.0001));
float narrowDrip = wallNoise(vec2(wallAlong * ${PRECAST.grain}, vWallWorld.y * 0.34));
float oxidation = smoothstep(0.56, 0.86, narrowDrip * 0.42 + dripBand * 0.58);
float runoff = oxidation * (0.13 + (1.0 - storyPhase) * 0.26 + 0.14 * uWallWet);
float panelFade = (1.0 - smoothstep(0.15, 0.7, max(jointPixels.x, jointPixels.y))) * (1.0 - abs(vWallNormal.y));
vec3 stained = vec3(1.0) - runoff * vec3(0.75, 0.92, 1.0);`;

const PRECAST_PANELS = `
vec2 pitch = vec2(${PRECAST.course} * (2.0 + step(0.47, fract(dot(street, abs(vWallNormal.xz)) * 0.29))), ${PRECAST.course});
vec2 joint = (fract(jointUv / pitch + 0.5) - 0.5) * pitch;
vec2 jointBand = clamp((min(joint + jointPixels * 0.5, vec2(${PRECAST.seam})) - max(joint - jointPixels * 0.5, vec2(-${PRECAST.seam}))) / jointPixels, 0.0, 1.0);
float panelShade = wallHash(floor(jointUv / pitch));
float bandBleed = (1.0 - smoothstep(0.0, ${PRECAST.reveal}, abs(joint.x))) * ${PRECAST.bleed};
float panel = max(jointBand.x, jointBand.y) * ${PRECAST.depth} + bandBleed;
stained *= 0.95 + 0.10 * panelShade - panel;`;

const APPLY_STAIN = '\ndiffuseColor.rgb *= mix(vec3(1.0), stained, panelFade);';

const FINISH_DETAIL = {
  stucco: '', brick: '', facade: STAINED_WALL + APPLY_STAIN, cast: STAINED_WALL + PRECAST_PANELS + APPLY_STAIN,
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

const WALL_WETNESS: THREE.IUniform<number> = { value: 0 };

export function setTownMasonryWetness(amount: number): void {
  WALL_WETNESS.value = Math.max(0, Math.min(1, amount));
}

export function townMasonry(tileMetres: number = CLADDING.tileMetres, finish: 'facade' | 'stucco' | 'brick' | 'cast' = 'facade'): THREE.MeshStandardMaterial {
  const relief = CLADDING.normalScale[finish];
  const material = new THREE.MeshStandardMaterial({
    ...surfaceMaps(FINISH_SURFACE[finish]),
    roughness: CLADDING.roughness,
    normalScale: new THREE.Vector2(relief, relief),
  });
  const colour = finish === 'cast' || finish === 'stucco'
    ? `diffuseColor.rgb = diffuse * (${TINT[finish].base} + ${TINT[finish].gain} * dot(sampledDiffuseColor.rgb, vec3(${TINT.luma.join(', ')})));`
    : finish === 'brick' ? `${EVEN_BRICK}
diffuseColor.rgb = diffuse * bricks * ${TINT.brick.gain};`
      : `${EVEN_BRICK}
diffuseColor.rgb = diffuse * (${TINT.facade.base} + ${TINT.facade.gain} * mix(vec3(dot(bricks, vec3(${TINT.luma.join(', ')}))), bricks, ${TINT.facade.clay}));`;
  material.customProgramCacheKey = () => `malibu-building-wall-${finish}-${tileMetres}-wet`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uWallWet = WALL_WETNESS;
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
    if (FINISH_SURFACE[finish] === 'brick') shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', FADING_RELIEF);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vWallWorld;
varying vec3 vWallNormal;
uniform float uWallWet;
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
${FINISH_DETAIL[finish]}
float rainStreak = smoothstep(0.58, 0.88, dripBand) * (1.0 - smoothstep(0.0, 0.68, 1.0 - storyPhase)) * smoothstep(2.2, 4.5, vWallWorld.y);
float damp = 0.5 + 0.5 * sin(dot(street, vec2(${SPLASH.drift.join(', ')})) + ${SPLASH.rippleGain} * sin(dot(street, vec2(${SPLASH.ripple.join(', ')}))));
float splash = 1.0 - smoothstep(${SPLASH.edgeStart}, mix(${SPLASH.edgeMin}, ${SPLASH.edgeMax}, damp), vWallWorld.y);
float wetFilm = uWallWet * mix(0.45, 1.0, max(splash, rainStreak * 0.85));
diffuseColor.rgb *= plasterShift * sunBleach * mix(0.89, 1.08, wallPatina);
diffuseColor.rgb *= (1.0 - ledgeShadow * 0.16 - rainStreak * mix(0.14, 0.28, uWallWet));
diffuseColor.rgb *= mix(vec3(1.0), vec3(${SPLASH.tint.join(', ')}), splash);
diffuseColor.rgb *= mix(1.0, 0.74, wetFilm);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor * mix(0.86, 1.12, wallPatina) * mix(1.0, 0.44, wetFilm) + splash * 0.06 * (1.0 - uWallWet), 0.28, 0.98);`);
  };
  return material;
}
