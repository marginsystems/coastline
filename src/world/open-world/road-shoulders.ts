import * as THREE from 'three';
import { indexRoads, onAnyRoad, ROADS, roadSample, type Road, type RoadIndex } from '../../../sim/world/roads.ts';
import { TOWN } from '../../../sim/world/town.ts';
import { houseLotAt } from '../../../sim/world/neighborhoods.ts';
import { groundLift, onGround } from '../ground-layers.ts';
import { blocksNear, sandStartAt, type World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { surfaceMaps } from '../surfaces.ts';

export const ROAD_SHOULDERS = {
  width: { highway: 2.3, canyon: 1.6 },
  widthSwing: 0.45,
  swingMetres: [17, 41],
  swingWeights: [0.5, 0.5],
  midpoint: 0.5,
  tuck: 0.08,
  stepMetres: 2,
  tileMetres: 7,
  blockMargin: 0.4,
  sandMargin: 1.5,
  ragged: 0.62,
  raggedMetres: 1.7,
  cutoff: 0.78,
  edgeShade: 0.74,
  edgeShadeReach: 0.4,
  normalScale: 1.2,
  roughness: 1,
} as const;

export interface ShoulderSection {
  readonly ix: number;
  readonly iz: number;
  readonly ox: number;
  readonly oz: number;
}

export type ShoulderStrip = readonly ShoulderSection[];

function shoulderWidth(road: Road, s: number): number {
  const base = road.kind === 'highway' ? ROAD_SHOULDERS.width.highway : ROAD_SHOULDERS.width.canyon;
  const [short, long] = ROAD_SHOULDERS.swingMetres;
  const [shortWeight, longWeight] = ROAD_SHOULDERS.swingWeights;
  const swing = shortWeight * Math.sin(s / short + road.halfWidth) + longWeight * Math.sin(s / long + road.length);
  return base * (1 + ROAD_SHOULDERS.widthSwing * swing);
}

function blocked(world: World, others: RoadIndex, x: number, z: number): boolean {
  const margin = ROAD_SHOULDERS.blockMargin;
  if (z > sandStartAt(world, x) - ROAD_SHOULDERS.sandMargin || houseLotAt(world.houseLots, x, z, margin)) return true;
  for (const index of blocksNear(world, x, z, margin)) {
    const block = world.blocks[index];
    if (block && x > block.minX - margin && x < block.maxX + margin && z > block.minZ - margin && z < block.maxZ + margin) return true;
  }
  return onAnyRoad(others, x, z, TOWN.sidewalkWidth - ROADS.kerbWidth + margin) !== null;
}

export function shoulderStrips(world: World): ShoulderStrip[] {
  const strips: ShoulderStrip[] = [];
  for (const road of world.roads) {
    if (road.kind !== 'highway' && road.kind !== 'canyon') continue;
    const others = indexRoads(world.roads.filter((other) => other !== road));
    for (const side of [-1, 1]) {
      const sections: (ShoulderSection | undefined)[] = [];
      const count = Math.ceil(road.length / ROAD_SHOULDERS.stepMetres);
      for (let i = 0; i <= count; i++) {
        const s = Math.min(i * ROAD_SHOULDERS.stepMetres, road.length);
        const sample = roadSample(road, Math.round(s / road.spacing));
        const inner = side * (road.halfWidth - ROAD_SHOULDERS.tuck);
        const outer = side * (road.halfWidth + shoulderWidth(road, s));
        const section = { ix: sample.x + sample.nx * inner, iz: sample.z + sample.nz * inner, ox: sample.x + sample.nx * outer, oz: sample.z + sample.nz * outer };
        const mid = side * (road.halfWidth + shoulderWidth(road, s) * ROAD_SHOULDERS.midpoint);
        const open = !blocked(world, others, section.ox, section.oz) && !blocked(world, others, sample.x + sample.nx * mid, sample.z + sample.nz * mid);
        sections.push(open ? section : undefined);
      }
      const runs: ShoulderSection[][] = [];
      let strip: ShoulderSection[] = [];
      for (const section of sections) {
        if (!section) {
          runs.push(strip);
          strip = [];
          continue;
        }
        strip.push(section);
      }
      runs.push(strip);
      const first = sections[0], last = sections[sections.length - 1];
      const head = runs[0];
      const tail = runs[runs.length - 1];
      if (road.closed && first && last && head && tail) {
        if (runs.length === 1) tail.push(first);
        else {
          tail.push(...head);
          runs[0] = [];
        }
      }
      for (const run of runs) if (run.length > 1) strips.push(run);
    }
  }
  return strips;
}

export function facesUp(section: ShoulderSection | undefined, next: ShoulderSection | undefined): boolean {
  if (!section || !next) return true;
  return (section.oz - section.iz) * (next.ix - section.ix) - (section.ox - section.ix) * (next.iz - section.iz) > 0;
}

export function shoulderGeometry(strips: readonly ShoulderStrip[]): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [], fades: number[] = [], indices: number[] = [];
  const tile = ROAD_SHOULDERS.tileMetres;
  for (const strip of strips) {
    const first = positions.length / 3;
    for (const { ix, iz, ox, oz } of strip) {
      positions.push(ix, groundLift('verge'), iz, ox, groundLift('verge'), oz);
      uvs.push(ix / tile, iz / tile, ox / tile, oz / tile);
      fades.push(0, 1);
    }
    for (let i = 0; i < strip.length - 1; i++) {
      const a = first + i * 2;
      if (facesUp(strip[i], strip[i + 1])) indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      else indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('aShoulderFade', new THREE.Float32BufferAttribute(fades, 1));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

export function shoulderMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    ...surfaceMaps('road_shoulder'),
    roughness: ROAD_SHOULDERS.roughness,
    normalScale: new THREE.Vector2(ROAD_SHOULDERS.normalScale, ROAD_SHOULDERS.normalScale),
  });
  material.customProgramCacheKey = () => 'malibu-road-shoulder';
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aShoulderFade;\nvarying float vShoulderFade;\nvarying vec2 vShoulderWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShoulderFade = aShoulderFade;\nvShoulderWorld = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vShoulderFade;
varying vec2 vShoulderWorld;
float shoulderHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float shoulderNoise(vec2 p) {
  vec2 cell = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(shoulderHash(cell), shoulderHash(cell + vec2(1.0, 0.0)), f.x), mix(shoulderHash(cell + vec2(0.0, 1.0)), shoulderHash(cell + vec2(1.0, 1.0)), f.x), f.y);
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
vec2 shoulderCell = vShoulderWorld / ${ROAD_SHOULDERS.raggedMetres.toFixed(2)};
float shoulderEdge = vShoulderFade + (shoulderNoise(shoulderCell) * 0.65 + shoulderNoise(shoulderCell * 3.7 + 9.0) * 0.35 - 0.5) * ${ROAD_SHOULDERS.ragged.toFixed(2)};
if (shoulderEdge > ${ROAD_SHOULDERS.cutoff.toFixed(2)}) discard;
diffuseColor.rgb *= mix(${ROAD_SHOULDERS.edgeShade.toFixed(2)}, 1.0, smoothstep(0.0, ${ROAD_SHOULDERS.edgeShadeReach.toFixed(2)}, vShoulderFade));`);
  };
  return material;
}

export function buildRoadShoulders(world: World): THREE.Mesh {
  const mesh = onGround(new THREE.Mesh(shoulderGeometry(shoulderStrips(world)), shoulderMaterial()), 'verge');
  mesh.name = 'Malibu dirt road shoulders';
  mesh.receiveShadow = true;
  mesh.layers.set(UNREFLECTED_LAYER);
  return mesh;
}
