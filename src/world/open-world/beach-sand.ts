import * as THREE from 'three';
import { groundShineGlsl } from '../ground-shine.ts';
import { surfaceMaps, surfaceUrl, tiledTexture } from '../surfaces.ts';

export const BEACH_SAND = {
  colourUrl: 'textures/trampled_sand_diff.ktx2',
  normalUrl: 'textures/trampled_sand_nor_gl.ktx2',
  trampleMetres: 15,
  patchMetres: 41,
  patch: [0.12, 0.36],
  dryEdge: [0.3, 0.6],
  share: 0.81,
  setback: [0.055, 0.155],
  apronShare: 0.17,
  shadeMip: 6.5,
  shadeRange: [0.45, 1.5],
  contrast: [1.25, 2.4],
  contrastFootprint: [0.004, 0.03],
  normalShare: 1.03,
  dryRoughness: [0.64, 0.98],
  dampRoughness: [0.11, 0.36],
  specularIntensity: 0.48,
  mottleMetres: [23, 7.5],
  mottle: [0.11, 0.06],
  wetMottle: 0.35,
  normalScale: 0.64,
} as const;

export const SAND_DRIFT_EDGE = {
  noiseMetres: [2.6, 0.8, 0.21],
  noiseShare: [0.5, 0.32, 0.18],
  ragged: 1.15,
  cutoff: 0.5,
  soft: 0.09,
  thin: 0.35,
  dust: 0.42,
  dustReach: 0.34,
} as const;

const glsl = (value: number): string => Number.isInteger(value) ? `${value}.0` : `${value}`;

export const BEACH_SAND_COMMON = `
uniform sampler2D uTrampleColour;
uniform sampler2D uTrampleNormal;
float sandHash(vec2 cell) {
  return fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
}
float sandNoise(vec2 point) {
  vec2 cell = floor(point);
  vec2 f = fract(point);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(sandHash(cell), sandHash(cell + vec2(1.0, 0.0)), u.x), mix(sandHash(cell + vec2(0.0, 1.0)), sandHash(cell + vec2(1.0, 1.0)), u.x), u.y);
}
vec2 trampleUv(vec2 point) {
  return point.yx / ${glsl(BEACH_SAND.trampleMetres)};
}
float sandTrample(vec2 point, float dampness) {
  float patches = sandNoise(point / ${glsl(BEACH_SAND.patchMetres)}) * 0.7 + sandNoise(point / ${glsl(BEACH_SAND.patchMetres / 3)} + 17.0) * 0.3;
  float dry = 1.0 - smoothstep(${glsl(BEACH_SAND.dryEdge[0])}, ${glsl(BEACH_SAND.dryEdge[1])}, dampness);
  float inland = mix(${glsl(BEACH_SAND.apronShare)}, 1.0, smoothstep(${BEACH_SAND.setback.map(glsl).join(', ')}, dampness));
  return inland * smoothstep(${glsl(BEACH_SAND.patch[0])}, ${glsl(BEACH_SAND.patch[1])}, patches) * dry * ${glsl(BEACH_SAND.share)};
}
vec3 sandTrampleColour(vec3 colour, vec2 point, float trample, float dampness) {
  vec2 uv = trampleUv(point);
  float near = dot(texture(uTrampleColour, uv).rgb, vec3(0.2126, 0.7152, 0.0722));
  float broad = dot(textureLod(uTrampleColour, uv, ${glsl(BEACH_SAND.shadeMip)}).rgb, vec3(0.2126, 0.7152, 0.0722));
  float contrast = mix(${glsl(BEACH_SAND.contrast[0])}, ${glsl(BEACH_SAND.contrast[1])}, smoothstep(${glsl(BEACH_SAND.contrastFootprint[0])}, ${glsl(BEACH_SAND.contrastFootprint[1])}, length(fwidth(point))));
  float shade = clamp(pow(max(near / max(broad, 1e-3), 0.0), contrast), ${glsl(BEACH_SAND.shadeRange[0])}, ${glsl(BEACH_SAND.shadeRange[1])});
  float mottle = (sandNoise(point / ${glsl(BEACH_SAND.mottleMetres[0])} + 41.0) - 0.5) * ${glsl(BEACH_SAND.mottle[0] * 2)} + (sandNoise(point / ${glsl(BEACH_SAND.mottleMetres[1])} + 73.0) - 0.5) * ${glsl(BEACH_SAND.mottle[1] * 2)};
  float settle = mix(1.0, ${glsl(BEACH_SAND.wetMottle)}, smoothstep(0.3, 0.9, dampness));
  return colour * mix(1.0, shade, trample) * (1.0 + mottle * settle);
}
vec3 sandTrampleNormal(vec3 mapN, float trample) {
  vec3 trodden = texture(uTrampleNormal, trampleUv(vSandPoint)).xyz * 2.0 - 1.0;
  trodden.xy = trodden.yx * ${glsl(BEACH_SAND.normalShare)};
  return mix(mapN, trodden, trample);
}
`;

