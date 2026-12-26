import * as THREE from 'three';
import type { World } from '../../../sim/world/world.ts';
import { surfaceUrl, tiledTexture } from '../surfaces.ts';
import { OPEN_LAND_GLSL, openLandUniforms } from './open-land.ts';

export const MEADOW_GROUND = {
  tileMetres: 2.8,
  tint: 0x91ac79,
  surface: 'grass',
  normalScale: 0.56,
  patchMetres: 16,
  closeShare: 0.77,
  lawn: [1.12, 1.04, 0.5],
  lawnShare: 0.54,
  lawnGreen: [0.05, 0.4],
  lawnLift: 1.12,
  shuffle: { closeMetres: 23, patchMetres: 97, broadMetres: 230, picks: 6, blend: [0.2, 0.8], stride: [3.1, 7.3] },
  turn: [0.73, 0.54],
  detailFade: [0.007, 0.032], meanLod: 12, meanOf: { patch: 8, broad: 0.354 },
  mottle: { metres: [1.1, 3.7], share: 0.62, strength: 0.55, fade: [0.12, 0.5] },
} as const;

const glsl = (value: number): string => Number.isInteger(value) ? `${value}.0` : `${value}`;
const list = (values: readonly number[]): string => values.map(glsl).join(', ');
const ground = MEADOW_GROUND, patchScale = ground.tileMetres / ground.patchMetres;

export const MEADOW_GLSL = `${OPEN_LAND_GLSL}
vec3 shuffled(sampler2D art, vec2 at, vec2 dx, vec2 dy, float pick) {
  float low = floor(pick);
  vec2 stride = vec2(${list(ground.shuffle.stride)});
  vec3 one = textureGrad(art, at + sin(stride * low), dx, dy).rgb;
  vec3 two = textureGrad(art, at + sin(stride * (low + 1.0)), dx, dy).rgb;
  return mix(one, two, smoothstep(${list(ground.shuffle.blend)}, pick - low));
}
float meadowDetailGone(vec2 dx, vec2 dy) {
  return smoothstep(${list(ground.detailFade)}, min(length(dx), length(dy)));
}
vec3 meadowGround(sampler2D art, vec2 at, vec2 dx, vec2 dy, vec3 tint) {
  vec2 metres = at * ${glsl(ground.tileMetres)};
  mat2 turned = mat2(${glsl(ground.turn[0])}, -${glsl(ground.turn[1])}, ${glsl(ground.turn[1])}, ${glsl(ground.turn[0])}), broad = mat2(0.31, 0.22, -0.22, 0.31);
  float gone = meadowDetailGone(dx, dy);
  vec3 sod = textureLod(art, at, ${glsl(ground.meanLod)}).rgb, scatter = sod;
  if (gone < 1.0) {
    float closePick = landNoise(metres / ${glsl(ground.shuffle.closeMetres)}) * ${glsl(ground.shuffle.picks)};
    sod = mix(shuffled(art, at, dx, dy, closePick), sod, gone);
    scatter = mix(shuffled(art, turned * at, turned * dx, turned * dy, closePick + 0.5), scatter, gone);
  }
  float mottle = 0.0;
  if (gone > 0.0) {
    mottle = mix(landNoise(metres.yx / ${glsl(ground.mottle.metres[1])} + 31.0), landNoise(turned * metres / ${glsl(ground.mottle.metres[0])}), ${glsl(ground.mottle.share)}) - 0.5;
    mottle *= gone * ${glsl(ground.mottle.strength)} * (1.0 - smoothstep(${list(ground.mottle.fade)}, max(length(dx), length(dy))));
  }
  vec2 patchAt = at * ${glsl(patchScale)};
  vec3 soilPatch = shuffled(art, patchAt, dx * ${glsl(patchScale * ground.meanOf.patch)}, dy * ${glsl(patchScale * ground.meanOf.patch)}, landNoise(metres / ${glsl(ground.shuffle.patchMetres)} + 7.0) * ${glsl(ground.shuffle.picks)});
  float broadPick = landNoise(metres / ${glsl(ground.shuffle.broadMetres)} + 43.0) * ${glsl(ground.shuffle.picks)}, broadBlur = ${glsl(patchScale * ground.meanOf.patch * ground.meanOf.broad)};
  soilPatch = mix(soilPatch, shuffled(art, broad * patchAt, broad * dx * broadBlur, broad * dy * broadBlur, broadPick), 0.5);
  float damp = smoothstep(0.11, 0.32, soilPatch.g);
  vec3 verge = mix(scatter, sod, ${glsl(ground.closeShare)});
  float rootShade = smoothstep(0.045, 0.23, scatter.g);
  float worn = smoothstep(0.14, 0.33, soilPatch.r) * smoothstep(0.25, 0.40, scatter.r);
  verge *= mix(0.77, 1.09, rootShade);
  verge = mix(verge, vec3(0.24, 0.15, 0.072), worn * 0.65);
  verge *= mix(vec3(1.13, 0.82, 0.68), vec3(0.68, 1.10, 0.90), damp);
  vec3 soil = openSoil(tint * verge * (0.85 + 1.04 * soilPatch.g) * (1.0 + mottle), metres, soilPatch.g);
  float lawnTone = dot(soil, vec3(0.2126, 0.7152, 0.0722));
  float lawnGreen = smoothstep(${list(ground.lawnGreen)}, (soil.g - soil.r) / max(soil.g, 0.001));
  return mix(soil, lawnTone * vec3(${list(ground.lawn)}), lawnGreen * ${glsl(ground.lawnShare)}) * mix(1.0, ${glsl(ground.lawnLift)}, lawnGreen);
}`;

export const meadowArt = (): THREE.Texture => tiledTexture(surfaceUrl(ground.surface, 'diff'), true, 1, 1);

export function meadowMaterial(world: World): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    map: meadowArt(), normalMap: tiledTexture(surfaceUrl(ground.surface, 'nor_gl'), false, 1, 1),
    normalScale: new THREE.Vector2(ground.normalScale, ground.normalScale),
    roughness: 0.96, color: ground.tint,
  });
  material.customProgramCacheKey = () => 'malibu-verge';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, openLandUniforms(world));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${MEADOW_GLSL}`)
      .replace('#include <map_fragment>', `vec2 sodDx = dFdx(vMapUv), sodDy = dFdy(vMapUv);
diffuseColor.rgb = meadowGround(map, vMapUv, sodDx, sodDy, diffuseColor.rgb);`)
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;',
        'mapN.xy *= normalScale * (1.0 - meadowDetailGone(sodDx, sodDy));'))
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
reflectedLight.directSpecular *= 0.19;
reflectedLight.indirectSpecular *= 0.28;`);
  };
  return material;
}
