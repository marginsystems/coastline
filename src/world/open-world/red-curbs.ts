import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { nearestRoad, roadPointAt, type Road } from '../../../sim/world/roads.ts';
import type { Crossing } from '../../../sim/world/town.ts';
import type { World } from '../../../sim/world/world.ts';
import { between, seededRandom } from '../random.ts';
import { SURFACES, surfaceMaps } from '../surfaces.ts';
import { sideJunctions, STREET_EDGE, streetEdgeProfile, streetGaps, type StreetGap, type StreetGaps } from './town-curbs.ts';
import { groundLift, onGround } from '../ground-layers.ts';

export const RED_CURBS = {
  url: 'textures/red-curb.webp',
  seed: 0x2ed,
  cornerShare: 0.7,
  cornerLength: [3.5, 7.5],
  hydrantReach: 4.6,
  driveMargin: 0.4,
  tileMetres: 4,
  minimumRun: 0.5,
  lift: 0.007,
  roughness: 0.82,
  alphaTest: 0.5,
  hydrantSearch: 12,
} as const;

export type Span = readonly [from: number, to: number];

export interface CurbRun {
  readonly road: Road;
  readonly side: number;
  readonly from: number;
  readonly to: number;
  readonly gaps: StreetGaps;
}

export function mergeSpans(spans: readonly Span[]): Span[] {
  const sorted = [...spans].sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [from, to] of sorted) {
    const last = merged.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}

export function subtractSpans(spans: readonly Span[], holes: readonly Span[]): Span[] {
  let pieces: Span[] = [...spans];
  for (const [cut, end] of holes) {
    pieces = pieces.flatMap(([from, to]): Span[] => {
      if (end <= from || cut >= to) return [[from, to]];
      return [...(cut > from ? [[from, cut] as const] : []), ...(end < to ? [[end, to] as const] : [])];
    });
  }
  return pieces.filter(([from, to]) => to - from > RED_CURBS.minimumRun);
}

export function planRedCurbs(world: World, crossings: readonly Crossing[]): CurbRun[] {
  const random = seededRandom(world.map.seed ^ RED_CURBS.seed);
  const hydrants = world.scenery.hydrants;
  const runs: CurbRun[] = [];
  for (const road of world.roads.filter((candidate) => candidate.kind === 'street')) {
    const gaps = streetGaps(world, road, crossings);
    for (const side of [1, -1]) {
      const spans: Span[] = [];
      for (const [at, half] of gaps.junctions) {
        for (const direction of [-1, 1]) {
          if (random() > RED_CURBS.cornerShare) continue;
          const start = at + direction * half, end = start + direction * between(random, ...RED_CURBS.cornerLength);
          spans.push([Math.min(start, end), Math.max(start, end)]);
        }
      }
      for (const hydrant of hydrants) {
        const hit = nearestRoad(world.index, hydrant.x, hydrant.z, RED_CURBS.hydrantSearch + road.halfWidth);
        if (!hit || hit.road !== road || Math.sign(hit.lateral) !== side) continue;
        const s = hit.index * road.spacing;
        spans.push([s - RED_CURBS.hydrantReach, s + RED_CURBS.hydrantReach]);
      }
      const holes: Span[] = [
        ...sideJunctions(gaps, side).map(([at, half]): Span => [Math.floor((at - half) / road.spacing) * road.spacing, Math.ceil((at + half) / road.spacing) * road.spacing]),
        ...gaps.crossings.map(([at, half]): Span => [at - half, at + half]),
        ...gaps.drives.filter((drive) => drive.side === side)
          .map(({ at }): Span => [at - STREET_EDGE.driveHalfWidth - STREET_EDGE.driveTaper - RED_CURBS.driveMargin, at + STREET_EDGE.driveHalfWidth + STREET_EDGE.driveTaper + RED_CURBS.driveMargin]),
        ...[...world.grocery?.drives ?? [], ...world.cityLots.flatMap((lot) => lot.entries)].filter((drive) => drive.road === road.id && drive.side === side)
          .map(({ s, halfWidth }): Span => [s - halfWidth - STREET_EDGE.driveTaper - RED_CURBS.driveMargin, s + halfWidth + STREET_EDGE.driveTaper + RED_CURBS.driveMargin]),
        [-Infinity, 0], [road.length, Infinity],
      ];
      for (const [from, to] of subtractSpans(mergeSpans(spans), holes)) runs.push({ road, side, from, to, gaps });
    }
  }
  return runs;
}

