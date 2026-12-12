import * as THREE from 'three';
import { groundHeight, type World } from '../../../sim/world/world.ts';
import { inRampApproach, plantingGrade } from '../../../sim/world/town-planting.ts';
import { groundLift } from '../ground-layers.ts';
import { seededRandom } from '../random.ts';
import { clearGrass } from './grass-verge.ts';

const BEDS = {
  seed: 201147, gap: 0.24, offset: 5.3, scatter: 1.84, width: 0.73, spread: 0.64,
  height: 0.89, rise: 0.56, sink: 0.016, safety: 1.03, spokes: 8,
  outerAloe: 2.6 + 0.79, alongAloe: 0.6, endMargin: 1.6,
  foot: 0.36, gold: 2.39996, sheets: 22, widthShare: 0.40, rim: 0.74, fold: 0.11,
  nearest: 25, sideProbe: 1.12, groupCount: 2, variation: 2, margin: 0.84, pitch: 1.11, drift: 0.87, greenEdge: 0.61,
  head: 0.96, tipRange: 0.12, drop: 0.50, light: 0.92, tint: 0.27, taper: 0.35, skew: 0.25, elbow: 0.44,
  waist: 0.58, normalLift: 0.16, insetU: 0.49, insetV: 0.014, shade: 0.24, blue: 1.06, warmth: 0.18,
  hues: [0, 3, 0, 1, 0, 2, 1, 3],
} as const;

export type Rail = World['scenery']['sidewalk']['street']['fencePosts'][number];
export type Crown = { matrix: THREE.Matrix4; kind: number; radius: number };

export function coastalCrown() {
  const positions: number[] = [], uv: number[] = [], normals: number[] = [], colours: number[] = [];
  const index: number[] = [];
  const random = seededRandom(BEDS.seed);
  for (let i = 0; i < BEDS.sheets; i++) {
    const angle = i * BEDS.gold, c = Math.cos(angle), s = Math.sin(angle);
    const ratio = Math.sqrt((i + 0.5) / BEDS.sheets);
    const top = (BEDS.head + random() * BEDS.tipRange) * (1 - ratio * ratio * BEDS.drop);
    const colour = BEDS.light + random() * BEDS.tint;
    const half = BEDS.widthShare * (1 - random() * BEDS.taper);
    const base = positions.length / 3;
    const row = i % 2;
    const skew = (random() - 0.5) * BEDS.skew;
    for (const v of [0, BEDS.elbow, 1]) {
      for (const u of [-1, 0, 1]) {
        const radius = ratio * (BEDS.foot * (1 - v) + BEDS.rim * v) + (u ? 0 : BEDS.fold) * v;
        const x = radius * c - s * (u * half * (BEDS.waist + (1 - BEDS.waist) * v) + skew * v);
        const z = radius * s + c * (u * half * (BEDS.waist + (1 - BEDS.waist) * v) + skew * v);
        const y = v * top;
        positions.push(x, y, z);
        normals.push(x, BEDS.normalLift + y, z);
        uv.push((u * (i % 3 ? 1 : -1) * BEDS.insetU + 0.50) * 0.25, (row + BEDS.insetV + (1 - BEDS.insetV * 2) * v) * 0.5);
        const occlusion = (BEDS.shade + (1 - BEDS.shade) * v) * colour;
        colours.push(occlusion, occlusion, occlusion * (BEDS.blue - BEDS.warmth * v));
      }
    }
    for (const a of [base, base + 1, base + 3, base + 4]) index.push(a, a + 1, a + 3, a + 1, a + 4, a + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.normalizeNormals();
  return geometry;
}

function clearSite(world: World, x: number, z: number) {
  return !inRampApproach(world, x, z) && groundHeight(world, x, z) <= 0 && plantingGrade(world, x, z) <= 0 && clearGrass(world, x, z);
}

function overlapsAloe(panel: Rail, x: number, z: number, radius: number) {
  const dx = x - panel.x, dz = z - panel.z;
  const c = Math.cos(panel.yaw), s = Math.sin(panel.yaw);
  return Math.abs(dx * c - dz * s) < BEDS.outerAloe + radius &&
    Math.abs(dx * s + dz * c) < panel.span * BEDS.alongAloe + radius + BEDS.endMargin;
}

export function softFootprint(world: World, x: number, z: number, radius: number) {
  let clear = clearSite(world, x, z);
  for (let k = 0; k < BEDS.spokes && clear; k++) {
    const a = k * (2 * Math.PI / BEDS.spokes);
    clear = clearSite(world, x + radius * Math.cos(a), z + radius * Math.sin(a));
  }
  return clear;
}

export function setbackBed(world: World, rail: Rail): Crown[] {
  const random = seededRandom(Math.imul(Math.round(rail.x * 97), 7057) ^ Math.round(rail.z * 517) ^ BEDS.seed);
  const crowns: Crown[] = [];
  if (random() < BEDS.gap) return crowns;
  const neighbours = world.scenery.sidewalk.street.fencePosts.filter(other =>
    Math.abs(other.x - rail.x) + Math.abs(other.z - rail.z) < rail.span + other.span + BEDS.nearest);
  const c = Math.cos(rail.yaw), s = Math.sin(rail.yaw);
  const side = clearGrass(world, rail.x + c * BEDS.sideProbe, rail.z - s * BEDS.sideProbe) ? 1 : -1;
  const kind = BEDS.hues[Math.floor(random() * BEDS.hues.length)] ?? 0;
  const count = BEDS.groupCount + Math.floor(random() * BEDS.variation);
  const span = Math.min(rail.span * BEDS.margin, count * BEDS.pitch);
  if (span <= 0) return crowns;
  const centre = (random() - 0.5) * Math.max(0, rail.span * BEDS.margin - span);
  for (let j = 0; j < count; j++) {
    const u = centre + ((j + random() * BEDS.drift) / count - 0.5) * span;
    const d = side * (BEDS.offset + random() * BEDS.scatter);
    const x = rail.x + d * c + u * s, z = rail.z - d * s + u * c;
    const width = BEDS.width + random() * BEDS.spread;
    const height = width * (BEDS.height + BEDS.rise * random());
    const radius = width * BEDS.safety;
    if (neighbours.some(other => overlapsAloe(other, x, z, radius))) continue;
    if (!softFootprint(world, x, z, radius)) continue;
    const matrix = new THREE.Matrix4().makeRotationY(random() * Math.PI * 2);
    matrix.scale(new THREE.Vector3(width, height, width));
    matrix.setPosition(x, groundLift('terrain') - BEDS.sink, z);
    crowns.push({ matrix, radius, kind: j === 0 && random() < BEDS.greenEdge ? 0 : kind });
  }
  return crowns;
}
