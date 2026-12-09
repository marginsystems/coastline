import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../../../sim/math.ts';
import type { MoundSpec } from '../../../sim/world/malibu.ts';
import { nearestRoad } from '../../../sim/world/roads.ts';
import { townSunZ, type TownWeather } from '../../../sim/world/town-weather.ts';
import { blocksNear, rampHeight, sandStartAt, shoreAt, type World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { seededRandom } from '../random.ts';
import { surfaceUrl, tiledTexture } from '../surfaces.ts';
import { HILL_TERRAIN } from './hill-terrain.ts';
import { garageApronDistance } from './town-curbs.ts';

export const MEADOW_GROUND = { tileMetres: HILL_TERRAIN.groundMetres, tint: 0xe8e2cc, surface: 'hill_grass' } as const;

export const LUSH_GRASS = {
  fieldWidth: 512,
  fieldHeight: 320,
  roadQueryReach: 20,
  streetClearance: 4.8,
  openRoadClearance: 3.8,
  roadFeather: 6.2,
  blockMargin: 1.4,
  blockFeather: 2.8,
  garagePadMargin: 1.4,
  garageFeather: 4.5,
  rampMargin: 3,
  sandMargin: 1.5,
  sandFeather: 5,
  shoreMargin: 4,
  moundSink: 0.35,
  hillSlopePower: 1.35,
  ridgeAmplitude: 0.22,
  nearCount: 260_000,
  nearTile: 36,
  nearScale: 0.36,
  nearWidth: 0.077,
  nearSegments: 3,
  farCount: 180_000,
  farTile: 120,
  farInner: 14,
  farScale: 0.32,
  farWidth: 0.13,
  farSegments: 2,
  bladePixels: [0.45, 0.95],
  farSkyNormal: 0.15,
  nearSkyNormal: 0.25,
  carRadius: 2.8,
  daySunStrength: 1.25,
  stormSunStrength: 0.72,
  nightMoonStrength: 0.19,
  daySkyStrength: 0.68,
  nightSkyStrength: 0.10,
  dayGroundStrength: 0.21,
  nightGroundStrength: 0.05,
  duskWarmth: 0.45,
} as const;

export interface GrassSample {
  readonly height: number;
  readonly density: number;
  readonly hillShare: number;
}

export interface BakedGrassField {
  readonly width: number;
  readonly height: number;
  readonly minX: number;
  readonly minZ: number;
  readonly spanX: number;
  readonly spanZ: number;
  readonly halfData: Uint16Array;
}

export interface LushGrass {
  readonly group: THREE.Group;
  readonly overlays: readonly THREE.Object3D[];
  update(x: number, z: number, seconds: number, density: number, weather: TownWeather, viewportHeight: number): void;
  dispose(): void;
}

export const HILL_EROSION = {
  minHeight: 4,
  gullySpacing: 40,
  minGullies: 5,
  depth: 0.085,
  spurLift: 0.3,
  width: 0.38,
  spur: [0.62, 1],
  warp: 0.95,
  depthSpread: [0.25, 1.35],
  bend: 1.4,
  crest: [0.08, 0.3],
  profilePower: 1.5,
  fine: 0.022,
  fineMetres: [13, 9.5],
  fineSeed: 0.7,
  seedX: 0.013,
  seedZ: 0.029,
  warpHarmonics: [
    { order: 2, gain: 1, seed: 1, radial: 0 },
    { order: 3, gain: 0.6, seed: -1.7, radial: 4 },
    { order: 5, gain: 0.35, seed: 2.3, radial: -3 },
  ],
  hashFrequency: 12.9898,
  hashSeedFrequency: 78.233,
  hashScale: 43758.5453,
} as const;

export function gullyCount(mound: MoundSpec): number {
  const radius = (mound.rx + mound.rz) / 2;
  return Math.max(HILL_EROSION.minGullies, Math.round((2 * Math.PI * radius) / HILL_EROSION.gullySpacing));
}

export function moundErosion(mound: MoundSpec, x: number, z: number): number {
  if (mound.height < HILL_EROSION.minHeight) return 0;
  const u = (x - mound.x) / mound.rx;
  const v = (z - mound.z) / mound.rz;
  const r = Math.sqrt(u * u + v * v);
  if (r >= 1) return 0;
  const theta = Math.atan2(v, u);
  const seed = mound.x * HILL_EROSION.seedX + mound.z * HILL_EROSION.seedZ;
  const [lead, second, third] = HILL_EROSION.warpHarmonics;
  const warp = HILL_EROSION.warp * (
    lead.gain * Math.sin(lead.order * theta + seed * lead.seed + r * lead.radial)
    + second.gain * Math.sin(second.order * theta + seed * second.seed + r * second.radial)
    + third.gain * Math.sin(third.order * theta + seed * third.seed + r * third.radial)
  ) + r * HILL_EROSION.bend * Math.sin(seed);
  const count = gullyCount(mound);
  const phase = (count * theta) / 2 + warp;
  const channel = Math.abs(Math.sin(phase));
  const index = Math.floor(phase / Math.PI + 0.5);
  const which = ((index % count) + count) % count;
  const pick = Math.abs(Math.sin(which * HILL_EROSION.hashFrequency + seed * HILL_EROSION.hashSeedFrequency)) * HILL_EROSION.hashScale % 1;
  const [shallow, deep] = HILL_EROSION.depthSpread;
  const gully = (1 - smoothstep(0, HILL_EROSION.width, channel)) * (shallow + (deep - shallow) * pick);
  const spur = smoothstep(HILL_EROSION.spur[0], HILL_EROSION.spur[1], channel);
  const along = Math.sin(Math.PI * r) ** HILL_EROSION.profilePower * smoothstep(HILL_EROSION.crest[0], HILL_EROSION.crest[1], r);
  const [fineX, fineZ] = HILL_EROSION.fineMetres;
  const fine = Math.sin((2 * Math.PI * x) / fineX + seed) * Math.sin((2 * Math.PI * z) / fineZ - seed * HILL_EROSION.fineSeed) * HILL_EROSION.fine;
  return mound.height * along * (HILL_EROSION.depth * (gully - HILL_EROSION.spurLift * spur) + fine);
}

export const HILL_RIDGES = {
  minHeight: 10,
  seed: [0.0173, 0.0311],
  hashScale: 43758.5453,
  crest: [0.12, 0.32],
  axisSpread: 0.7,
  summitDrop: 0.2,
  summitWeights: [0.5, 0.5],
  skew: [0.1, 0.3],
} as const;

const ridgeHash = (mound: MoundSpec, salt: number): number => {
  const value = Math.sin(mound.x * HILL_RIDGES.seed[0] + mound.z * HILL_RIDGES.seed[1] + salt * 1.618) * HILL_RIDGES.hashScale;
  return value - Math.floor(value);
};

export function moundRidge(mound: MoundSpec, u: number, v: number): { readonly radius: number; readonly summit: number } {
  const r = Math.hypot(u, v);
  if (mound.height < HILL_RIDGES.minHeight || r < 1e-9) return { radius: r, summit: 1 };
  const axis = (mound.rx >= mound.rz ? 0 : Math.PI / 2) + (ridgeHash(mound, 1) - 0.5) * 2 * HILL_RIDGES.axisSpread;
  const cosine = Math.cos(axis), sine = Math.sin(axis);
  const along = u * cosine + v * sine, across = v * cosine - u * sine;
  const crest = lerp(HILL_RIDGES.crest[0], HILL_RIDGES.crest[1], ridgeHash(mound, 2));
  const reach = Math.hypot(Math.max(Math.abs(along) - crest, 0), across);
  const rim = Math.hypot(Math.max(Math.abs(along) / r - crest, 0), across / r);
  const skewSide = ridgeHash(mound, 3) < 0.5 ? -1 : 1;
  const skew = lerp(HILL_RIDGES.skew[0], HILL_RIDGES.skew[1], ridgeHash(mound, 4)) * skewSide * (across / r);
  const radius = Math.min(1, reach / rim) ** (1 + skew);
  const summitEnd = ridgeHash(mound, 5) < 0.5 ? -1 : 1;
  const t = clamp(along / crest, -1, 1);
  const shoulder = Math.max(0, -t * summitEnd);
  const [linear, quadratic] = HILL_RIDGES.summitWeights;
  const summit = 1 - HILL_RIDGES.summitDrop * shoulder * (linear + quadratic * shoulder);
  return { radius, summit };
}

export function moundSurfaceHeight(mound: MoundSpec, x: number, z: number): number {
  const u = (x - mound.x) / mound.rx;
  const v = (z - mound.z) / mound.rz;
  const r2 = u * u + v * v;
  if (r2 >= 1) return 0;
  const r = Math.sqrt(r2);
  const ridge = moundRidge(mound, u, v);
  const bell = (0.5 + 0.5 * Math.cos(ridge.radius * Math.PI)) ** LUSH_GRASS.hillSlopePower * ridge.summit;
  const folds = Math.sin(x * 0.015 + z * 0.011) * Math.cos(z * 0.019 - x * 0.008)
    + 0.45 * Math.sin(x * 0.034 - z * 0.027);
  const contour = 1 + LUSH_GRASS.ridgeAmplitude * folds * r * (1 - r) * 4;
  return Math.max(0, mound.height * bell * contour - LUSH_GRASS.moundSink * r - moundErosion(mound, x, z));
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
      positions.push(x, ring === rings ? MOUND_MESH.baseDrop : moundSurfaceHeight(mound, x, z), z);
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

export function hillsHeightAt(mounds: readonly MoundSpec[], x: number, z: number): number {
  let height = 0;
  for (const mound of mounds) {
    if (Math.abs(x - mound.x) >= mound.rx || Math.abs(z - mound.z) >= mound.rz) continue;
    const h = moundSurfaceHeight(mound, x, z);
    if (h > height) height = h;
  }
  return height;
}

export function grassMaskAt(world: World, x: number, z: number): GrassSample {
  const height = hillsHeightAt(world.mounds, x, z);
  const hillShare = clamp(height / 18, 0, 1);
  if (z >= shoreAt(world.map, x) - LUSH_GRASS.shoreMargin) {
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

  for (const ramp of world.ramps) {
    if (rampHeight(ramp, x, z) > 0) return { height, density: 0, hillShare };
    const dist = Math.hypot(x - ramp.x, z - ramp.z);
    if (dist < Math.max(ramp.length, ramp.width) * 0.55 + LUSH_GRASS.rampMargin) {
      return { height, density: 0, hillShare };
    }
  }

  const nearby = blocksNear(world, x, z, LUSH_GRASS.blockMargin + LUSH_GRASS.blockFeather);
  for (const index of nearby) {
    const block = world.blocks[index];
    if (!block) continue;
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
  const { minX, maxX, minZ, maxZ } = world.map.bounds;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;
  const width = LUSH_GRASS.fieldWidth;
  const height = LUSH_GRASS.fieldHeight;
  const halfData = new Uint16Array(width * height * 4);
  const one = THREE.DataUtils.toHalfFloat(1);
  for (let row = 0; row < height; row++) {
    const z = minZ + (row / (height - 1)) * spanZ;
    for (let col = 0; col < width; col++) {
      const x = minX + (col / (width - 1)) * spanX;
      const sample = grassMaskAt(world, x, z);
      const offset = (row * width + col) * 4;
      halfData[offset] = THREE.DataUtils.toHalfFloat(sample.height);
      halfData[offset + 1] = THREE.DataUtils.toHalfFloat(sample.density);
      halfData[offset + 2] = THREE.DataUtils.toHalfFloat(sample.hillShare);
      halfData[offset + 3] = one;
    }
  }
  return { width, height, minX, minZ, spanX, spanZ, halfData };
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
  #include <common>
  #include <fog_pars_vertex>
  ${GRASS_NOISE}
  attribute vec4 rnd;
  uniform sampler2D uField;
  uniform vec4 uFieldBounds;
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

  void main() {
    vec2 local = rnd.xy * uTile;
    vec2 world = uCenter + mod(local - uCenter + 0.5 * uTile, uTile) - 0.5 * uTile;
    vec2 tuv = (world - uFieldBounds.xy) / uFieldBounds.zw;
    float inBounds = step(0.0, tuv.x) * step(tuv.x, 1.0) * step(0.0, tuv.y) * step(tuv.y, 1.0);
    vec2 texels = vec2(textureSize(uField, 0));
    vec3 hd = texture2D(uField, clamp((tuv * (texels - 1.0) + 0.5) / texels, vec2(0.0), vec2(1.0))).rgb;
    float dist = length(world - uCenter);
    float fade = 1.0 - smoothstep(uTile * 0.24, uTile * 0.49, dist);
    if (uInner > 0.0) fade *= smoothstep(uInner * 0.45, uInner, dist);
    float clump = gNoise(world * 0.32) * 0.66 + gNoise(world * 1.55) * 0.34;
    float field = gNoise(world * ${HILL_TERRAIN.canopy.fieldScale} + ${HILL_TERRAIN.canopy.fieldOffset.toFixed(1)});
    float tuft = smoothstep(0.18, 0.78, clump);
    float coverage = hd.g * mix(0.42, 1.0, tuft);
    float keep = inBounds * step(0.08 + fract(rnd.w * 7.31) * 0.87, coverage);
    float tall = (0.65 + 0.67 * tuft) * (1.0 + 0.35 * hd.b);
    float s = (0.68 + rnd.w * 0.58) * tall * fade * keep * uBaseScale * mix(0.29, 1.0, smoothstep(0.12, 0.92, hd.g));
    float rootY = hd.r + (1.0 - step(0.014, hd.r)) * -0.03 - mix(0.016, 0.057, hd.b);
    vec3 viewZ = vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z);
    float depth = -dot(viewZ, vec3(world.x, rootY, world.y)) - viewMatrix[3].z;
    float bladePixels = 0.5 * uViewportHeight * projectionMatrix[1][1] * uWidth * s / max(depth, 0.1);
    s *= smoothstep(${LUSH_GRASS.bladePixels.join(', ')}, bladePixels);

    float h = uv.y;
    float xSide = uv.x;
    float lean = 0.34 + 0.5 * fract(rnd.w * 5.13);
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
    vParams = vec4(h, xSide, field, mix(0.78, 1.02, clamp(s / uBaseScale, 0.0, 1.0)));

    vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
    vec3 faceW = m * vec3(0.0, 0.0, 1.0);
    vec3 viewDir = normalize(cameraPosition - wp);
    float vdn = abs(dot(normalize(faceW.xz + 1e-5), normalize(viewDir.xz + 1e-5)));
    mvPosition.x += (1.0 - vdn) * (xSide - 0.5) * width * s * 0.55;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const GRASS_FRAG = `
  #include <common>
  #include <fog_pars_fragment>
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

  void main() {
    float h = clamp(vParams.x, 0.0, 1.0);
    float field = vParams.z;
    vec3 meadow = textureLod(uMeadowColour, vRootAt / uMeadowTile, 3.0).rgb * uMeadowTint;
    vec3 soilTint = mix(vec3(${HILL_TERRAIN.canopy.lushSoil.join(', ')}), vec3(${HILL_TERRAIN.canopy.drySoil.join(', ')}), field);
    vec3 root = meadow * soilTint;
    vec3 tip = mix(uStemGreen, uStemDry, smoothstep(${HILL_TERRAIN.canopy.dryField.join(', ')}, field));
    tip = mix(root * ${HILL_TERRAIN.canopy.tipLift}, tip, ${HILL_TERRAIN.canopy.tipShare});
    vec3 albedo = mix(root, tip, smoothstep(0.12, 1.0, h));
    albedo *= mix(1.0, 0.91, smoothstep(0.0, 0.45, abs(vParams.y - 0.5)));
    albedo *= vParams.w * mix(0.68, 1.03, smoothstep(0.0, 0.66, h));

    vec3 viewDir = normalize(cameraPosition - vWorld);
    vec3 n = vN;
    if (!gl_FrontFacing) n.xz = -n.xz;
    n = normalize(mix(vec3(0.0, 1.0, 0.0), normalize(n), uSkyNormal));

    float wrap = 0.5;
    float ndl = clamp((dot(n, uSunDir) + wrap) / (1.0 + wrap), 0.0, 1.0);
    vec3 amb = mix(uGroundColour, uSkyColour, n.y * 0.5 + 0.5);
    float back = clamp((dot(viewDir, -uSunDir) + 0.5) / 1.5, 0.0, 1.0);
    vec3 col = albedo * (amb + uSunColour * ndl);
    col += albedo * uSunColour * back * back * 0.1 * h;

    vec3 hv = normalize(uSunDir + viewDir);
    float sheen = pow(max(dot(n, hv), 0.0), 15.0) * mix(0.012, 0.026, uWetness);
    col += uSunColour * sheen * h * h;

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

function bladeGeometry(segments: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const v = i / segments;
    positions.push(-0.5, v, 0, 0.5, v, 0);
    uvs.push(0, v, 1, v);
  }
  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    if (i === segments - 1) indices.push(a, a + 1, a + 2);
    else indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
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
  nightSky: srgb(0.45, 0.54, 0.68),
  dayGround: srgb(0.22, 0.36, 0.15),
  nightGround: srgb(0.08, 0.12, 0.08),
} as const;

interface SharedGrassUniforms {
  uTime: THREE.IUniform<number>;
  uViewportHeight: THREE.IUniform<number>;
  uWetness: THREE.IUniform<number>;
  uMeadowColour: THREE.IUniform<THREE.Texture>;
  uCenter: THREE.IUniform<THREE.Vector2>;
  uCar: THREE.IUniform<THREE.Vector3>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uSunColour: THREE.IUniform<THREE.Color>;
  uSkyColour: THREE.IUniform<THREE.Color>;
  uGroundColour: THREE.IUniform<THREE.Color>;
}

interface GrassLayer {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  readonly maxCount: number;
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
  shared: SharedGrassUniforms,
): GrassLayer {
  const base = bladeGeometry(segments);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = base.index;
  geometry.setAttribute('position', base.getAttribute('position'));
  geometry.setAttribute('uv', base.getAttribute('uv'));
  const random = seededRandom(seed);
  const rnd = new Float32Array(maxCount * 4);
  for (let i = 0; i < maxCount; i++) {
    rnd[i * 4] = random();
    rnd[i * 4 + 1] = random();
    rnd[i * 4 + 2] = random() * Math.PI * 2;
    rnd[i * 4 + 3] = random();
  }
  geometry.setAttribute('rnd', new THREE.InstancedBufferAttribute(rnd, 4));
  geometry.instanceCount = maxCount;

  const material = new THREE.ShaderMaterial({
    vertexShader: GRASS_VERT,
    fragmentShader: GRASS_FRAG,
    side: THREE.DoubleSide,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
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
  Object.assign(material.uniforms, shared);
  const fieldUniform = material.uniforms['uField'];
  if (fieldUniform) fieldUniform.value = fieldTexture;

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = inner > 0 ? 'Lush grass far' : 'Lush grass near';
  mesh.frustumCulled = false;
  mesh.layers.set(UNREFLECTED_LAYER);
  return { mesh, maxCount };
}

export function buildLushGrass(world: World): LushGrass {
  const baked = bakeGrassField(world);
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
    uCar: { value: new THREE.Vector3(0, -100, 0) },
    uSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.35).normalize() },
    uSunColour: { value: new THREE.Color() },
    uSkyColour: { value: new THREE.Color() },
    uGroundColour: { value: new THREE.Color() },
  };

  const near = buildGrassLayer(
    LUSH_GRASS.nearCount, LUSH_GRASS.nearTile, 0, LUSH_GRASS.nearScale, LUSH_GRASS.nearWidth,
    LUSH_GRASS.nearSkyNormal, LUSH_GRASS.nearSegments, world.map.seed + 71, fieldTexture, bounds, shared,
  );
  const far = buildGrassLayer(
    LUSH_GRASS.farCount, LUSH_GRASS.farTile, LUSH_GRASS.farInner, LUSH_GRASS.farScale, LUSH_GRASS.farWidth,
    LUSH_GRASS.farSkyNormal, LUSH_GRASS.farSegments, world.map.seed + 83, fieldTexture, bounds, shared,
  );

  const group = new THREE.Group();
  group.name = 'Malibu lush grass';
  group.add(near.mesh, far.mesh);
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
          const count = Math.round(layer.maxCount * clamped);
          layer.mesh.geometry.instanceCount = count;
          layer.mesh.visible = count > 0;
        }
      }
      if (clamped <= 0) return;

      shared.uTime.value = seconds;
      shared.uViewportHeight.value = viewportHeight;
      shared.uWetness.value = weather.rain;
      shared.uCenter.value.set(x, z);
      shared.uCar.value.set(x, 0, z);

      const sunX = -Math.cos(weather.angle);
      const sunY = Math.sin(weather.angle) * 0.82;
      const sunZ = townSunZ(weather.day);
      const blend = weather.day * 2 - 1;
      shared.uSunDir.value.set(
        sunX * blend,
        Math.max(Math.abs(sunY), 0.2),
        sunZ * blend - (1 - Math.abs(blend)) * 0.5,
      ).normalize();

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
      fieldTexture.dispose();
      shared.uMeadowColour.value.dispose();
      for (const layer of layers) {
        layer.mesh.geometry.dispose();
        layer.mesh.material.dispose();
      }
    },
  };
}