export const TRAMPLED_NORMAL_FRAGMENT = THREE.ShaderChunk.normal_fragment_maps.replace(
  'vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;',
  'vec3 mapN = sandTrampleNormal( texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0, trample );',
);

export const SAND_ROUGHNESS_FRAGMENT = `#include <roughnessmap_fragment>
float drySandRoughness = mix(${BEACH_SAND.dryRoughness.map(glsl).join(', ')}, roughnessFactor);
float dampSandRoughness = mix(${BEACH_SAND.dampRoughness.map(glsl).join(', ')}, roughnessFactor);
float swashFilm = smoothstep(0.62, 0.94, vSandDampness);
roughnessFactor = mix(mix(drySandRoughness, dampSandRoughness, vSandDampness), 0.09, swashFilm);`;

export function trampledSandUniforms(): { uTrampleColour: THREE.IUniform<THREE.Texture>; uTrampleNormal: THREE.IUniform<THREE.Texture> } {
  return {
    uTrampleColour: { value: tiledTexture(BEACH_SAND.colourUrl, true, 1, 1) },
    uTrampleNormal: { value: tiledTexture(BEACH_SAND.normalUrl, false, 1, 1) },
  };
}

const DRIFT_EDGE_GLSL = (): string => {
  const { noiseMetres, noiseShare, ragged, cutoff, soft, thin, dust, dustReach } = SAND_DRIFT_EDGE;
  const noise = noiseMetres.map((metres, i) => `sandNoise(vSandPoint / ${glsl(metres)} + ${glsl(i * 19)}) * ${glsl(noiseShare[i] ?? 0)}`).join(' + ');
  return `
float driftReach = vSandDrift + (${noise} - 0.5) * ${glsl(ragged)} * smoothstep(0.0, 0.2, vSandDrift) + (dot(closeGrains, vec3(0.333)) - 0.5) * ${glsl(thin)} * vSandDrift;
diffuseColor.a = max(1.0 - smoothstep(${glsl(cutoff - soft)}, ${glsl(cutoff + soft)}, driftReach), ${glsl(dust)} * (1.0 - smoothstep(${glsl(cutoff)}, ${glsl(cutoff + dustReach)}, driftReach))) * (1.0 - smoothstep(0.85, 1.0, vSandDrift));`;
};

export function beachSandMaterial(color: THREE.ColorRepresentation, lies: 'beach' | 'drift' = 'beach'): THREE.MeshPhysicalMaterial {
  const drift = lies === 'drift';
  const material = new THREE.MeshPhysicalMaterial({
    ...surfaceMaps('beach_sand'), color, roughness: 1, normalScale: new THREE.Vector2(BEACH_SAND.normalScale, BEACH_SAND.normalScale),
    specularIntensity: BEACH_SAND.specularIntensity, transparent: drift, depthWrite: !drift,
  });
  material.customProgramCacheKey = () => drift ? 'malibu-sand-drift' : 'malibu-trampled-sand';
  const grains = tiledTexture(surfaceUrl('beach_sand', 'diff'), true, 1, 1);
  const trodden = trampledSandUniforms();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSandGrain = { value: grains };
    Object.assign(shader.uniforms, trodden);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float aSandDampness;\nvarying float vSandDampness;\nvarying vec2 vSandPoint;${drift ? '\nattribute float aSandDrift;\nvarying float vSandDrift;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvSandDampness = aSandDampness;\nvSandPoint = position.xz;${drift ? '\nvSandDrift = aSandDrift;' : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vSandDampness;\nvarying vec2 vSandPoint;${drift ? '\nvarying float vSandDrift;' : ''}\nuniform sampler2D uSandGrain;\n${BEACH_SAND_COMMON}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
float footprint = length(fwidth(vSandPoint));
float windShift = sin(vSandPoint.x * 0.22) * 1.52 + cos(vSandPoint.y * 0.31) * 0.81;
float windRows = sin(vSandPoint.y * 2.25 + vSandPoint.x * 0.42 + windShift);
float sandLod = 1.0 - smoothstep(0.12, 0.78, footprint);
vec3 closeGrains = texture2D(uSandGrain, vSandPoint * 1.2).rgb;
diffuseColor.rgb = mix(diffuseColor.rgb, closeGrains * vec3(0.78, 0.70, 0.58), sandLod * 0.37);
float trample = sandTrample(vSandPoint, vSandDampness);
diffuseColor.rgb *= 1.16 + windRows * sandLod * 0.076 * (1.0 - trample);
diffuseColor.rgb = sandTrampleColour(diffuseColor.rgb, vSandPoint, trample, vSandDampness);
diffuseColor.rgb *= mix(1.02, 0.56, smoothstep(0.24, 0.83, vSandDampness));${drift ? DRIFT_EDGE_GLSL() : ''}`)
      .replace('#include <normal_fragment_maps>', TRAMPLED_NORMAL_FRAGMENT)
      .replace('#include <roughnessmap_fragment>', SAND_ROUGHNESS_FRAGMENT)
      .replace('#include <lights_fragment_end>', groundShineGlsl('vSandDampness', 'loose'));
  };
  return material;
}
