import * as THREE from 'three';
import { lerp } from '../../../sim/math.ts';
import { onAnyRoad } from '../../../sim/world/roads.ts';
import { beachHeightAt, sandStartAt, shoreAt, type World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { between, seededRandom, type Random } from '../random.ts';

export interface WrackLine {
  readonly offset: number;
  readonly wobble: number;
  readonly wobbleMetres: number;
  readonly cover: readonly [number, number];
  readonly variants: readonly number[];
  readonly scale: readonly [number, number];
}

export const KELP_WRACK = {
  url: 'textures/kelp-wrack.webp',
  seed: 887,
  atlas: [2, 2],
  size: [2.4, 1.2],
  stepMetres: 1.35,
  jitter: 0.45,
  yawJitter: 0.32,
  lift: 0.035,
  verge: 2.5,
  sandReachFromVerge: 4,
  sandReachFromShore: 12,
  roadMargin: 3,
  dryRows: 13,
  wetMetres: 6,
  dryDrop: [0.015, 0.025],
  seaLevel: -0.32,
  tint: [1, 0.86, 0.62],
  roughness: 0.88,
  specularIntensity: 0.16,
  turn: Math.PI * 2,
  waveWeights: [0.55, 0.3, 0.15],
  waveLengths: [1, 0.37, 0.13],
  coverWavelength: 1.9,
  coverNoiseScale: 0.5,
  coverNoiseOffset: 0.5,
} as const;

export const WRACK_LINES: readonly WrackLine[] = [
  { offset: 8.5, wobble: 1.3, wobbleMetres: 31, cover: [0.25, 0.5], variants: [0, 1, 2, 0], scale: [0.8, 1.35] },
  { offset: 14, wobble: 2.4, wobbleMetres: 47, cover: [0.38, 0.62], variants: [3, 3, 2], scale: [0.6, 1.05] },
];

export interface KelpClump {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly variant: number;
}

export function sandSurfaceHeight(world: World, x: number, z: number): number {
  const verge = sandStartAt(world, x);
  const shore = shoreAt(world.map, x);
  const from = Math.min(verge - KELP_WRACK.sandReachFromVerge, shore - KELP_WRACK.sandReachFromShore);
  const dryEnd = shore - KELP_WRACK.wetMetres;
  const dry = (at: number): number => {
    const t = (at - from) / (dryEnd - from);
    return -KELP_WRACK.dryDrop[0] - t * KELP_WRACK.dryDrop[1] + beachHeightAt(world, x, at, verge, shore);
  };
  if (z <= dryEnd) return dry(z);
  return lerp(dry(dryEnd), KELP_WRACK.seaLevel, Math.min((z - dryEnd) / KELP_WRACK.wetMetres, 1));
}

function waves(random: Random, metres: number): (x: number) => number {
  const [a, b, c] = [random() * KELP_WRACK.turn, random() * KELP_WRACK.turn, random() * KELP_WRACK.turn];
  const [wa, wb, wc] = KELP_WRACK.waveWeights;
  const [la, lb, lc] = KELP_WRACK.waveLengths;
  return (x) => Math.sin(x / (metres * la) + a) * wa + Math.sin(x / (metres * lb) + b) * wb + Math.sin(x / (metres * lc) + c) * wc;
}

export function planKelpWrack(world: World): KelpClump[] {
  const random = seededRandom(KELP_WRACK.seed);
  const { minX, maxX } = world.map.bounds;
  const clumps: KelpClump[] = [];
  for (const line of WRACK_LINES) {
    const wobble = waves(random, line.wobbleMetres);
    const cover = waves(random, line.wobbleMetres * KELP_WRACK.coverWavelength);
    for (let x = minX; x <= maxX; x += KELP_WRACK.stepMetres) {
      const share = THREE.MathUtils.smoothstep(cover(x) * KELP_WRACK.coverNoiseScale + KELP_WRACK.coverNoiseOffset, line.cover[0], line.cover[1]);
      if (random() > share) continue;
      const cx = x + between(random, -KELP_WRACK.jitter, KELP_WRACK.jitter);
      const z = shoreAt(world.map, cx) - line.offset + wobble(cx) * line.wobble + between(random, -KELP_WRACK.jitter, KELP_WRACK.jitter);
      if (z < sandStartAt(world, cx) + KELP_WRACK.verge) continue;
      if (onAnyRoad(world.index, cx, z, KELP_WRACK.roadMargin)) continue;
      const variant = line.variants[Math.floor(random() * line.variants.length)] ?? 0;
      const yaw = (random() < 0.5 ? 0 : Math.PI) + between(random, -KELP_WRACK.yawJitter, KELP_WRACK.yawJitter);
      clumps.push({ x: cx, z, yaw, scale: between(random, line.scale[0], line.scale[1]), variant });
    }
  }
  return clumps;
}

export function kelpWrackGeometry(world: World, clumps: readonly KelpClump[]): THREE.BufferGeometry {
  const [columns, rows] = KELP_WRACK.atlas;
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  const corners = [[-0.5, -0.5, 0, 1], [0.5, -0.5, 1, 1], [0.5, 0.5, 1, 0], [-0.5, 0.5, 0, 0]] as const;
  clumps.forEach((clump, index) => {
    const cos = Math.cos(clump.yaw), sin = Math.sin(clump.yaw);
    const cellU = (clump.variant % columns) / columns, cellV = Math.floor(clump.variant / columns) / rows;
    for (const [a, b, u, v] of corners) {
      const along = a * KELP_WRACK.size[0] * clump.scale, across = b * KELP_WRACK.size[1] * clump.scale;
      const x = clump.x + along * cos - across * sin;
      const z = clump.z + along * sin + across * cos;
      positions.push(x, sandSurfaceHeight(world, x, z) + KELP_WRACK.lift, z);
      uvs.push(cellU + u / columns, 1 - (cellV + v / rows));
    }
    const base = index * 4;
    indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function buildKelpWrack(world: World): THREE.Mesh {
  const texture = new THREE.TextureLoader().load(KELP_WRACK.url);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const material = new THREE.MeshPhysicalMaterial({
    map: texture, color: new THREE.Color(...KELP_WRACK.tint), roughness: KELP_WRACK.roughness,
    specularIntensity: KELP_WRACK.specularIntensity, transparent: true,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
  const mesh = new THREE.Mesh(kelpWrackGeometry(world, planKelpWrack(world)), material);
  mesh.name = 'Malibu kelp wrack';
  mesh.receiveShadow = true;
  mesh.layers.set(UNREFLECTED_LAYER);
  return mesh;
}
