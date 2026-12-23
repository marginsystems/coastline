import { marketGrade } from './grocery.ts';
import { houseLotAt } from './neighborhoods.ts';
import { STREET_CROSSING, TOWN, townCrossings } from './town.ts';
import { lerp, smoothstep } from '../math.ts';
import { GARAGE_SITE } from './garage-site.ts';
import { nearestRoad, onAnyRoad, roadIndexAt, roadSample, ROADS, type Road } from './roads.ts';
import { junctionsOf } from './street-meetings.ts';
import type { WorldLayout } from './world.ts';

export const STREET_EDGE_PROFILE = {
  toeBelowRoad: 0.016,
  loweredLip: 0.019,
  gutterLean: 0.018,
  rollRadius: 0.040,
  topLength: 0.072,
  backfall: 0.024,
  grassShoulder: 0.36,
  landingMetres: 1.26,
  driveTaper: 2.8,
  houseDriveMargin: 0.35,
  houseDriveSearchReach: 28,
  houseDrivePadY: 0.024,
  drivewayLanding: 0.025,
  apronY: 0.024,
} as const;

const EDGE_SEARCH = {
  reach: 18,
} as const;

export type StreetGap = readonly [at: number, halfWidth: number];
export type EdgePoint = readonly [out: number, y: number, shade: number];

export interface StreetEdgeCuts {
  readonly junctions: readonly StreetGap[];
  readonly walkBreaks: { readonly [side: number]: readonly StreetGap[] };
  readonly crossings: readonly StreetGap[];
  readonly drives: { readonly [side: number]: readonly StreetGap[] };
}

export function arcDistance(road: Road, a: number, b: number): number {
  const d = Math.abs(a - b);
  return road.closed ? Math.min(d, road.length - d) : d;
}

function dropAt(road: Road, s: number, cuts: readonly StreetGap[], taper: number): number {
  let drop = 0;
  for (const [at, width] of cuts) drop = Math.max(drop, 1 - smoothstep(width, width + taper, arcDistance(road, at, s)));
  return drop;
}

export function streetEdgeProfile(road: Road, s: number, y: number, junctions: readonly StreetGap[], crossings: readonly StreetGap[], drives: readonly StreetGap[]): { curb: readonly EdgePoint[]; walk: readonly EdgePoint[] } {
  const edge = STREET_EDGE_PROFILE;
  const junction = dropAt(road, s, junctions, STREET_CROSSING.taper);
  const crossing = Math.max(junction, dropAt(road, s, crossings, STREET_CROSSING.taper));
  const drive = dropAt(road, s, drives, edge.driveTaper);
  const drop = Math.max(crossing, drive);
  const crest = lerp(TOWN.curbHeight, y + edge.loweredLip, drop);
  const toe = y - edge.toeBelowRoad;
  const landing = lerp(lerp(STREET_CROSSING.walkY, crest, crossing), edge.drivewayLanding, drive);
  const slopeEnd = lerp(STREET_CROSSING.walkY, edge.drivewayLanding, drive);
  const back = lerp(TOWN.curbHeight - edge.backfall, edge.drivewayLanding, drive);
  const verge = lerp(GARAGE_SITE.gradeY, road.residential ? -0.002 : edge.apronY, drive);
  return {
    curb: [
      [0, toe, 0.44],
      [edge.gutterLean, lerp(toe, crest, 0.72), 0.62],
      [edge.rollRadius, lerp(toe, crest, 0.96), 1.04],
      [edge.topLength, crest, 1.02],
      [TOWN.curbWidth, crest, 0.96],
    ],
    walk: [
      [TOWN.curbWidth, crest, 0.96],
      [STREET_CROSSING.landingEnd, landing, 1],
      [STREET_CROSSING.landingEnd + edge.landingMetres, slopeEnd, 0.99],
      [TOWN.sidewalkWidth - edge.grassShoulder, back, 0.94],
      [TOWN.sidewalkWidth, verge, 0.76 + drive * 0.18],
    ],
  };
}

const cutCache = new WeakMap<WorldLayout, Map<Road, StreetEdgeCuts>>();

