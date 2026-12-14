import * as THREE from 'three';
import { lerp } from '../../../sim/math.ts';
import { roadPointAt, type Road } from '../../../sim/world/roads.ts';
import { arcDistance, streetEdgeProfile, type EdgePoint } from '../../../sim/world/street-edge.ts';
import { TOWN, type Crossing } from '../../../sim/world/town.ts';
import type { World } from '../../../sim/world/world.ts';
import { ROAD } from '../road-material.ts';
import { edgeGeometry, gutterPan, sideJunctions, STREET_EDGE, streetGaps } from './town-curbs.ts';

export const STREET_CORNER = {
  segments: 9,
  searchMetres: 34,
  parallel: 0.2,
  stubMetres: 2,
  lineInset: 0.35,
} as const;

type Spot = readonly [x: number, z: number];

export interface CornerArm {
  readonly road: Road;
  readonly index: number;
  readonly side: 1 | -1;
  readonly from: number;
  readonly station: number;
  readonly along: Spot;
}

export interface StreetCorner {
  readonly a: CornerArm;
  readonly b: CornerArm;
}

export interface CornerGeometry {
  readonly asphalt: THREE.BufferGeometry[];
  readonly walks: THREE.BufferGeometry[];
  readonly curbs: THREE.BufferGeometry[];
  readonly gutters: THREE.BufferGeometry[];
}

interface Meeting {
  readonly road: Road;
  readonly index: number;
  readonly at: number;
}

function meetings(world: World): Meeting[][] {
  const found = new Map<string, Meeting[]>();
  world.roads.forEach((road, index) => {
    const layout = world.map.roads.find((candidate) => candidate.id === road.id);
    layout?.points.forEach(([x, z], k) => {
      const at = road.controlAt[k];
      if (road.kind !== 'street' || at === undefined) return;
      const key = `${x},${z}`, known = found.get(key);
      if (known) known.push({ road, index, at });
      else found.set(key, [{ road, index, at }]);
    });
  });
  return [...found.values()].filter((list) => list.length > 1);
}

function heading(road: Road, at: number, way: number): Spot | null {
  const reach = at + way * STREET_CORNER.stubMetres;
  if (!road.closed && (reach < 0 || reach > road.length)) return null;
  const { tx, tz } = roadPointAt(road, at);
  return [tx * way, tz * way];
}

function arm(world: World, crossings: readonly Crossing[], { road, index, at }: Meeting, way: number, along: Spot, toward: Spot): CornerArm | null {
  const { nx, nz } = roadPointAt(road, at);
  const side = toward[0] * nx + toward[1] * nz > 0 ? 1 : -1;
  const gaps = sideJunctions(streetGaps(world, road, crossings), side);
  const first = way > 0 ? Math.floor(at / road.spacing) : Math.ceil(at / road.spacing);
  for (let step = 0; step * road.spacing < STREET_CORNER.searchMetres; step++) {
    const station = (first + step * way) * road.spacing, middle = station + way * road.spacing / 2;
    if (middle < 0 || middle > road.length) return null;
    if (gaps.some(([centre, half]) => arcDistance(road, centre, middle) < half)) continue;
    return { road, index, side, from: at, station, along };
  }
  return null;
}

export function planStreetCorners(world: World, crossings: readonly Crossing[]): StreetCorner[] {
  const corners: StreetCorner[] = [];
  for (const list of meetings(world)) {
    list.forEach((one, i) => list.slice(i + 1).forEach((two) => {
      for (const oneWay of [-1, 1]) for (const twoWay of [-1, 1]) {
        const oneAlong = heading(one.road, one.at, oneWay), twoAlong = heading(two.road, two.at, twoWay);
        if (!oneAlong || !twoAlong || Math.abs(oneAlong[0] * twoAlong[1] - oneAlong[1] * twoAlong[0]) < STREET_CORNER.parallel) continue;
        const a = arm(world, crossings, one, oneWay, oneAlong, twoAlong), b = arm(world, crossings, two, twoWay, twoAlong, oneAlong);
        if (a && b) corners.push({ a, b });
      }
    }));
  }
  return corners;
}

function edgeSpot({ road, side, station }: CornerArm, out: number): Spot {
  const { x, z, nx, nz } = roadPointAt(road, station), lateral = side * (road.halfWidth + out);
  return [x + nx * lateral, z + nz * lateral];
}

