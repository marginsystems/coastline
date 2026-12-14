import * as THREE from 'three';
import { lerp } from '../../../sim/math.ts';
import { roadPointAt, roadSample, type Road } from '../../../sim/world/roads.ts';
import { arcDistance, streetEdgeProfile, type EdgePoint } from '../../../sim/world/street-edge.ts';
import { armHeading, crossAngle, STREET_MEETING, streetMeetings, type MeetingRoad } from '../../../sim/world/street-meetings.ts';
import { TOWN, type Crossing } from '../../../sim/world/town.ts';
import type { World } from '../../../sim/world/world.ts';
import { ROAD } from '../road-material.ts';
import { cutAway, fanned, ringArea, type Spot } from './polygon-cut.ts';
import { driveCuts, edgeGeometry, gutterPan, sideJunctions, STREET_EDGE, streetGaps } from './town-curbs.ts';

export const STREET_CORNER = {
  segments: 9,
  searchMetres: 34,
  lineInset: 0.35,
  lap: 0.003,
} as const;

export interface CornerArm {
  readonly road: Road;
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

function arm(world: World, crossings: readonly Crossing[], { road, at }: MeetingRoad, way: number, along: Spot, toward: Spot): CornerArm | null {
  const { nx, nz } = roadPointAt(road, at);
  const side = toward[0] * nx + toward[1] * nz > 0 ? 1 : -1;
  const gaps = sideJunctions(streetGaps(world, road, crossings), side);
  const first = way > 0 ? Math.floor(at / road.spacing) : Math.ceil(at / road.spacing);
  for (let step = 0; step * road.spacing < STREET_CORNER.searchMetres; step++) {
    const station = (first + step * way) * road.spacing, middle = station + way * road.spacing / 2;
    if (middle < 0 || middle > road.length) return null;
    if (gaps.some(([centre, half]) => arcDistance(road, centre, middle) < half)) continue;
    return { road, side, from: at, station, along };
  }
  return null;
}

export function planStreetCorners(world: World, crossings: readonly Crossing[]): StreetCorner[] {
  const corners: StreetCorner[] = [], ways = [-1, 1] as const;
  for (const [one, two] of streetMeetings(world.roads)) {
    if (one.road.kind !== 'street' || two.road.kind !== 'street') continue;
    for (const oneWay of ways) for (const twoWay of ways) {
      const oneAlong = armHeading(one, oneWay), twoAlong = armHeading(two, twoWay);
      if (!oneAlong || !twoAlong || crossAngle(oneAlong, twoAlong) < STREET_MEETING.parallel) continue;
      const a = arm(world, crossings, one, oneWay, oneAlong, twoAlong), b = arm(world, crossings, two, twoWay, twoAlong, oneAlong);
      if (a && b) corners.push({ a, b });
    }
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

function roadSlabs({ road, from, station }: CornerArm): Spot[][] {
  const reach = STREET_CORNER.searchMetres / road.spacing, last = road.samples.length - (road.closed ? 0 : 1);
  const first = Math.max(0, Math.floor(Math.min(from, station) / road.spacing - reach)), end = Math.min(last, Math.ceil(Math.max(from, station) / road.spacing + reach));
  const edge = (i: number, lateral: number): Spot => {
    const { x, z, nx, nz } = roadSample(road, i);
    return [x + nx * lateral, z + nz * lateral];
  };
  const half = road.halfWidth - STREET_CORNER.lap;
  return Array.from({ length: Math.max(0, end - first) }, (_, k): Spot[] =>
    [edge(first + k, -half), edge(first + k, half), edge(first + k + 1, half), edge(first + k + 1, -half)]);
}

function corneredAsphalt(corner: StreetCorner, y: number, index: number): THREE.BufferGeometry {
  const { road, station } = corner.a, frame = roadPointAt(road, station);
  const pull = cornerPoint(corner, 0), rim = cornerCurve(corner, 0), slabs = [corner.a, corner.b].flatMap(roadSlabs);
  const positions: number[] = [], uvs: number[] = [], profile: number[] = [];
  for (let i = 0; i + 1 < rim.length; i++) {
    const one = rim[i], two = rim[i + 1];
    if (!one || !two) continue;
    let pieces: Spot[][] = [ringArea([pull, one, two]) <= 0 ? [pull, one, two] : [pull, two, one]];
    for (const slab of slabs) pieces = pieces.flatMap((piece) => cutAway(piece, slab));
    for (const [x, z] of pieces.flatMap(fanned).flat()) {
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
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, i) => Number(i % 3 === 1)), 3));
  return geometry;
}

export function buildStreetCorners(world: World, crossings: readonly Crossing[], y: number): CornerGeometry {
  const built: CornerGeometry = { asphalt: [], walks: [], curbs: [], gutters: [] };
  const edge = ({ road, station, side }: CornerArm) => {
    const gaps = streetGaps(world, road, crossings);
    return streetEdgeProfile(road, station, y, sideJunctions(gaps, side), gaps.crossings, driveCuts(world, road, side, gaps));
  };
  for (const corner of planStreetCorners(world, crossings)) {
    const from = edge(corner.a), to = edge(corner.b), pan = gutterPan(y);
    built.asphalt.push(corneredAsphalt(corner, y, world.roads.indexOf(corner.a.road)));
    built.walks.push(sweep(corner, from.walk, to.walk));
    built.curbs.push(sweep(corner, from.curb, to.curb));
    built.gutters.push(sweep(corner, pan, pan));
  }
  return built;
}