function offsetProfile(profile: readonly (readonly [number, number, number])[]): [number, number][] {
  return profile.map(([out, y], k) => {
    const before = profile[Math.max(0, k - 1)] ?? profile[k], after = profile[Math.min(profile.length - 1, k + 1)] ?? profile[k];
    const dx = (after?.[0] ?? out) - (before?.[0] ?? out), dy = (after?.[1] ?? y) - (before?.[1] ?? y);
    const length = Math.hypot(dx, dy) || 1;
    return [Math.max(0, out - (dy / length) * RED_CURBS.lift), y + (dx / length) * RED_CURBS.lift];
  });
}

export function curbPaintGeometry(run: CurbRun, gaps: { junctions: readonly StreetGap[]; crossings: readonly StreetGap[]; drives: readonly StreetGap[] }): THREE.BufferGeometry {
  const { road, side, from, to } = run;
  const stations = [from];
  for (let i = Math.floor(from / road.spacing) + 1; i * road.spacing < to; i++) stations.push(i * road.spacing);
  stations.push(to);
  const curbAt = (s: number) => streetEdgeProfile(road, s, groundLift('pavement'), gaps.junctions, gaps.crossings, gaps.drives).curb;
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  let stride = 0;
  for (const [row, s] of stations.entries()) {
    const point = roadPointAt(road, s);
    const low = Math.floor(s / road.spacing) * road.spacing, t = (s - low) / road.spacing;
    const before = curbAt(low), after = curbAt(low + road.spacing);
    const profile = offsetProfile(before.map(([out, y, tone], k): [number, number, number] => [out, y + ((after[k]?.[1] ?? y) - y) * t, tone]));
    stride = profile.length;
    const total = profile.reduce((sum, [out, y], k) => sum + (k ? Math.hypot(out - (profile[k - 1]?.[0] ?? out), y - (profile[k - 1]?.[1] ?? y)) : 0), 0) || 1;
    let across = 0;
    profile.forEach(([out, y], k) => {
      if (k) across += Math.hypot(out - (profile[k - 1]?.[0] ?? out), y - (profile[k - 1]?.[1] ?? y));
      const lateral = side * (road.halfWidth + out);
      positions.push(point.x + point.nx * lateral, y, point.z + point.nz * lateral);
      uvs.push(across / total, s / RED_CURBS.tileMetres);
    });
    if (row === 0) continue;
    for (let k = 0; k + 1 < stride; k++) {
      const a = (row - 1) * stride + k, b = a + 1, c = a + stride, d = c + 1;
      if (side > 0) indices.push(a, c, b, b, c, d);
      else indices.push(a, b, c, b, d, c);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function buildRedCurbs(world: World, crossings: readonly Crossing[]): { group: THREE.Group; overlays: THREE.Object3D[] } {
  const group = new THREE.Group();
  group.name = 'Red curbs';
  const overlays: THREE.Object3D[] = [];
  const runs = planRedCurbs(world, crossings);
  if (!runs.length) return { group, overlays };
  const pieces = runs.map((run) => {
    const drives = run.gaps.drives.filter((drive) => drive.side === run.side).map(({ at }): StreetGap => [at, STREET_EDGE.driveHalfWidth]);
    return curbPaintGeometry(run, { junctions: sideJunctions(run.gaps, run.side), crossings: run.gaps.crossings, drives });
  });
  const merged = mergeGeometries(pieces);
  if (!merged) return { group, overlays };
  const texture = new THREE.TextureLoader().load(RED_CURBS.url);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = SURFACES.anisotropy;
  const { normalMap, roughnessMap } = surfaceMaps('kerb', 1, RED_CURBS.tileMetres / STREET_EDGE.curbScanMetres);
  const mesh = onGround(new THREE.Mesh(merged, new THREE.MeshStandardMaterial({
    map: texture, normalMap, roughnessMap, roughness: RED_CURBS.roughness, alphaTest: RED_CURBS.alphaTest,
  })), 'paint');
  mesh.name = 'Malibu red curb paint';
  mesh.receiveShadow = true;
  group.add(mesh);
  overlays.push(mesh);
  return { group, overlays };
}
