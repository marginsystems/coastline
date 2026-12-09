import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../../../sim/math.ts';

export const DISTANT_RANGES = {
  radius: [1180, 1480],
  segments: 960,
  rows: 36,
  baseDrop: -28,
  frontHeight: 55,
  backHeight: 175,
  riseShare: 0.6,
  backFall: [0.72, 1],
  ridgeMetres: 620,
  ridgeOctaves: 4,
  ridgeSharpness: 1.3,
  ridgeGain: 0.5,
  ridgeLacunarity: 2.03,
  ridgeShare: 0.7,
  massifMetres: 1900,
  massif: [0.45, 1.25],
  seaSide: [0.05, 0.5],
  chaparral: [0.075, 0.085, 0.055],
  dryGrass: [0.3, 0.27, 0.19],
  rock: [0.26, 0.25, 0.23],
  grassSlope: [0.62, 0.86],
  rockHeight: [0.7, 0.95],
  patchMetres: 240,
  curvatureGain: 0.16,
  curvatureShade: [0.55, 1.35],
  hazeMetres: 680,
  hazeFloor: 0.15,
  lowHaze: 0.18,
  lowHazeMetres: 140,
  seed: 0.37,
} as const;

const hash = (x: number, z: number): number => {
  const s = Math.sin(x * 127.1 + z * 311.7 + DISTANT_RANGES.seed * 74.7) * 43758.5453;
  return s - Math.floor(s);
};

export function rangeNoise(x: number, z: number): number {
  const cx = Math.floor(x), cz = Math.floor(z);
  const fx = x - cx, fz = z - cz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  return lerp(lerp(hash(cx, cz), hash(cx + 1, cz), ux), lerp(hash(cx, cz + 1), hash(cx + 1, cz + 1), ux), uz);
}

function ridged(x: number, z: number): number {
  let sum = 0, amplitude = 1, frequency = 1, total = 0, weight = 1;
  for (let octave = 0; octave < DISTANT_RANGES.ridgeOctaves; octave++) {
    const crest = 1 - Math.abs(rangeNoise(x * frequency + octave * 17.3, z * frequency - octave * 9.1) * 2 - 1);
    const sharp = crest ** DISTANT_RANGES.ridgeSharpness * weight;
    weight = clamp(sharp * 1.6, 0, 1);
    sum += sharp * amplitude;
    total += amplitude;
    amplitude *= DISTANT_RANGES.ridgeGain;
    frequency *= DISTANT_RANGES.ridgeLacunarity;
  }
  return sum / total;
}

export function landShare(angle: number): number {
  return 1 - smoothstep(DISTANT_RANGES.seaSide[0], DISTANT_RANGES.seaSide[1], Math.sin(angle));
}

