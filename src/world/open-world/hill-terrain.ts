import * as THREE from 'three';
import { groundShineGlsl } from '../ground-shine.ts';
import { surfaceUrl, tiledTexture } from '../surfaces.ts';

export const HILL_TERRAIN = {
  groundMetres: 26,
  broadScale: 0.23,
  broadOffset: [0.37, 0.61],
  broadShare: [0.3, 0.65],
  rockMetres: 17,
  rockSlope: [0.14, 0.34],
  rockNoise: 0.22,
  beds: [0.78, 1.08],
  branchShade: [0.71, 0.78, 0.54],
  patchMetres: 150,
  speckleMetres: 38,
  dryTint: [1.04, 0.98, 0.84],
  lushTint: [0.74, 1.0, 0.74],
  lushCover: [0.2, 0.62],
  shade: [0.78, 1.12],
  shadeMetres: 23,
  normalScale: 1.35,
  roughness: 1,
  canopy: {
    fieldScale: 0.032,
    fieldOffset: 3,
    lushSoil: [0.76, 0.92, 0.74],
    drySoil: [1.12, 1.02, 0.75],
    stemGreen: [0.4, 0.42, 0.24],
    stemDry: [0.66, 0.58, 0.38],
    dryField: [0.5, 0.87],
    tipLift: 1.28,
    tipShare: 0.55,
    viewTipShare: 0.8,
    bladeShare: 0.85,
    shade: 1,
    reach: [10, 28],
    flat: [0.6, 3],
    share: 0.95,
  },
  chaparral: {
    patchMetres: 64,
    detailMetres: 17,
    edge: [0.40, 0.70],
    northBias: 0.22,
    slopeBias: 0.3,
    rise: [0.8, 5],
    clumpMetres: 1.6,
    crownBump: 0.5,
    crownFade: [0.25, 0.7],
    crownAverage: 0.62,
    grey: [0.075, 0.08, 0.055],
    crown: [0.22, 0.86],
    crownLight: [0.55, 1.35],
    shadow: [0.018, 0.024, 0.01],
    leaf: [0.085, 0.105, 0.032],
    rockShow: 0.57,
    textureShare: [0.65, 1.3],
  },
} as const;

export const HILL_TERRAIN_KEY = 'malibu-scanned-hillside';

const glslFloat = (value: number): string => (Number.isInteger(value) ? value.toFixed(1) : String(value));
const glslList = (values: readonly number[]): string => values.map(glslFloat).join(', ');
const linearList = (values: readonly [number, number, number]): string => {
  const colour = new THREE.Color().setRGB(values[0], values[1], values[2], THREE.SRGBColorSpace);
  return [colour.r, colour.g, colour.b].map((value) => value.toFixed(5)).join(', ');
};
const CANOPY = HILL_TERRAIN.canopy;

