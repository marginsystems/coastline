import { RELIEF_UNIFORM } from '../../render/relief.ts';
import { houseLotAt } from '../../../sim/world/neighborhoods.ts';
import { onGardenPath } from './garden-path.ts';
import { onCornerBed } from './corner-beds.ts';
import { bakeGrassFieldFast, bakeGrassFieldSliced, type BakedGrassField } from './grass-field-bake.ts';
import { onParkPath, PARK_PATH } from '../../../sim/world/park-paths.ts';
import { PARK_CUT_GLSL, parkCuts } from './park-cuts.ts';
import { PAVING_MASK_GLSL, pavingUniforms, type PavingUniforms } from './paving-mask.ts';
import { OPEN_LAND, OPEN_LAND_GLSL, openLandUniforms } from './open-land.ts';
import { GRASS_LAMP_GLSL, grassLamps } from './grass-lamps.ts';
import { APRON, harborApron, onApron } from './harbor-paving.ts';
import { roadsideBlooms } from './roadside-blooms.ts';
import { buildVerge } from './grass-verge.ts';
import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../../../sim/math.ts';
import { hillsHeightAt, moundSurfaceHeight } from '../../../sim/world/mound-height.ts';
import type { MoundSpec } from '../../../sim/world/malibu.ts';
import { nearestRoad } from '../../../sim/world/roads.ts';
import { TOWN_SUN, type TownWeather } from '../../../sim/world/town-weather.ts';
import { blocksNear, rampHeight, sandStartAt, shoreAt, type World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { BUILDING_SUN_SHADER, buildingSunUniforms } from '../../render/building-sun.ts';
import { GrassPatches, GRASS_CELL_VERTEX } from './grass-patches.ts';
import { surfaceUrl, tiledTexture } from '../surfaces.ts';
import { HILL_TERRAIN } from './hill-terrain.ts';
import { garageApronDistance } from './town-curbs.ts';
import { cityLotPaved } from '../../../sim/world/city-lots.ts';
import { groceryLawnCut } from '../../../sim/world/grocery.ts';
import { parkingPadCovers } from '../../../sim/world/street-furniture.ts';
import { shopPavingHeight } from '../../../sim/world/shopfronts.ts';

export { HILL_EROSION, HILL_RIDGES, gullyCount, hillsHeightAt, moundErosion, moundRidge, moundSurfaceHeight } from '../../../sim/world/mound-height.ts';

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
  turn: [0.73, 0.54], broadBlur: 0.354,
  detailFade: [0.007, 0.032], meanLod: 12,
  mottle: { metres: [1.1, 3.7], share: 0.62, strength: 0.55, fade: [0.12, 0.5] },
} as const;

const glsl = (value: number): string => Number.isInteger(value) ? `${value}.0` : `${value}`;

const SHUFFLED_GLSL = `
vec3 shuffled(sampler2D art, vec2 at, vec2 dx, vec2 dy, float pick) {
  float low = floor(pick);
  vec2 stride = vec2(${MEADOW_GROUND.shuffle.stride.join(', ')});
  vec3 one = textureGrad(art, at + sin(stride * low), dx, dy).rgb;
  vec3 two = textureGrad(art, at + sin(stride * (low + 1.0)), dx, dy).rgb;
  return mix(one, two, smoothstep(${MEADOW_GROUND.shuffle.blend.join(', ')}, pick - low));
}`;

export function meadowMaterial(world: World): THREE.MeshStandardMaterial {
  const ground = MEADOW_GROUND;
  const map = tiledTexture(surfaceUrl(ground.surface, 'diff'), true, 1, 1);
  const normalMap = tiledTexture(surfaceUrl(ground.surface, 'nor_gl'), false, 1, 1);
  const material = new THREE.MeshStandardMaterial({
    map, normalMap, normalScale: new THREE.Vector2(ground.normalScale, ground.normalScale),
    roughness: 0.96, color: ground.tint,
  });
  material.customProgramCacheKey = () => 'malibu-verge';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, openLandUniforms(world));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
${OPEN_LAND_GLSL}
${SHUFFLED_GLSL}`)
      .replace('#include <map_fragment>', `