export function rangeHeight(angle: number, depth: number): number {
  const [inner, outer] = DISTANT_RANGES.radius;
  const radius = lerp(inner, outer, depth);
  const seaSeam = (((angle - Math.PI / 2) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const along = seaSeam * radius;
  const across = radius;
  const rise = lerp(DISTANT_RANGES.frontHeight, DISTANT_RANGES.backHeight, smoothstep(0, DISTANT_RANGES.riseShare, depth));
  const massif = lerp(DISTANT_RANGES.massif[0], DISTANT_RANGES.massif[1], rangeNoise(along / DISTANT_RANGES.massifMetres + 3.1, 0.5));
  const crest = ridged(along / DISTANT_RANGES.ridgeMetres, across / DISTANT_RANGES.ridgeMetres);
  const shaped = rise * massif * (1 - DISTANT_RANGES.ridgeShare + DISTANT_RANGES.ridgeShare * crest * 1.6);
  const foot = smoothstep(0, 0.12, depth) * (1 - smoothstep(DISTANT_RANGES.backFall[0], DISTANT_RANGES.backFall[1], depth));
  return DISTANT_RANGES.baseDrop + (shaped - DISTANT_RANGES.baseDrop) * foot * landShare(angle);
}

export function curvatureShade(positions: Float32Array, vertex: number): number {
  const stride = DISTANT_RANGES.segments + 1;
  const row = Math.floor(vertex / stride), segment = vertex % stride;
  if (row === 0 || row === DISTANT_RANGES.rows || segment === 0 || segment === DISTANT_RANGES.segments) return 1;
  const height = (index: number): number => positions[index * 3 + 1] ?? 0;
  const around = (height(vertex - 1) + height(vertex + 1) + height(vertex - stride) + height(vertex + stride)) / 4;
  return clamp(1 + (height(vertex) - around) * DISTANT_RANGES.curvatureGain, ...DISTANT_RANGES.curvatureShade);
}

const linear = ([r, g, b]: readonly [number, number, number]): THREE.Color => new THREE.Color(r, g, b);

export function distantRangeGeometry(): THREE.BufferGeometry {
  const { segments, rows } = DISTANT_RANGES;
  const [inner, outer] = DISTANT_RANGES.radius;
  const positions = new Float32Array((segments + 1) * (rows + 1) * 3);
  for (let row = 0; row <= rows; row++) {
    const depth = row / rows;
    const radius = lerp(inner, outer, depth);
    for (let segment = 0; segment <= segments; segment++) {
      const angle = (segment / segments) * Math.PI * 2;
      const i = (row * (segments + 1) + segment) * 3;
      positions[i] = Math.cos(angle) * radius;
      positions[i + 1] = rangeHeight(angle, depth);
      positions[i + 2] = Math.sin(angle) * radius;
    }
  }
  const indices: number[] = [];
  for (let row = 0; row < rows; row++) {
    for (let segment = 0; segment < segments; segment++) {
      const a = row * (segments + 1) + segment, b = a + 1, c = a + segments + 1, d = c + 1;
      const angle = ((segment + 0.5) / segments) * Math.PI * 2;
      if (landShare(angle) <= 0) continue;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal');
  const colours = new Float32Array(positions.length);
  const chaparral = linear(DISTANT_RANGES.chaparral), dry = linear(DISTANT_RANGES.dryGrass), rock = linear(DISTANT_RANGES.rock);
  const colour = new THREE.Color();
  for (let v = 0; v < positions.length / 3; v++) {
    const x = positions[v * 3] ?? 0, y = positions[v * 3 + 1] ?? 0, z = positions[v * 3 + 2] ?? 0;
    const flat = normals.getY(v);
    const patch = rangeNoise(x / DISTANT_RANGES.patchMetres + 11.0, z / DISTANT_RANGES.patchMetres - 4.0);
    const grass = smoothstep(DISTANT_RANGES.grassSlope[0], DISTANT_RANGES.grassSlope[1], flat + (patch - 0.5) * 0.35);
    const bare = smoothstep(DISTANT_RANGES.rockHeight[0], DISTANT_RANGES.rockHeight[1], y / DISTANT_RANGES.backHeight + (patch - 0.5) * 0.3);
    colour.copy(chaparral).lerp(dry, grass).lerp(rock, bare * 0.6).multiplyScalar(curvatureShade(positions, v));
    colours[v * 3] = colour.r;
    colours[v * 3 + 1] = colour.g;
    colours[v * 3 + 2] = colour.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return geometry;
}

const glsl = (value: number): string => (Number.isInteger(value) ? value.toFixed(1) : String(value));

export const RANGE_HAZE = `#ifdef USE_FOG
#ifdef FOG_EXP2
float rangeFog = fogDensity * ${glsl(DISTANT_RANGES.hazeMetres)};
float rangeHaze = 1.0 - exp(-rangeFog * rangeFog);
#else
float rangeHaze = smoothstep(fogNear, fogFar, ${glsl(DISTANT_RANGES.hazeMetres)});
#endif
rangeHaze = mix(${glsl(DISTANT_RANGES.hazeFloor)}, 1.0, rangeHaze);
rangeHaze += (1.0 - rangeHaze) * ${glsl(DISTANT_RANGES.lowHaze)} * (1.0 - smoothstep(0.0, ${glsl(DISTANT_RANGES.lowHazeMetres)}, vRangeHeight));
gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, rangeHaze);
#endif`;

export interface DistantRanges {
  readonly group: THREE.Group;
  update(x: number, z: number): void;
}

export function buildDistantRanges(): DistantRanges {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.customProgramCacheKey = () => 'distant-ranges';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vRangeHeight;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRangeHeight = position.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vRangeHeight;')
      .replace('#include <fog_fragment>', RANGE_HAZE);
  };
  const mesh = new THREE.Mesh(distantRangeGeometry(), material);
  mesh.name = 'Malibu distant ranges';
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  const group = new THREE.Group();
  group.name = 'Malibu distant ranges';
  group.add(mesh);
  return {
    group,
    update(x, z) {
      group.position.set(x, 0, z);
    },
  };
}