export function streetEdgeCuts(world: WorldLayout): ReadonlyMap<Road, StreetEdgeCuts> {
  const cached = cutCache.get(world);
  if (cached) return cached;
  const crossings = townCrossings(world);
  const cuts = new Map<Road, StreetEdgeCuts>();
  const drivesByRoad = new Map<Road, { [side: number]: StreetGap[] }>();
  for (const road of world.roads) {
    if (road.kind !== 'street') continue;
    const met = junctionsOf(world.roads, road);
    const gap = ({ at }: { readonly at: number }): StreetGap => [at, road.halfWidth + TOWN.sidewalkWidth];
    const junctions = met.map(gap);
    const breaksOn = (side: 1 | -1): StreetGap[] => met.filter(({ sides }) => sides.includes(side)).map(gap);
    const walkBreaks = { [-1]: breaksOn(-1), [1]: breaksOn(1) };
    const drives: { [side: number]: StreetGap[] } = { [-1]: [], [1]: [] };
    for (const garage of world.garages) {
      const spec = world.map.garages.find((candidate) => candidate.id === garage.id);
      if (spec?.road !== road.id) continue;
      drives[spec.side]?.push([roadSample(road, roadIndexAt(road, spec.at)).s, GARAGE_SITE.driveHalfWidth]);
    }
    for (const drive of world.grocery?.drives ?? []) {
      if (drive.road === road.id) drives[drive.side]?.push([drive.s, drive.halfWidth]);
    }
    for (const lot of world.cityLots) for (const entry of lot.entries) if (entry.road === road.id) drives[entry.side]?.push([entry.s, entry.halfWidth]);
    const crossingCuts = crossings.filter((crossing) => crossing.road === road).map(({ s }): StreetGap => [s, STREET_CROSSING.halfWidth]);
    drivesByRoad.set(road, drives);
    cuts.set(road, { junctions, walkBreaks, crossings: crossingCuts, drives });
  }
  for (const lot of world.houseLots) {
    if (!lot.drive) continue;
    const hit = nearestRoad(world.index, lot.drive.x, lot.drive.z, STREET_EDGE_PROFILE.houseDriveSearchReach);
    if (!hit || hit.road.kind !== 'street') continue;
    const drives = drivesByRoad.get(hit.road);
    if (!drives) continue;
    const side = hit.lateral < 0 ? -1 : 1;
    const s = roadSample(hit.road, hit.index).s;
    drives[side]?.push([s, lot.drive.width * 0.5 + STREET_EDGE_PROFILE.houseDriveMargin]);
  }
  cutCache.set(world, cuts);
  return cuts;
}

export function houseDrivewayHeightAt(world: Pick<WorldLayout, 'houseLots'>, x: number, z: number): number {
  const lot = houseLotAt(world.houseLots, x, z, 0.45);
  if (!lot?.drive) return 0;
  const pad = lot.drive;
  const across = Math.abs(Math.sin(pad.yaw)) > 0.5;
  const halfX = (across ? pad.length : pad.width) * 0.5 + 0.3;
  const halfZ = (across ? pad.width : pad.length) * 0.5 + 0.3;
  if (Math.abs(x - pad.x) <= halfX && Math.abs(z - pad.z) <= halfZ) {
    return STREET_EDGE_PROFILE.houseDrivePadY;
  }
  return 0;
}

function profileHeight(points: readonly EdgePoint[], out: number): number | null {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (!a || !b || out > b[0]) continue;
    if (out < a[0]) return null;
    const t = b[0] > a[0] ? (out - a[0]) / (b[0] - a[0]) : 1;
    return lerp(a[1], b[1], t);
  }
  return null;
}

export function curbHeightAt(world: WorldLayout, x: number, z: number): number {
  const lot = world.grocery && marketGrade(world.grocery, x, z);
  if (lot) return lot;
  const hit = nearestRoad(world.index, x, z, EDGE_SEARCH.reach);
  if (!hit || hit.road.kind !== 'street') return 0;
  const out = Math.abs(hit.lateral) - hit.road.halfWidth;
  if (out <= 0 || out >= TOWN.sidewalkWidth) return 0;
  const cuts = streetEdgeCuts(world).get(hit.road);
  if (!cuts || onAnyRoad(world.index, x, z, -ROADS.kerbWidth)) return 0;
  const side = hit.lateral < 0 ? -1 : 1;
  const s = roadSample(hit.road, hit.index).s;
  const { curb, walk } = streetEdgeProfile(hit.road, s, 0, cuts.walkBreaks[side] ?? [], cuts.crossings, cuts.drives[side] ?? []);
  const height = profileHeight(curb, out) ?? profileHeight(walk, out) ?? 0;
  return Math.max(0, height);
}