export function planarHillUvs(geometry: THREE.BufferGeometry, metres: number = HILL_TERRAIN.groundMetres): void {
  const position = geometry.getAttribute('position');
  const uvs = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    uvs[i * 2] = position.getX(i) / metres;
    uvs[i * 2 + 1] = position.getZ(i) / metres;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

const FRAGMENT_PARS = `#include <common>
uniform sampler2D uHillRock;
varying vec3 vHillWorld;
varying vec3 vHillNormal;
float hillHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hillNoise(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hillHash(cell), hillHash(cell + vec2(1.0, 0.0)), f.x), mix(hillHash(cell + vec2(0.0, 1.0)), hillHash(cell + vec2(1.0, 1.0)), f.x), f.y);
}
vec4 hillCrowns(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  float nearest = 8.0, pick = 0.0;
  vec2 toward = vec2(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 offset = vec2(float(x), float(y));
      float seed = hillHash(cell + offset);
      vec2 centre = offset + vec2(seed, hillHash(cell + offset + 17.0)) * 0.8 + 0.1 - f;
      float d = length(centre) / (0.38 + 0.75 * hillHash(cell + offset + 41.0));
      if (d < nearest) { nearest = d; pick = seed; toward = centre; }
    }
  }
  return vec4(nearest, pick, toward);
}
vec3 hillRockSample(vec3 world, vec3 normal) {
  vec3 weights = normal * normal;
  weights *= weights;
  weights /= max(weights.x + weights.y + weights.z, 0.0001);
  vec3 scaled = world / ${glslFloat(HILL_TERRAIN.rockMetres)};
  return texture2D(uHillRock, scaled.zy).rgb * weights.x + texture2D(uHillRock, scaled.xz).rgb * weights.y + texture2D(uHillRock, scaled.xy).rgb * weights.z;
}`;

const MAP_FRAGMENT = `#ifdef USE_MAP
vec3 hillNear = texture2D(map, vMapUv).rgb;
vec3 hillBroad = texture2D(map, vMapUv * ${glslFloat(HILL_TERRAIN.broadScale)} + vec2(${glslList(HILL_TERRAIN.broadOffset)})).rgb;
float hillPatch = hillNoise(vHillWorld.xz / ${glslFloat(HILL_TERRAIN.patchMetres)});
float hillSpeckle = hillNoise(vHillWorld.xz / ${glslFloat(HILL_TERRAIN.speckleMetres)} + 7.0);
vec3 hillGround = mix(hillNear, hillBroad, mix(${glslList(HILL_TERRAIN.broadShare)}, hillPatch));
hillGround *= mix(vec3(${glslList(HILL_TERRAIN.dryTint)}), vec3(${glslList(HILL_TERRAIN.lushTint)}), smoothstep(${glslList(HILL_TERRAIN.lushCover)}, hillPatch * 0.6 + hillSpeckle * 0.4));
hillGround *= mix(${glslList(HILL_TERRAIN.shade)}, hillNoise(vHillWorld.xz / ${glslFloat(HILL_TERRAIN.shadeMetres)} + 19.0));
float canopyField = hillNoise(vHillWorld.xz * ${glslFloat(CANOPY.fieldScale)} + ${glslFloat(CANOPY.fieldOffset)});
vec3 canopySoil = hillGround * mix(vec3(${glslList(CANOPY.lushSoil)}), vec3(${glslList(CANOPY.drySoil)}), canopyField);
vec3 canopyTip = mix(vec3(${linearList(CANOPY.stemGreen)}), vec3(${linearList(CANOPY.stemDry)}), smoothstep(${glslList(CANOPY.dryField)}, canopyField));
canopyTip = mix(canopySoil * ${glslFloat(CANOPY.tipLift)}, canopyTip, ${glslFloat(CANOPY.viewTipShare)});
vec3 canopyColour = mix(canopySoil, canopyTip, ${glslFloat(CANOPY.bladeShare)}) * ${glslFloat(CANOPY.shade)};
float canopyShare = ${glslFloat(CANOPY.share)} * smoothstep(${glslList(CANOPY.reach)}, distance(cameraPosition.xz, vHillWorld.xz)) * (1.0 - smoothstep(${glslList(CANOPY.flat)}, vHillWorld.y));
hillGround = mix(hillGround, canopyColour, canopyShare);
vec3 hillUp = normalize(vHillNormal);
float hillSlope = 1.0 - clamp(hillUp.y, 0.0, 1.0);
float hillScrubField = hillNoise(vHillWorld.xz / ${glslFloat(HILL_TERRAIN.chaparral.patchMetres)} + 31.0) * 0.7 + hillNoise(vHillWorld.xz / ${glslFloat(HILL_TERRAIN.chaparral.detailMetres)} + 53.0) * 0.3;
float hillNorth = -hillUp.z / max(length(hillUp.xz), 0.0001) * smoothstep(0.02, 0.12, hillSlope);
hillScrubField += hillNorth * ${glslFloat(HILL_TERRAIN.chaparral.northBias)} + hillSlope * ${glslFloat(HILL_TERRAIN.chaparral.slopeBias)};
float hillScrub = smoothstep(${glslList(HILL_TERRAIN.chaparral.edge)}, hillScrubField) * smoothstep(${glslList(HILL_TERRAIN.chaparral.rise)}, vHillWorld.y);
float hillCrownSharp = 1.0 - smoothstep(${glslFloat(HILL_TERRAIN.chaparral.crownFade[0] * HILL_TERRAIN.chaparral.clumpMetres)}, ${glslFloat(HILL_TERRAIN.chaparral.crownFade[1] * HILL_TERRAIN.chaparral.clumpMetres)}, length(fwidth(vHillWorld.xz)));
vec4 hillCrown = vec4(1.0, 0.5, 0.0, 0.0);
vec3 hillChaparral = vec3(0.0);
if (hillScrub > 0.0) {
  hillCrown = hillCrowns(vHillWorld.xz / ${glslFloat(HILL_TERRAIN.chaparral.clumpMetres)});
  float hillClump = (1.0 - smoothstep(${glslList(HILL_TERRAIN.chaparral.crown)}, hillCrown.x)) * mix(${glslList(HILL_TERRAIN.chaparral.crownLight)}, hillCrown.y) * (1.0 - hillCrown.x * 0.5);
  float hillNearLight = clamp(dot(hillNear, vec3(1.0)) * 1.4, 0.0, 1.0);
  hillClump = mix(${glslFloat(HILL_TERRAIN.chaparral.crownAverage)}, hillClump, hillCrownSharp);
  hillChaparral = mix(vec3(${glslList(HILL_TERRAIN.chaparral.shadow)}), mix(vec3(${glslList(HILL_TERRAIN.chaparral.leaf)}), vec3(${glslList(HILL_TERRAIN.chaparral.grey)}), fract(hillCrown.y * 7.31)), clamp(hillClump, 0.0, 1.4)) * mix(${glslList(HILL_TERRAIN.chaparral.textureShare)}, hillNearLight);
}
float bedrock = vHillWorld.y + dot(vHillWorld.xz, vec2(0.09, 0.13)) + 5.2 * hillSpeckle;
float hillBedding = hillNoise(vec2(dot(vHillWorld.xz, vec2(0.11, -0.07)), bedrock * 0.73));
hillBedding = mix(hillBedding, 0.5, smoothstep(0.40, 1.45, fwidth(bedrock)));
float hillRockShare = smoothstep(${glslList(HILL_TERRAIN.rockSlope)}, hillSlope + (hillSpeckle - 0.5) * ${glslFloat(HILL_TERRAIN.rockNoise)});
vec3 stone = hillRockSample(vHillWorld, hillUp) * mix(${glslList(HILL_TERRAIN.beds)}, hillBedding);
float brush = smoothstep(0.36, 0.72, hillScrubField + (hillSpeckle - 0.5) * 0.41);
hillGround *= mix(vec3(1.0), vec3(${glslList(HILL_TERRAIN.branchShade)}), brush);
vec3 hillSurface = mix(hillGround, stone, hillRockShare);
diffuseColor.rgb *= mix(hillSurface, hillChaparral, hillScrub * (1.0 - hillRockShare * ${glslFloat(HILL_TERRAIN.chaparral.rockShow)}));
#endif`;

const NORMAL_FRAGMENT = `#include <normal_fragment_maps>
#ifdef USE_MAP
vec2 hillCrownTilt = -hillCrown.zw * (1.0 - smoothstep(${glslList(HILL_TERRAIN.chaparral.crown)}, hillCrown.x)) * hillScrub * hillCrownSharp * ${glslFloat(HILL_TERRAIN.chaparral.crownBump)};
normal = normalize(normal + (viewMatrix * vec4(hillCrownTilt.x, 0.0, hillCrownTilt.y, 0.0)).xyz);
#endif`;

export interface HillShader {
  uniforms: Record<string, THREE.IUniform>;
  vertexShader: string;
  fragmentShader: string;
}

export function patchHillShader(shader: HillShader, rock: THREE.Texture): void {
  shader.uniforms['uHillRock'] = { value: rock };
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vHillWorld;\nvarying vec3 vHillNormal;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHillWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvHillNormal = normalize(mat3(modelMatrix) * objectNormal);');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', FRAGMENT_PARS)
    .replace('#include <map_fragment>', MAP_FRAGMENT)
    .replace('#include <normal_fragment_maps>', NORMAL_FRAGMENT)
    .replace('#include <lights_fragment_end>', groundShineGlsl(undefined, 'loose'));
}

export function hillTerrainMaterial(): THREE.MeshStandardMaterial {
  const rock = tiledTexture(surfaceUrl('hill_rock', 'diff'), true, 1, 1);
  const material = new THREE.MeshStandardMaterial({
    map: tiledTexture(surfaceUrl('hill_grass', 'diff'), true, 1, 1),
    normalMap: tiledTexture(surfaceUrl('hill_grass', 'nor_gl'), false, 1, 1),
    roughnessMap: tiledTexture(surfaceUrl('hill_grass', 'rough'), false, 1, 1),
    normalScale: new THREE.Vector2(HILL_TERRAIN.normalScale, HILL_TERRAIN.normalScale),
    roughness: HILL_TERRAIN.roughness,
  });
  material.customProgramCacheKey = () => HILL_TERRAIN_KEY;
  material.onBeforeCompile = (shader) => patchHillShader(shader, rock);
  return material;
}
