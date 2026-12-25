import { onAnyRoad, roadIndexAt, roadSample, type Road, type RoadIndex } from './roads.ts';
import { faultyLamp, TOWN_WEATHER } from './town-weather.ts';

export interface LampProfile {
  readonly colour: readonly [number, number, number];
  readonly brightness: number;
  readonly condition: 'steady' | 'flicker' | 'out';
  readonly delay: number;
}

export const TOWN_LAMPS = {
  spacing: 62,
  canyonSpacing: 140,
  beyondRoad: 1.6,
  setbackFromCurb: 0.6,
  crossingClearance: 24,
  endClearance: 4,
  junctionClearance: 0.4,
  baseWidth: 0.38,
  baseHeight: 0.25,
  postWidth: 0.18,
  height: 9.5,
} as const;

export const HIGHWAY_GUIDES = { positions: [[1820, -1], [2120, 1], [4120, -1]], signBefore: 26 } as const;

export const highwaySignSample = (road: Road, at: number, direction: number) =>
  roadSample(road, roadIndexAt(road, at - direction * HIGHWAY_GUIDES.signBefore));

export interface TownLamp {
  readonly index: number;
  readonly lateral: number;
  readonly base: number;
  readonly profile: LampProfile;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

export interface LampRow {
  readonly road: Road;
  readonly lamps: readonly TownLamp[];
}

export function lampClearsCrossings(roadLength: number, closed: boolean, s: number, crossings: readonly number[], clearance: number = TOWN_LAMPS.crossingClearance): boolean {
  return crossings.every((at) => {
    const difference = Math.abs(at - s);
    return (closed ? Math.min(difference, roadLength - difference) : difference) >= clearance;
  });
}

export function planTownLamps(roads: readonly Road[], crossings: readonly { road: Road; s: number }[], sidewalkWidth: number, index: RoadIndex): LampRow[] {
  const rows: LampRow[] = [];
  let serial = 0;
  for (const [street, road] of roads.entries()) {
    if (road.kind === 'pier') continue;
    const spacing = road.kind === 'canyon' ? TOWN_LAMPS.canyonSpacing : TOWN_LAMPS.spacing;
    const stops = crossings.filter((crossing) => crossing.road === road).map((crossing) => crossing.s);
    const lamps: TownLamp[] = [];
    let side = 1;
    for (let s = spacing / 2; s < road.length - TOWN_LAMPS.endClearance; s += spacing) {
      const id = serial++;
      const lateral = side * (road.halfWidth + (road.kind === 'street' ? sidewalkWidth - TOWN_LAMPS.setbackFromCurb : TOWN_LAMPS.beyondRoad));
      side = -side;
      if (!lampClearsCrossings(road.length, road.closed, s, stops)) continue;
      const sampleIndex = Math.round(s / road.spacing);
      const sample = roadSample(road, sampleIndex);
      const x = sample.x + sample.nx * lateral, z = sample.z + sample.nz * lateral;
      if (onAnyRoad(index, x, z, TOWN_LAMPS.junctionClearance)) continue;
      const yaw = Math.atan2(sample.tx, sample.tz);
      const half = TOWN_LAMPS.baseWidth / 2 * (Math.abs(Math.cos(yaw)) + Math.abs(Math.sin(yaw)));
      lamps.push({ index: sampleIndex, lateral, base: 0, profile: lampProfile(id, street), x, z, yaw, minX: x - half, maxX: x + half, minZ: z - half, maxZ: z + half });
    }
    if (lamps.length) rows.push({ road, lamps });
  }
  return rows;
}

export const TOWN_FIXTURES = {
  deadEvery: 23,
  flickerEvery: 17,
  hues: [[3.35, 2.12, 0.94], [2.85, 2.52, 1.79], [2.36, 2.46, 2.59], [3.11, 2.22, 1.37]],
  levels: [0.66, 0.86, 0.93, 1.01, 1.16],
  underpass: [42, 40, 49],
} as const;

export function lampProfile(serial: number, street?: number): LampProfile {
  const identity = Math.abs(Math.trunc(serial));
  const condition = identity % TOWN_FIXTURES.deadEvery === 3 ? 'out' : identity % TOWN_FIXTURES.flickerEvery === 6 ? 'flicker' : 'steady';
  return {
    colour: TOWN_FIXTURES.hues[(street ?? identity + Math.floor(identity / 7)) % TOWN_FIXTURES.hues.length] ?? TOWN_FIXTURES.hues[0],
    brightness: TOWN_FIXTURES.levels[(identity * 3 + Math.floor(identity / 5)) % TOWN_FIXTURES.levels.length] ?? 1,
    condition,
    delay: identity * 1.973 % TOWN_WEATHER.faultyPeriod,
  };
}

export function fixtureOutput(profile: LampProfile, seconds: number): number {
  if (profile.condition === 'out') return 0;
  return profile.brightness * (profile.condition === 'flicker' ? faultyLamp(seconds, profile.delay) : 1);
}
