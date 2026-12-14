import { roadPointAt, type Road } from './roads.ts';

export const STREET_MEETING = {
  cell: 2,
  touch: 1,
  apart: 20,
  stubMetres: 2,
  parallel: 0.2,
} as const;

export interface MeetingRoad {
  readonly road: Road;
  readonly at: number;
}

export type StreetMeeting = readonly [MeetingRoad, MeetingRoad];

const found = new WeakMap<readonly Road[], readonly StreetMeeting[]>();

export function streetMeetings(roads: readonly Road[]): readonly StreetMeeting[] {
  const ready = found.get(roads);
  if (ready) return ready;
  const { cell, touch, apart } = STREET_MEETING;
  const cells = new Map<string, { readonly x: number; readonly z: number; readonly spot: MeetingRoad }[]>();
  const meetings: { readonly pair: StreetMeeting; readonly gap: number }[] = [];
  for (const road of roads) {
    if (road.kind === 'pier') continue;
    const own = road.samples.map(({ x, z }, i) => ({ x, z, spot: { road, at: i * road.spacing } }));
    for (const { x, z, spot } of own) {
      const cx = Math.floor(x / cell), cz = Math.floor(z / cell);
      for (let u = cx - 1; u <= cx + 1; u++) for (let v = cz - 1; v <= cz + 1; v++) {
        for (const other of cells.get(`${u},${v}`) ?? []) {
          const gap = Math.sqrt((other.x - x) ** 2 + (other.z - z) ** 2);
          if (gap > touch) continue;
          const known = meetings.findIndex(({ pair: [a, b] }) => a.road === other.spot.road && b.road === road && Math.abs(a.at - other.spot.at) < apart);
          if (known < 0) meetings.push({ pair: [other.spot, spot], gap });
          else if (gap < (meetings[known]?.gap ?? 0)) meetings[known] = { pair: [other.spot, spot], gap };
        }
      }
    }
    for (const entry of own) {
      const key = `${Math.floor(entry.x / cell)},${Math.floor(entry.z / cell)}`, held = cells.get(key);
      if (held) held.push(entry);
      else cells.set(key, [entry]);
    }
  }
  const result = meetings.map(({ pair }) => pair);
  found.set(roads, result);
  return result;
}

export function armHeading({ road, at }: MeetingRoad, way: 1 | -1): readonly [x: number, z: number] | null {
  const reach = at + way * STREET_MEETING.stubMetres;
  if (!road.closed && (reach < 0 || reach > road.length)) return null;
  const { tx, tz } = roadPointAt(road, at);
  return [tx * way, tz * way];
}

export interface RoadJunction {
  readonly at: number;
  readonly sides: readonly (1 | -1)[];
}

export function junctionsOf(roads: readonly Road[], road: Road): RoadJunction[] {
  return streetMeetings(roads).flatMap(([a, b]): RoadJunction[] => {
    if (a.road !== road && b.road !== road) return [];
    const [here, other] = a.road === road ? [a, b] : [b, a];
    const { nx, nz } = roadPointAt(road, here.at);
    const sides = ([-1, 1] as const).filter((side) => ([-1, 1] as const).some((way) => {
      const arm = armHeading(other, way);
      return arm !== null && (arm[0] * nx + arm[1] * nz) * side > STREET_MEETING.parallel;
    }));
    return [{ at: here.at, sides }];
  }).sort((one, two) => one.at - two.at);
}

export const crossAngle = (a: readonly [number, number], b: readonly [number, number]): number => Math.abs(a[0] * b[1] - a[1] * b[0]);