vec2 sodAt = vMapUv * ${ground.tileMetres}, sodDx = dFdx(vMapUv), sodDy = dFdy(vMapUv);
mat2 turned = mat2(${ground.turn[0]}, -${ground.turn[1]}, ${ground.turn[1]}, ${ground.turn[0]});
float detailGone = smoothstep(${ground.detailFade.join(', ')}, min(length(sodDx), length(sodDy)));
vec3 sod = textureLod(map, vMapUv, ${glsl(ground.meanLod)}).rgb, scatter = sod;
if (detailGone < 1.0) {
  float closePick = landNoise(sodAt / ${glsl(ground.shuffle.closeMetres)}) * ${glsl(ground.shuffle.picks)};
  sod = mix(shuffled(map, vMapUv, sodDx, sodDy, closePick), sod, detailGone);
  scatter = mix(shuffled(map, turned * vMapUv, turned * sodDx, turned * sodDy, closePick + 0.5), scatter, detailGone);
}
float mottle = 0.0;
if (detailGone > 0.0) {
  mottle = mix(landNoise(sodAt.yx / ${glsl(ground.mottle.metres[1])} + 31.0), landNoise(turned * sodAt / ${glsl(ground.mottle.metres[0])}), ${glsl(ground.mottle.share)}) - 0.5;
  mottle *= detailGone * ${glsl(ground.mottle.strength)} * (1.0 - smoothstep(${ground.mottle.fade.join(', ')}, max(length(sodDx), length(sodDy))));
}
vec2 patchAt = vMapUv * ${(ground.tileMetres / ground.patchMetres).toFixed(4)};
vec2 patchDx = sodDx * ${glsl(ground.tileMetres / ground.patchMetres * 8)}, patchDy = sodDy * ${glsl(ground.tileMetres / ground.patchMetres * 8)};
mat2 broad = mat2(0.31, 0.22, -0.22, 0.31);
float broadPick = landNoise(sodAt / ${glsl(ground.shuffle.broadMetres)} + 43.0) * ${glsl(ground.shuffle.picks)};
vec3 soilPatch = mix(shuffled(map, patchAt, patchDx, patchDy, landNoise(sodAt / ${glsl(ground.shuffle.patchMetres)} + 7.0) * ${glsl(ground.shuffle.picks)}), shuffled(map, broad * patchAt, broad * patchDx * ${glsl(ground.broadBlur)}, broad * patchDy * ${glsl(ground.broadBlur)}, broadPick), 0.5);
float damp = smoothstep(0.11, 0.32, soilPatch.g);
vec3 verge = mix(scatter, sod, ${ground.closeShare});
float rootShade = smoothstep(0.045, 0.23, scatter.g);
float worn = smoothstep(0.14, 0.33, soilPatch.r) * smoothstep(0.25, 0.40, scatter.r);
verge *= mix(0.77, 1.09, rootShade);
verge = mix(verge, vec3(0.24, 0.15, 0.072), worn * 0.65);
verge *= mix(vec3(1.13, 0.82, 0.68), vec3(0.68, 1.10, 0.90), damp);
diffuseColor.rgb *= verge * (0.85 + 1.04 * soilPatch.g) * (1.0 + mottle);
diffuseColor.rgb = openSoil(diffuseColor.rgb, vMapUv * ${ground.tileMetres}, soilPatch.g);
float lawnTone = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
float lawnGreen = smoothstep(${ground.lawnGreen.join(', ')}, (diffuseColor.g - diffuseColor.r) / max(diffuseColor.g, 0.001));
diffuseColor.rgb = mix(diffuseColor.rgb, lawnTone * vec3(${ground.lawn.join(', ')}), lawnGreen * ${ground.lawnShare}) * mix(1.0, ${ground.lawnLift}, lawnGreen);`)
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('mapN.xy *= normalScale;',
        `mapN.xy *= normalScale * (1.0 - detailGone);`))
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
reflectedLight.directSpecular *= 0.19;
reflectedLight.indirectSpecular *= 0.28;`);
  };
  return material;
}

export const LUSH_GRASS = {
  pathFade: [1.96, 2.25],
  fieldWidth: 512,
  fieldHeight: 320,
  roadQueryReach: 20,
  streetClearance: 4.8,
  openRoadClearance: 3.8,
  roadFeather: 4.2,
  blockMargin: 1.4,
  blockFeather: 2.8,
  garagePadMargin: 1.4,
  garageFeather: 4.5,
  rampMargin: 3,
  sandMargin: 1.5,
  sandFeather: 5,
  shoreMargin: 4,
  nearCount: 260_000,
  nearTile: 36,
  nearScale: 0.174,
  nearWidth: 0.092,
  nearSegments: 2,
  nearLeaves: 2,
  farCount: 180_000,
  farTile: 120,
  farInner: 14,
  farScale: 0.191,
  farWidth: 0.108,
  farSegments: 2,
  bladePixels: [0.21, 0.62],
  farSkyNormal: 0.15,
  nearSkyNormal: 0.39,
  carRadius: 2.8,
  daySunStrength: 1.62,
  stormSunStrength: 0.72,
  nightMoonStrength: 0.25,
  daySkyStrength: 0.78,
  nightSkyStrength: 0.6,
  dayGroundStrength: 0.21,
  nightGroundStrength: 0.6,
  duskWarmth: 0.45,
  bakeSliceMs: 8,
} as const;

