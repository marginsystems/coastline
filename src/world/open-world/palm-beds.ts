import * as THREE from 'three';
import type { World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { groundLift, onGround } from '../ground-layers.ts';
import { seededRandom } from '../random.ts';
import { surfaceMaps } from '../surfaces.ts';
import { softFootprint } from './setback-planting.ts';

const ROOTS = {
  seed: 68434, sectors: 44, pitch: 0.86, edge: 0.115,
  soil: 0xfff3db, profile: [
    [0.31, 0.076, 0.16], [0.58, 0.052, 0.32], [0.71, 0.037, 0.68],
    [0.91, 0.018, 0.94], [1, -0.016, 0.63],
  ],
  scatter: 0.008, width: 0.646, stretch: 1.12, normal: 0.6,
  seeds: 22, lean: 0.19, widthMin: 0.18, widthVar: 0.26,
  depth: 0.014, bare: 0.31, along: 1.57, jitter: 0.18,
} as const;

export function palmSoil(world: World) {
  const positions: number[] = [], colors: number[] = [], uv: number[] = [], indices: number[] = [];
  const color = new THREE.Color(ROOTS.soil);
  const rand = seededRandom(ROOTS.seed);
  const floor = groundLift('terrain');
  for (const p of world.scenery.sidewalk.palms) {
    if (!p.bed) continue;
    const start = positions.length / 3;
    const phase = rand() * Math.PI * 2;
    for (let i = 0; i < ROOTS.sectors; i++) {
      const a = i / ROOTS.sectors * 2 * Math.PI;
      const drift = ROOTS.edge * (Math.sin(3 * a + phase) + rand() - 0.5);
      const rim = ROOTS.stretch * (p.scale + drift);
      const spread = ROOTS.width * (1 - rand() * ROOTS.edge);
      for (const [r, depth, tone] of ROOTS.profile) {
        const x = p.x + spread * r * Math.cos(a);
        const z = p.z + Math.max(0.86, rim) * r * Math.sin(a);
        const shade = tone * (0.78 + 0.44 * rand());
        positions.push(x, floor + depth + (rand() - 0.5) * ROOTS.scatter, z);
        colors.push(color.r * shade, color.g * shade, color.b * shade);
        uv.push(x / ROOTS.pitch, -z / ROOTS.pitch);
      }
      const rows = ROOTS.profile.length;
      for (let j = 0; j < rows - 1; j++) {
        const v = start + i * rows + j, w = start + (i + 1) % ROOTS.sectors * rows + j;
        indices.push(v, w, v + 1, w, w + 1, v + 1);
      }
    }
  }
  if (!indices.length) return;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function palmBeds(world: World) {
  const geometry = palmSoil(world);
  if (!geometry) return;
  const surface = new THREE.MeshStandardMaterial({
    ...surfaceMaps('road_shoulder'), vertexColors: true, normalScale: new THREE.Vector2(ROOTS.normal, ROOTS.normal),
  });
  const soil = onGround(new THREE.Mesh(geometry, surface), 'wear');
  soil.name = 'Mulch under Main Street palms';
  soil.layers.set(UNREFLECTED_LAYER);
  soil.receiveShadow = true;
  return soil;
}

export function palmTufts(world: World) {
  const rand = seededRandom(ROOTS.seed);
  const tufts: {matrix: THREE.Matrix4; type: number}[] = [];
  for (const p of world.scenery.sidewalk.palms) {
    if (!p.bed) continue;
    for (const sign of [-1, 1]) {
      const bias = (rand() - 0.5) * ROOTS.lean;
      for (let i = 0; i < ROOTS.seeds; i++) {
        if (rand() < ROOTS.bare) continue;
        const x = p.x + bias + (rand() - 0.5) * ROOTS.width * 1.4;
        const z = p.z + sign * (ROOTS.stretch * p.scale + (rand() - 0.5) * ROOTS.jitter + ROOTS.along * rand() ** 2);
        const width = ROOTS.widthMin + rand() * ROOTS.widthVar;
        if (!softFootprint(world, x, z, width * 0.64)) continue;
        const matrix = new THREE.Matrix4().makeRotationY(rand() * Math.PI * 2);
        const height = width * (0.62 + 0.35 * rand());
        matrix.scale(new THREE.Vector3(width, height, width));
        matrix.setPosition(x, groundLift('terrain') - ROOTS.depth, z);
        tufts.push({ matrix, type: rand() < 0.09 ? 0 : 1 + Math.floor(rand() * 3) });
      }
    }
  }
  return tufts;
}