export function cornerPoint({ a, b }: StreetCorner, out: number): Spot {
  const from = edgeSpot(a, out), to = edgeSpot(b, out);
  const u = roadPointAt(a.road, a.station), v = roadPointAt(b.road, b.station);
  const cross = u.tx * v.tz - u.tz * v.tx;
  const t = ((to[0] - from[0]) * v.tz - (to[1] - from[1]) * v.tx) / cross;
  const meet: Spot = [from[0] + u.tx * t, from[1] + u.tz * t];
  const inward = (arm: CornerArm, spot: Spot): boolean => (meet[0] - spot[0]) * arm.along[0] + (meet[1] - spot[1]) * arm.along[1] <= 0;
  return inward(a, from) && inward(b, to) ? meet : [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
}

export function cornerCurve(corner: StreetCorner, out: number): Spot[] {
  const from = edgeSpot(corner.a, out), to = edgeSpot(corner.b, out), pull = cornerPoint(corner, out);
  return Array.from({ length: STREET_CORNER.segments + 1 }, (_, i): Spot => {
    const t = i / STREET_CORNER.segments, u = 1 - t;
    return [u * u * from[0] + 2 * u * t * pull[0] + t * t * to[0], u * u * from[1] + 2 * u * t * pull[1] + t * t * to[1]];
  });
}

const turnsUp = ({ a }: StreetCorner): boolean => {
  const { nx, nz } = roadPointAt(a.road, a.station);
  return nx * a.side * a.along[1] - nz * a.side * a.along[0] > 0;
};

function sweep(corner: StreetCorner, start: readonly EdgePoint[], end: readonly EdgePoint[]): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [], shades: number[] = [], indices: number[] = [];
  const curves = start.map(([out]) => cornerCurve(corner, out)), stride = start.length, up = turnsUp(corner);
  const middle = curves[Math.floor(stride / 2)] ?? [];
  let along = 0;
  for (let i = 0; i <= STREET_CORNER.segments; i++) {
    const here = middle[i], before = middle[i - 1], t = i / STREET_CORNER.segments;
    if (here && before) along += Math.hypot(here[0] - before[0], here[1] - before[1]);
    let across = 0;
    for (let k = 0; k < stride; k++) {
      const from = start[k], to = end[k], spot = curves[k]?.[i], previous = start[k - 1];
      if (!from || !to || !spot) continue;
      across += previous ? Math.hypot(from[0] - previous[0], from[1] - previous[1]) : from[0];
      const shade = lerp(from[2], to[2], t);
      positions.push(spot[0], lerp(from[1], to[1], t), spot[1]);
      uvs.push(across / STREET_EDGE.tileMetres, along / STREET_EDGE.tileMetres);
      shades.push(shade, shade, shade);
    }
    if (i === STREET_CORNER.segments) continue;
    for (let k = 0; k + 1 < stride; k++) {
      const p = i * stride + k, q = p + 1, r = p + stride, s = r + 1;
      if (up) indices.push(p, q, r, q, s, r);
      else indices.push(p, r, q, q, r, s);
    }
  }
  return edgeGeometry(positions, uvs, shades, indices);
}

function corneredAsphalt(corner: StreetCorner, y: number): THREE.BufferGeometry {
  const { road, index, station } = corner.a, frame = roadPointAt(road, station);
  const pull = cornerPoint(corner, 0), rim = cornerCurve(corner, 0);
  const positions: number[] = [], uvs: number[] = [], profile: number[] = [];
  for (let i = 0; i + 1 < rim.length; i++) {
    const one = rim[i], two = rim[i + 1];
    if (!one || !two) continue;
    const up = (one[1] - pull[1]) * (two[0] - pull[0]) - (one[0] - pull[0]) * (two[1] - pull[1]) >= 0;
    for (const [x, z] of up ? [pull, one, two] : [pull, two, one]) {
      const dx = x - frame.x, dz = z - frame.z;
      positions.push(x, y, z);
      uvs.push((dx * frame.nx + dz * frame.nz) / ROAD.tileMetres, (station + dx * frame.tx + dz * frame.tz) / ROAD.tileMetres);
      profile.push(road.halfWidth * TOWN.loopLateral, road.halfWidth - STREET_CORNER.lineInset, index);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('aRoadProfile', new THREE.Float32BufferAttribute(profile, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function buildStreetCorners(world: World, crossings: readonly Crossing[], y: number): CornerGeometry {
  const built: CornerGeometry = { asphalt: [], walks: [], curbs: [], gutters: [] };
  const edge = ({ road, station }: CornerArm) => {
    const { junctions, crossings: cuts } = streetGaps(world, road, crossings);
    return streetEdgeProfile(road, station, y, junctions, cuts, []);
  };
  for (const corner of planStreetCorners(world, crossings)) {
    const from = edge(corner.a), to = edge(corner.b), pan = gutterPan(y);
    built.asphalt.push(corneredAsphalt(corner, y));
    built.walks.push(sweep(corner, from.walk, to.walk));
    built.curbs.push(sweep(corner, from.curb, to.curb));
    built.gutters.push(sweep(corner, pan, pan));
  }
  return built;
}