export interface GrassSample {
  readonly height: number;
  readonly density: number;
  readonly hillShare: number;
}

export type { BakedGrassField } from './grass-field-bake.ts';

export interface LushGrass {
  readonly group: THREE.Group;
  readonly overlays: readonly THREE.Object3D[];
  update(x: number, z: number, seconds: number, density: number, weather: TownWeather, viewportHeight: number): void;
  dispose(): void;
}

export const MOUND_MESH = {
  edgeMetres: 4.5,
  segments: [24, 128],
  rings: [6, 64],
  baseDrop: -0.5,
} as const;

export function moundGeometry(mound: MoundSpec, detail: number = 1): THREE.BufferGeometry {
  const radius = (mound.rx + mound.rz) / 2;
  const edge = MOUND_MESH.edgeMetres / detail;
  const segments = Math.round(clamp((2 * Math.PI * radius) / edge, ...MOUND_MESH.segments));
  const rings = Math.round(clamp(radius / edge, ...MOUND_MESH.rings));
  const positions: number[] = [mound.x, moundSurfaceHeight(mound, mound.x, mound.z), mound.z];
  const indices: number[] = [];
  for (let ring = 1; ring <= rings; ring++) {
    const r = ring / rings;
    for (let segment = 0; segment < segments; segment++) {
      const angle = (segment / segments) * Math.PI * 2;
      const x = mound.x + Math.cos(angle) * r * mound.rx;
      const z = mound.z + Math.sin(angle) * r * mound.rz;
      const height = moundSurfaceHeight(mound, x, z);
      positions.push(x, ring === rings || height <= 0 ? MOUND_MESH.baseDrop : height, z);
    }
  }
  const at = (ring: number, segment: number): number => (ring === 0 ? 0 : 1 + (ring - 1) * segments + (segment % segments));
  for (let segment = 0; segment < segments; segment++) indices.push(0, at(1, segment + 1), at(1, segment));
  for (let ring = 1; ring < rings; ring++) {
    for (let segment = 0; segment < segments; segment++) {
      const a = at(ring, segment), b = at(ring, segment + 1), c = at(ring + 1, segment), d = at(ring + 1, segment + 1);
      indices.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function grassMaskAt(world: World, x: number, z: number, cellReach = 0): GrassSample {
  const height = hillsHeightAt(world.mounds, x, z);
  const hillShare = clamp(height / 18, 0, 1);
  if (houseLotAt(world.houseLots, x, z) || onCornerBed(world, x, z, cellReach) || onGardenPath(world, x, z, cellReach) || onParkPath(world.trails, x, z, PARK_PATH.shoulder) || z >= shoreAt(world.map, x) - LUSH_GRASS.shoreMargin) {
    return { height, density: 0, hillShare };
  }
  const sandEdge = sandStartAt(world, x) - LUSH_GRASS.sandMargin;
  let density = 1 - smoothstep(sandEdge - LUSH_GRASS.sandFeather, sandEdge, z);
  if (density <= 0) return { height, density: 0, hillShare };

  const roadHit = nearestRoad(world.index, x, z, LUSH_GRASS.roadQueryReach);
  if (roadHit) {
    const clearance = roadHit.road.kind === 'street' ? LUSH_GRASS.streetClearance : LUSH_GRASS.openRoadClearance;
    const edge = roadHit.road.halfWidth + clearance;
    density *= smoothstep(edge, edge + LUSH_GRASS.roadFeather, roadHit.distance);
    if (density <= 0) return { height, density: 0, hillShare };
  }

  for (const garage of world.garages) {
    const dist = garageApronDistance(garage, x, z);
    const padEdge = LUSH_GRASS.garagePadMargin;
    if (dist < padEdge + LUSH_GRASS.garageFeather) {
      density *= smoothstep(padEdge, padEdge + LUSH_GRASS.garageFeather, dist);
      if (density <= 0) return { height, density: 0, hillShare };
    }
  }

  if (world.grocery && groceryLawnCut(world.grocery, x, z, LUSH_GRASS.garagePadMargin)) return { height, density: 0, hillShare };
  if (cityLotPaved(world.cityLots, x, z, LUSH_GRASS.garagePadMargin)) return { height, density: 0, hillShare };
  if (shopPavingHeight(world, x, z, 0.35) > 0) return { height, density: 0, hillShare };

  for (const ramp of world.ramps) {
    if (rampHeight(ramp, x, z) > 0) return { height, density: 0, hillShare };
    const dist = Math.hypot(x - ramp.x, z - ramp.z);
    if (dist < Math.max(ramp.length, ramp.width) * 0.55 + LUSH_GRASS.rampMargin) {
      return { height, density: 0, hillShare };
    }
  }

  const nearby = blocksNear(world, x, z, Math.max(LUSH_GRASS.blockMargin + LUSH_GRASS.blockFeather, APRON.reach + APRON.shoulder + APRON.kerbLap));
  for (const index of nearby) {
    const block = world.blocks[index];
    if (!block) continue;
    const pad = harborApron(world, block);
    if ((pad && onApron(pad, x, z)) || (block.openingLot && parkingPadCovers(block.openingLot, x, z, LUSH_GRASS.garagePadMargin))) return { height, density: 0, hillShare };
    const dx = Math.max(block.minX - x, 0, x - block.maxX);
    const dz = Math.max(block.minZ - z, 0, z - block.maxZ);
    const dist = Math.hypot(dx, dz);
    if (dist < LUSH_GRASS.blockMargin + LUSH_GRASS.blockFeather) {
      density *= smoothstep(LUSH_GRASS.blockMargin, LUSH_GRASS.blockMargin + LUSH_GRASS.blockFeather, dist);
      if (density <= 0) return { height, density: 0, hillShare };
    }
  }

  return { height, density: clamp(density, 0, 1), hillShare };
}

export function bakeGrassField(world: World): BakedGrassField {
  return bakeGrassFieldFast(world, LUSH_GRASS);
}

export function bakeGrassFieldInSlices(world: World, yieldStep: () => Promise<void>): Promise<BakedGrassField> {
  return bakeGrassFieldSliced(world, LUSH_GRASS, yieldStep);
}

const GRASS_NOISE = `
  float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float gNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), f.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  mat3 gRotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
  mat3 gRotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
  mat3 gRotAxis(vec3 ax, float a) {
    float s = sin(a), c = cos(a), oc = 1.0 - c;
    return mat3(
      oc * ax.x * ax.x + c,        oc * ax.x * ax.y + ax.z * s, oc * ax.z * ax.x - ax.y * s,
      oc * ax.x * ax.y - ax.z * s, oc * ax.y * ax.y + c,        oc * ax.y * ax.z + ax.x * s,
      oc * ax.z * ax.x + ax.y * s, oc * ax.y * ax.z - ax.x * s, oc * ax.z * ax.z + c
    );
  }
`;

const GRASS_VERT = `
  ${OPEN_LAND_GLSL}
  #include <common>
  #include <fog_pars_vertex>
  ${GRASS_NOISE}
  ${GRASS_CELL_VERTEX}
  uniform sampler2D uField;
  uniform vec4 uFieldBounds;
  uniform vec2 uParkZ;
  ${PARK_CUT_GLSL}
  ${PAVING_MASK_GLSL}
  ${GRASS_LAMP_GLSL}
  uniform float uTile;
  uniform float uInner;
  uniform float uTime;
  uniform float uBaseScale;
  uniform float uWidth;
  uniform float uViewportHeight;
  uniform vec2 uCenter;
  uniform vec3 uCar;
  varying vec4 vParams;
  varying vec3 vN;
  varying vec3 vWorld;
  varying vec2 vRootAt;
  varying vec3 vLamp;

  void main() {
    int patchSlot = gl_InstanceID / uPerPatch;
    vec2 origin = texelFetch(uOrigins, ivec2(patchSlot, 0), 0).xy;
    vec4 rnd = bladeSeed(ivec2(origin), uint(gl_InstanceID % uPerPatch));
    rnd.z *= 6.2831853;
    if (position.z > 0.5) {
      rnd.z += 2.36 + 1.28 * rnd.w;
      rnd.w = fract(rnd.w + 0.43);
    }
    vec2 world = (origin + rnd.xy) * uPatch;
    vec2 tuv = (world - uFieldBounds.xy) / uFieldBounds.zw;
    float inBounds = step(0.0, tuv.x) * step(tuv.x, 1.0) * step(0.0, tuv.y) * step(tuv.y, 1.0);
    vec2 texels = vec2(textureSize(uField, 0));
    vec4 hd = texture2D(uField, clamp((tuv * (texels - 1.0) + 0.5) / texels, vec2(0.0), vec2(1.0)));
    vec2 pathZ = abs(vec2(world.y) - uParkZ);
    if (min(pathZ.x, pathZ.y) <= ${PARK_PATH.reach}) hd.g *= smoothstep(${LUSH_GRASS.pathFade.join(', ')}, abs(hd.a));
    float dist = length(world - uCenter);
    float fade = 1.0 - smoothstep(uTile * 0.24, uTile * 0.49, dist);
    if (uInner > 0.0) fade *= smoothstep(uInner * 0.45, uInner, dist);
    if (inBounds == 0.0 || fade == 0.0 || hd.g <= 0.03) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    if (min(pathZ.x, pathZ.y) <= ${PARK_PATH.reach}) hd.g *= parkGrass(world);
    hd.g *= offPaving(world);
    float rootY = hd.r + (1.0 - step(0.014, hd.r)) * -0.03 - mix(0.016, 0.057, hd.b);
    vec3 viewZ = vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z);
    float depth = -dot(viewZ, vec3(world.x, rootY, world.y)) - viewMatrix[3].z;
    if (depth < -0.5) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float clump = gNoise(world * 0.32) * 0.66 + gNoise(world * 1.55) * 0.34;
    float tuft = smoothstep(0.18, 0.78, clump);
    float coverage = smoothstep(0.03, 0.65, hd.g) * mix(0.75, 1.0, tuft);
    float keep = inBounds * step(0.08 + fract(rnd.w * 7.31) * 0.87, coverage);
    float tall = (0.72 + 0.58 * tuft) * (1.0 + 0.75 * hd.b);
    tall *= 1.0 + ${OPEN_LAND.stem} * wildLand(world) * smoothstep(${OPEN_LAND.stemClump.join(', ')}, clump);
    float s = (0.58 + rnd.w * 0.75) * tall * fade * keep * uBaseScale * mix(0.55, 1.0, smoothstep(0.08, 0.9, hd.g));
    float bladePixels = 0.5 * uViewportHeight * projectionMatrix[1][1] * uWidth * s / max(depth, 0.1);
    s *= smoothstep(${LUSH_GRASS.bladePixels.join(', ')}, bladePixels);

    if (s < 0.004) {
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }
    float field = gNoise(world * ${HILL_TERRAIN.canopy.fieldScale} + ${HILL_TERRAIN.canopy.fieldOffset.toFixed(1)});
    float h = uv.y;
    float xSide = uv.x;
    float lean = 0.44 + 0.59 * fract(rnd.w * 5.13);
    float curve = -lean * h * h;

    float front = dot(world, vec2(0.55, 0.29)) - uTime * 1.9 + clump * 2.6;
    float gust = smoothstep(-0.5, 0.94, sin(front));
    float flutter = sin(dot(world, vec2(2.4, -1.1)) + rnd.w * 4.0 - uTime * 4.1);
    vec2 tilt = vec2(0.88, 0.46) * (0.12 + 0.46 * gust + 0.09 * flutter)
              + vec2(-0.46, 0.88) * (0.08 * sin(front * 0.53 + clump));
    vec2 toCar = world - uCar.xz;
    float carDist = length(toCar);
    tilt += normalize(toCar + 1e-4) * (1.0 - smoothstep(0.6, ${LUSH_GRASS.carRadius.toFixed(2)}, carDist)) * 1.35 * step(abs(uCar.y - hd.r), 2.5);

    float tiltAmt = min(length(tilt), 1.45);
    vec3 tiltAxis = normalize(vec3(tilt.y, 0.0, -tilt.x) + vec3(1e-5, 0.0, 0.0));
    mat3 m = gRotAxis(tiltAxis, tiltAmt * h) * gRotY(rnd.z);

    float width = uWidth * (1.0 - pow(max(h, 0.0), 1.6));
    vec3 p = vec3((xSide - 0.5) * width * (0.82 + 0.36 * clump), h, 0.0) * s;
    p = m * (gRotX(curve) * p);

    vec3 nFace = gRotX(curve) * vec3(0.0, 0.0, 1.0);
    vec3 n = mix(gRotY(0.9) * nFace, gRotY(-0.9) * nFace, xSide);
    vN = m * n;

    vec3 wp = vec3(world.x + p.x, rootY + p.y, world.y + p.z);
    vWorld = wp;
    vRootAt = world;
    vLamp = grassLight(world);
    vParams = vec4(h, xSide, field, mix(0.78, 1.02, clamp(s / uBaseScale, 0.0, 1.0)));

    vec4 mvPosition = viewMatrix * vec4(wp.x, wp.y + reliefLift(wp.xz), wp.z, 1.0);
    vec3 faceW = m * vec3(0.0, 0.0, 1.0);
    vec3 viewDir = normalize(cameraPosition - wp);
    float vdn = abs(dot(normalize(faceW.xz + 1e-5), normalize(viewDir.xz + 1e-5)));
    mvPosition.x += (1.0 - vdn) * (xSide - 0.5) * width * s * 0.55;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const GRASS_FRAG = `
  ${OPEN_LAND_GLSL}
  #include <common>
  #include <fog_pars_fragment>
  ${BUILDING_SUN_SHADER}
  uniform vec3 uSunDir;
  uniform vec3 uSunColour;
  uniform vec3 uSkyColour;
  uniform vec3 uGroundColour;
  uniform float uSkyNormal;
  uniform sampler2D uMeadowColour;
  uniform float uMeadowTile;
  uniform vec3 uMeadowTint;
  uniform vec3 uStemGreen;
  uniform vec3 uStemDry;
  uniform float uWetness;
  varying vec4 vParams;
  varying vec3 vN;
  varying vec3 vWorld;
  varying vec2 vRootAt;
  varying vec3 vLamp;

  void main() {
    float h = clamp(vParams.x, 0.0, 1.0);
    float field = vParams.z * mix(0.81, 1.0, smoothstep(0.3, 6.0, vWorld.y));
    vec3 meadow = textureLod(uMeadowColour, vRootAt / uMeadowTile, 3.0).rgb * uMeadowTint;
    vec3 soilTint = mix(vec3(${HILL_TERRAIN.canopy.lushSoil.join(', ')}), vec3(${HILL_TERRAIN.canopy.drySoil.join(', ')}), field);
    vec3 root = meadow * soilTint * vec3(0.76, 0.93, 0.70);
    vec3 tip = mix(uStemGreen, uStemDry, smoothstep(${HILL_TERRAIN.canopy.dryField.join(', ')}, field));
    tip *= mix(vec3(0.55, 1.02, 0.68), vec3(1.0), smoothstep(0.3, 6.0, vWorld.y));
    tip = mix(root * ${HILL_TERRAIN.canopy.tipLift}, tip, ${HILL_TERRAIN.canopy.tipShare});
    vec3 albedo = mix(root, tip, smoothstep(0.12, 1.0, h));
    albedo = openSoil(albedo, vRootAt, meadow.g);
    albedo *= mix(1.0, 0.91, smoothstep(0.0, 0.45, abs(vParams.y - 0.5)));
    albedo *= vParams.w * mix(0.54, 1.04, smoothstep(0.0, 0.66, h));

    vec3 viewDir = normalize(cameraPosition - vWorld);
    vec3 n = vN;
    if (!gl_FrontFacing) n.xz = -n.xz;
    n = normalize(mix(vec3(0.0, 1.0, 0.0), normalize(n), uSkyNormal));

    float wrap = 0.5;
    float ndl = clamp((dot(n, uSunDir) + wrap) / (1.0 + wrap), 0.0, 1.0);
    vec3 amb = mix(uGroundColour, uSkyColour, n.y * 0.5 + 0.5);
    float back = clamp((dot(viewDir, -uSunDir) + 0.5) / 1.5, 0.0, 1.0);
    float direct = buildingSunVisibility(vWorld, vec3(0.0, 1.0, 0.0));
    vec3 col = albedo * (amb * (0.88 + 0.12 * direct) + uSunColour * ndl * direct);
    col += albedo * uSunColour * back * back * 0.28 * h * direct;

    vec3 hv = normalize(uSunDir + viewDir);
    float sheen = pow(max(dot(n, hv), 0.0), 15.0) * mix(0.012, 0.026, uWetness);
    col += uSunColour * sheen * h * h * direct;
    col *= 1.0 + vLamp;

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

function bladeGeometry(segments: number, leaves: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let leaf = 0; leaf < leaves; leaf++) {
    const start = positions.length / 3;
    for (let i = 0; i <= segments; i++) {
      const v = i / segments;
      positions.push(-0.5, v, leaf);
      uvs.push(0, v);
      if (i === segments) break;
      positions.push(0.5, v, leaf);
      uvs.push(1, v);
      const a = start + i * 2;
      indices.push(a, a + 1, a + 2);
      if (i + 1 < segments) indices.push(a + 1, a + 3, a + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

const srgb = (r: number, g: number, b: number): THREE.Color => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);

const GRASS_PALETTE = {
  stemGreen: srgb(...HILL_TERRAIN.canopy.stemGreen),
  stemDry: srgb(...HILL_TERRAIN.canopy.stemDry),
  meadow: new THREE.Color(MEADOW_GROUND.tint),
  daySun: srgb(1.0, 0.95, 0.86),
  duskSun: srgb(1.0, 0.68, 0.38),
  nightMoon: srgb(0.68, 0.78, 0.95),
  daySky: srgb(0.78, 0.88, 0.98),
  nightSky: srgb(0.60, 0.565, 0.51),
  dayGround: srgb(0.22, 0.36, 0.15),
  nightGround: srgb(0.08, 0.12, 0.08),
} as const;

interface SharedGrassUniforms extends PavingUniforms {
  uTime: THREE.IUniform<number>;
  uViewportHeight: THREE.IUniform<number>;
  uWetness: THREE.IUniform<number>;
  uMeadowColour: THREE.IUniform<THREE.Texture>;
  uOpenLand: THREE.IUniform<THREE.Texture>;
  uOpenLandFrame: THREE.IUniform<THREE.Vector4>;
  uCenter: THREE.IUniform<THREE.Vector2>;
  uParkZ: THREE.IUniform<THREE.Vector2>;
  uParkCut: THREE.IUniform<readonly THREE.Vector4[]>;
  uParkHalf: THREE.IUniform<readonly THREE.Vector2[]>;
  uCar: THREE.IUniform<THREE.Vector3>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uSunColour: THREE.IUniform<THREE.Color>;
  uSkyColour: THREE.IUniform<THREE.Color>;
  uGroundColour: THREE.IUniform<THREE.Color>;
}

interface GrassLayer {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  readonly quota: THREE.IUniform<number>;
  readonly patches: GrassPatches;
}

function buildGrassLayer(
  maxCount: number,
  tile: number,
  inner: number,
  baseScale: number,
  width: number,
  skyNormal: number,
  segments: number,
  seed: number,
  fieldTexture: THREE.DataTexture,
  bounds: THREE.Vector4,
  baked: BakedGrassField, shared: SharedGrassUniforms,
): GrassLayer {
  const base = bladeGeometry(segments, inner > 0 ? 1 : LUSH_GRASS.nearLeaves);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = base.index;
  geometry.setAttribute('position', base.getAttribute('position'));
  geometry.setAttribute('uv', base.getAttribute('uv'));
  const patches = new GrassPatches(baked, tile, maxCount);
  const quota = { value: patches.perPatch };
  geometry.instanceCount = 0;

  const material = new THREE.ShaderMaterial({
    vertexShader: GRASS_VERT,
    fragmentShader: GRASS_FRAG,
    side: THREE.DoubleSide,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uRelief: RELIEF_UNIFORM,
        uField: { value: fieldTexture },
        uFieldBounds: { value: bounds },
        uTile: { value: tile },
        uInner: { value: inner },
        uBaseScale: { value: baseScale },
        uWidth: { value: width },
        uSkyNormal: { value: skyNormal },
        uMeadowTile: { value: MEADOW_GROUND.tileMetres },
        uMeadowTint: { value: GRASS_PALETTE.meadow },
        uStemGreen: { value: GRASS_PALETTE.stemGreen },
        uStemDry: { value: GRASS_PALETTE.stemDry },
      },
    ]),
  });
  Object.assign(material.uniforms, shared, buildingSunUniforms, grassLamps, {
    uOrigins: { value: patches.table }, uPerPatch: quota,
    uPatch: { value: patches.spacing }, uSeed: { value: seed >>> 0 },
  });
  const fieldUniform = material.uniforms['uField'];
  if (fieldUniform) fieldUniform.value = fieldTexture;

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = inner > 0 ? 'Lush grass far' : 'Lush grass near';
  mesh.frustumCulled = false;
  mesh.layers.set(UNREFLECTED_LAYER);
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    const center = shared.uCenter.value;
    geometry.instanceCount = quota.value * patches.collect(camera, center.x, center.y);
  };
  return { mesh, patches, quota };
}

function assembleLushGrass(world: World, baked: BakedGrassField): LushGrass {
  const fieldTexture = new THREE.DataTexture(
    baked.halfData,
    baked.width,
    baked.height,
    THREE.RGBAFormat,
    THREE.HalfFloatType,
  );
  fieldTexture.magFilter = THREE.LinearFilter;
  fieldTexture.minFilter = THREE.LinearFilter;
  fieldTexture.wrapS = THREE.ClampToEdgeWrapping;
  fieldTexture.wrapT = THREE.ClampToEdgeWrapping;
  fieldTexture.generateMipmaps = false;
  fieldTexture.needsUpdate = true;

  const bounds = new THREE.Vector4(baked.minX, baked.minZ, baked.spanX, baked.spanZ);
  const shared: SharedGrassUniforms = {
    uTime: { value: 0 },
    uViewportHeight: { value: 1 },
    uWetness: { value: 0 },
    uMeadowColour: { value: tiledTexture(surfaceUrl(MEADOW_GROUND.surface, 'diff'), true, 1, 1) },
    uCenter: { value: new THREE.Vector2() },
    uParkZ: { value: new THREE.Vector2(world.trails[0]?.z ?? (baked.minZ - PARK_PATH.reach * 2), world.trails[1]?.z ?? (baked.minZ - PARK_PATH.reach * 2)) },
    ...parkCuts(world.parkGrounds),
    ...pavingUniforms(world),
    ...openLandUniforms(world),
    uCar: { value: new THREE.Vector3(0, -100, 0) },
    uSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.35).normalize() },
    uSunColour: { value: new THREE.Color() },
    uSkyColour: { value: new THREE.Color() },
    uGroundColour: { value: new THREE.Color() },
  };

  const near = buildGrassLayer(
    LUSH_GRASS.nearCount, LUSH_GRASS.nearTile, 0, LUSH_GRASS.nearScale, LUSH_GRASS.nearWidth,
    LUSH_GRASS.nearSkyNormal, LUSH_GRASS.nearSegments, world.map.seed + 71, fieldTexture, bounds, baked, shared,
  );
  const far = buildGrassLayer(
    LUSH_GRASS.farCount, LUSH_GRASS.farTile, LUSH_GRASS.farInner, LUSH_GRASS.farScale, LUSH_GRASS.farWidth,
    LUSH_GRASS.farSkyNormal, LUSH_GRASS.farSegments, world.map.seed + 83, fieldTexture, bounds, baked, shared,
  );

  const group = new THREE.Group();
  group.name = 'Malibu lush grass';
  const verge = buildVerge(world), blooms = roadsideBlooms(world);
  group.add(near.mesh, far.mesh, verge.mesh, blooms.mesh);
  const sunScratch = new THREE.Color();
  const layers: readonly GrassLayer[] = [near, far];
  let lastDensity = -1;

  return {
    group,
    overlays: [near.mesh, far.mesh],
    update(x, z, seconds, density, weather, viewportHeight) {
      const clamped = clamp(density, 0, 1);
      if (clamped !== lastDensity) {
        lastDensity = clamped;
        for (const layer of layers) {
          const count = Math.round(layer.patches.perPatch * clamped);
          layer.quota.value = count;
          layer.mesh.visible = count > 0;
        }
      }
      verge.update(x, z, clamped, seconds);
      blooms.update(x, z, clamped, seconds);
      if (clamped <= 0) return;

      shared.uTime.value = seconds;
      shared.uViewportHeight.value = viewportHeight;
      shared.uWetness.value = weather.rain;
      shared.uCenter.value.set(x, z);
      shared.uCar.value.set(x, 0, z);

      shared.uSunDir.value.set(...TOWN_SUN);

      const daySunIntensity = lerp(LUSH_GRASS.daySunStrength, LUSH_GRASS.stormSunStrength, weather.clouds * weather.clouds);
      const moonIntensity = LUSH_GRASS.nightMoonStrength * (1 - weather.clouds * 0.45);
      const sunStrength = lerp(moonIntensity, daySunIntensity, weather.day);
      sunScratch.copy(GRASS_PALETTE.daySun).lerp(GRASS_PALETTE.duskSun, weather.dusk * LUSH_GRASS.duskWarmth);
      shared.uSunColour.value.copy(GRASS_PALETTE.nightMoon).lerp(sunScratch, weather.day).multiplyScalar(sunStrength);

      const skyStrength = lerp(LUSH_GRASS.nightSkyStrength, LUSH_GRASS.daySkyStrength, weather.day);
      shared.uSkyColour.value.copy(GRASS_PALETTE.nightSky).lerp(GRASS_PALETTE.daySky, weather.day).multiplyScalar(skyStrength);

      const groundStrength = lerp(LUSH_GRASS.nightGroundStrength, LUSH_GRASS.dayGroundStrength, weather.day);
      shared.uGroundColour.value.copy(GRASS_PALETTE.nightGround).lerp(GRASS_PALETTE.dayGround, weather.day).multiplyScalar(groundStrength);
    },
    dispose() {
      verge.dispose();
      blooms.dispose();
      fieldTexture.dispose();
      shared.uMeadowColour.value.dispose();
      shared.uPaving.value.dispose();
      for (const layer of layers) {
        layer.patches.table.dispose();
        layer.mesh.geometry.dispose();
        layer.mesh.material.dispose();
      }
    },
  };
}

export function buildLushGrass(world: World): LushGrass {
  return assembleLushGrass(world, bakeGrassField(world));
}

export async function buildLushGrassAsync(world: World, yieldStep: () => Promise<void>): Promise<LushGrass> {
  return assembleLushGrass(world, await bakeGrassFieldInSlices(world, yieldStep));
}
