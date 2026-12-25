import * as THREE from 'three';
import type { StreetRealismPlan } from '../../../sim/world/street-realism.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { seededRandom } from '../random.ts';
import { surfaceMaps } from '../surfaces.ts';
import { rigidFixture } from './instance-views.ts';
import { streetConcrete, STREET_EDGE } from './town-curbs.ts';

export const TREE_WELL = {
  ring: [[0.715, -0.01, 0.62], [0.715, 0.05, 0.86], [0.7, 0.066, 1], [0.626, 0.066, 1], [0.612, 0.052, 0.8], [0.612, 0.005, 0.45]],
  bed: { half: 0.613, cells: 11, rim: 0.03, crown: 0.075, scatter: 0.016, shade: [0.4, 0.72], rimShade: 0.42 },
  chips: { count: 300, reach: 0.54, clear: 0.17, length: [0.045, 0.13], width: [0.014, 0.036], tilt: 0.55, lift: 0.009, taper: [0.35, 0.9], shade: [0.62, 1.3], tones: [0x998161, 0x7d6549, 0xa8957a] },
  mulch: 0x927a5b,
  tints: [0xffffff, 0xd9cbbb, 0xf1dcc4, 0xc7bcb2],
  metres: 0.86,
  seed: 0x7e11,
} as const;

function geometryOf(positions: readonly number[], uvs: readonly number[], shades: readonly number[], indices: readonly number[]): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
  geometry.setIndex([...indices]);
  geometry.computeVertexNormals();
  return geometry;
}

export function wellRing(): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [], shades: number[] = [], indices: number[] = [];
  for (let side = 0; side < 4; side++) {
    const cosine = Math.round(Math.cos(side * Math.PI / 2)), sine = Math.round(Math.sin(side * Math.PI / 2));
    let across = 0;
    TREE_WELL.ring.slice(1).forEach((to, i) => {
      const from = TREE_WELL.ring[i] ?? to, next = across + Math.hypot(to[0] - from[0], to[1] - from[1]);
      const first = positions.length / 3;
      for (const [[half, y, shade], run] of [[from, across], [to, next]] as const) for (const end of [-1, 1]) {
        const along = end * half;
        positions.push(half * cosine + along * sine, y, along * cosine - half * sine);
        uvs.push((run + side * 0.31) / STREET_EDGE.tileMetres, along / STREET_EDGE.tileMetres);
        shades.push(shade, shade, shade);
      }
      indices.push(first, first + 2, first + 1, first + 1, first + 2, first + 3);
      across = next;
    });
  }
  return geometryOf(positions, uvs, shades, indices);
}

export function mulchHeight(x: number, z: number): number {
  const { half, rim, crown } = TREE_WELL.bed;
  return rim + (crown - rim) * (1 - (x / half) ** 2) * (1 - (z / half) ** 2);
}

export function mulchBed(): THREE.BufferGeometry {
  const { bed, chips, mulch, metres, seed } = TREE_WELL, random = seededRandom(seed);
  const between = ([low, high]: readonly [number, number]): number => low + (high - low) * random();
  const positions: number[] = [], uvs: number[] = [], shades: number[] = [], indices: number[] = [];
  const soil = new THREE.Color(mulch), tones = chips.tones.map((tone) => new THREE.Color(tone)), row = bed.cells + 1;
  const put = (x: number, y: number, z: number, shade: number, colour = soil): void => {
    positions.push(x, y, z);
    uvs.push(x / metres, -z / metres);
    shades.push(colour.r * shade, colour.g * shade, colour.b * shade);
  };
  for (let i = 0; i < row; i++) for (let j = 0; j < row; j++) {
    const x = (i / bed.cells * 2 - 1) * bed.half, z = (j / bed.cells * 2 - 1) * bed.half;
    const edge = i === 0 || j === 0 || i === bed.cells || j === bed.cells;
    put(x, mulchHeight(x, z) + (edge ? 0 : (random() - 0.5) * bed.scatter), z, edge ? bed.rimShade : between(bed.shade));
    if (i < bed.cells && j < bed.cells) indices.push(i * row + j, i * row + j + 1, (i + 1) * row + j, (i + 1) * row + j, i * row + j + 1, (i + 1) * row + j + 1);
  }
  for (let placed = 0; placed < chips.count;) {
    const x = (random() * 2 - 1) * chips.reach, z = (random() * 2 - 1) * chips.reach;
    if (Math.hypot(x, z) < chips.clear) continue;
    const turn = random() * Math.PI, length = between(chips.length) / 2, width = between(chips.width) / 2, lean = (random() - 0.5) * chips.tilt;
    const shade = between(chips.shade), taper = between(chips.taper), tone = tones[placed % tones.length], start = positions.length / 3, lift = chips.lift + Math.abs(lean) * length;
    for (const [along, out] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const u = along * length, v = out * width * (along > 0 ? taper : 1);
      const px = x + u * Math.cos(turn) + v * Math.sin(turn), pz = z - u * Math.sin(turn) + v * Math.cos(turn);
      put(px, mulchHeight(px, pz) + lift + u * lean, pz, shade, tone);
    }
    indices.push(start, start + 2, start + 1, start + 1, start + 2, start + 3);
    placed++;
  }
  return geometryOf(positions, uvs, shades, indices);
}

export function buildTreeWells(wells: StreetRealismPlan['treeWells'], wetness: THREE.IUniform<number>): THREE.Group {
  const group = new THREE.Group(), pose = new THREE.Matrix4(), tint = new THREE.Color();
  group.name = 'Street tree wells';
  const mulch = new THREE.MeshStandardMaterial({ ...surfaceMaps('road_shoulder'), vertexColors: true, roughness: 1 });
  const parts = [['Tree well kerbs', wellRing(), streetConcrete(true, wetness)], ['Tree well mulch', mulchBed(), mulch]] as const;
  for (const [name, geometry, material] of parts) {
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, wells.length));
    mesh.name = name;
    mesh.count = wells.length;
    mesh.visible = wells.length > 0;
    mesh.receiveShadow = true;
    mesh.layers.set(UNREFLECTED_LAYER);
    wells.forEach(({ x, y, z }, i) => {
      mesh.setMatrixAt(i, pose.makeRotationY((i % 4) * Math.PI / 2).setPosition(x, y, z));
      mesh.setColorAt(i, tint.setHex(material === mulch ? TREE_WELL.tints[(i >> 2) % TREE_WELL.tints.length] ?? 0xffffff : 0xffffff));
    });
    if (mesh.visible) mesh.computeBoundingSphere();
    group.add(rigidFixture(mesh));
  }
  return group;
}
