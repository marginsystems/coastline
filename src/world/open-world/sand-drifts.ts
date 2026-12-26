import * as THREE from 'three';
import { houseLotAt } from '../../../sim/world/neighborhoods.ts';
import { indexRoads, onAnyRoad, ROADS, roadSample } from '../../../sim/world/roads.ts';
import { TOWN, townCrossings } from '../../../sim/world/town.ts';
import { blocksNear, sandInlandEdge, sandStartAt, type World } from '../../../sim/world/world.ts';
import { UNREFLECTED_LAYER } from '../../render/reflection.ts';
import { groundLift, onGround } from '../ground-layers.ts';
import { beachSandMaterial } from './beach-sand.ts';

export const SAND_DRIFTS = {
  stepMetres: 2,
  overSlabs: 0.01,
  tuck: 0.35,
  probe: 0.5,
  stripProbe: 0.5,
  verge: 1.5,
  blockMargin: 0.4,
  crossingHalf: 5,
  taperMetres: 9,
  road: { reach: 1.05, swing: 0.6, swingMetres: [13, 37] },
  field: { reach: 7, swing: 0.4, swingMetres: [23, 61], pastBounds: 600 },
} as const;

export interface DriftSection {
  readonly fromX: number;
  readonly fromZ: number;
  readonly toX: number;
  readonly toZ: number;
}

export type Drift = readonly DriftSection[];

interface DriftReach {
  readonly reach: number;
  readonly swing: number;
  readonly swingMetres: readonly [number, number];
}

const reachAt = ({ reach, swing, swingMetres: [short, long] }: DriftReach, s: number): number => reach * (1 + swing * (Math.sin(s / short) + Math.sin(s / long + 1)) / 2);

function runsOf(sections: readonly (DriftSection | undefined)[]): Drift[] {
  const { taperMetres, stepMetres } = SAND_DRIFTS, runs: DriftSection[][] = [[]];
  for (const section of sections) {
    if (section) runs[runs.length - 1]?.push(section);
    else runs.push([]);
  }
  return runs.filter((run) => run.length > 2).map((run) => run.map((section, i) => {
    const ends = Math.min(i, run.length - 1 - i) * stepMetres, share = THREE.MathUtils.smoothstep(ends, 0, taperMetres);
    return { ...section, toX: THREE.MathUtils.lerp(section.fromX, section.toX, share), toZ: THREE.MathUtils.lerp(section.fromZ, section.toZ, share) };
  }));
}

function builtOn(world: World, x: number, z: number): boolean {
  const margin = SAND_DRIFTS.blockMargin;
  return houseLotAt(world.houseLots, x, z, margin) !== null || blocksNear(world, x, z, margin).some((index) => {
    const block = world.blocks[index];
    return block !== undefined && x > block.minX - margin && x < block.maxX + margin && z > block.minZ - margin && z < block.maxZ + margin;
  });
}

export function roadDrifts(world: World): Drift[] {
  const D = SAND_DRIFTS, drifts: Drift[] = [], crossings = townCrossings(world);
  for (const road of world.roads) {
    if (road.kind !== 'highway') continue;
    const others = indexRoads(world.roads.filter((other) => other !== road));
    const sandy = (x: number, z: number): boolean => z > sandStartAt(world, x) - D.verge && !builtOn(world, x, z)
      && !onAnyRoad(others, x, z, TOWN.sidewalkWidth - ROADS.kerbWidth + D.blockMargin);
    const swept = crossings.filter((crossing) => crossing.road === road);
    for (const side of [-1, 1]) {
      const count = Math.floor(road.length / D.stepMetres);
      drifts.push(...runsOf(Array.from({ length: count + 1 }, (_, i) => {
        const s = i * D.stepMetres, at = roadSample(road, Math.round(s / road.spacing));
        if (swept.some(({ x, z }) => Math.hypot(at.x - x, at.z - z) < D.crossingHalf)) return undefined;
        const outer = side * (road.halfWidth + D.probe);
        if (!sandy(at.x + at.nx * outer, at.z + at.nz * outer)) return undefined;
        const from = side * road.halfWidth, to = side * (road.halfWidth - reachAt(D.road, s));
        return { fromX: at.x + at.nx * from, fromZ: at.z + at.nz * from, toX: at.x + at.nx * to, toZ: at.z + at.nz * to };
      })));
    }
  }
  return drifts;
}

export function fieldDrifts(world: World): Drift[] {
  const D = SAND_DRIFTS, { minX, maxX } = world.map.bounds, first = minX - D.field.pastBounds;
  const count = Math.floor((maxX + D.field.pastBounds - first) / D.stepMetres);
  return runsOf(Array.from({ length: count + 1 }, (_, i) => {
    const x = first + i * D.stepMetres, edge = sandInlandEdge(world, x), reach = reachAt(D.field, x);
    const probes = Math.ceil((reach + D.tuck) / D.stripProbe);
    if (Array.from({ length: probes + 1 }, (_, k) => D.tuck - (reach + D.tuck) * k / probes).some((off) => onAnyRoad(world.index, x, edge + off, ROADS.kerbWidth) || builtOn(world, x, edge + off))) return undefined;
    return { fromX: x, fromZ: edge + D.tuck, toX: x, toZ: edge - reach };
  }));
}

export function driftGeometry(drifts: readonly Drift[], tileMetres: number): THREE.BufferGeometry {
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], fades: number[] = [], indices: number[] = [];
  const lift = groundLift('marks') + SAND_DRIFTS.overSlabs;
  for (const drift of drifts) {
    const first = positions.length / 3;
    for (const { fromX, fromZ, toX, toZ } of drift) {
      positions.push(fromX, lift, fromZ, toX, lift, toZ);
      normals.push(0, 1, 0, 0, 1, 0);
      uvs.push(fromX / tileMetres, fromZ / tileMetres, toX / tileMetres, toZ / tileMetres);
      fades.push(0, 1);
    }
    for (let i = 0; i < drift.length - 1; i++) {
      const a = first + i * 2, here = drift[i], next = drift[i + 1];
      if (!here || !next) continue;
      const up = (here.toZ - here.fromZ) * (next.fromX - here.fromX) - (here.toX - here.fromX) * (next.fromZ - here.fromZ) > 0;
      if (up) indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      else indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('aSandDrift', new THREE.Float32BufferAttribute(fades, 1));
  geometry.setAttribute('aSandDampness', new THREE.Float32BufferAttribute(new Float32Array(fades.length), 1));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

export function buildSandDrifts(world: World, look: { readonly sandColour: THREE.ColorRepresentation; readonly sandTileMetres: number }): THREE.Mesh {
  const mesh = onGround(new THREE.Mesh(driftGeometry([...roadDrifts(world), ...fieldDrifts(world)], look.sandTileMetres), beachSandMaterial(look.sandColour, 'drift')), 'marks');
  mesh.name = 'Sand blown off the beach';
  mesh.receiveShadow = true;
  mesh.layers.set(UNREFLECTED_LAYER);
  return mesh;
}
