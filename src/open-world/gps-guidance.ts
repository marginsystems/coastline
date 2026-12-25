import { findRoute, spotNear, type RoadGraph, type Route } from '../../sim/world/gps.ts';
import { roadPointAt, type Road } from '../../sim/world/roads.ts';
import type { World } from '../../sim/world/world.ts';
import { withOffRoadLeg } from './garage-destinations.ts';

const GUIDANCE = {
  minimumLegMetres: 0.5,
  minTurnDegrees: 30,
  reverseCosine: -0.7,
  alignedCosine: 0.77,
  shoulderMetres: 3,
} as const;

interface Leg {
  readonly road: Road;
  readonly from: number;
  readonly until: number;
}

interface Heading {
  readonly x: number;
  readonly z: number;
}

export type GpsCue =
  | { readonly kind: 'left' | 'right'; readonly road: string; readonly metres: number; readonly x: number; readonly z: number }
  | { readonly kind: 'reverse'; readonly road: string };

interface Guidance {
  readonly heading: Heading;
  readonly road: string;
  readonly turn: GpsCue | null;
  readonly junction: { readonly x: number; readonly z: number } | null;
}

export interface GpsRoute extends Route {
  readonly guidance: Guidance | null;
}

function direction(leg: Leg, at: number): Heading {
  const pt = roadPointAt(leg.road, at);
  const sign = Math.sign(leg.until - leg.from);
  return { x: pt.tx * sign, z: pt.tz * sign };
}

function nextTurn(legs: readonly Leg[]): GpsCue | null {
  let metres = 0;
  for (let i = 1; i < legs.length; i++) {
    const before = legs[i - 1], after = legs[i];
    if (!before || !after) continue;
    metres += Math.abs(before.until - before.from);
    if (before.road === after.road) continue;
    const incoming = direction(before, before.until), outgoing = direction(after, after.from);
    const cross = incoming.x * outgoing.z - incoming.z * outgoing.x;
    const dot = incoming.x * outgoing.x + incoming.z * outgoing.z;
    const angle = Math.atan2(cross, dot) * 180 / Math.PI;
    if (Math.abs(angle) < GUIDANCE.minTurnDegrees) continue;
    const { x, z } = roadPointAt(after.road, after.from);
    return { kind: angle > 0 ? 'right' : 'left', road: after.road.name, metres, x, z };
  }
  return null;
}

export function planGpsRoute(world: World, graph: RoadGraph, x: number, z: number, target: { x: number; z: number }): GpsRoute {
  const start = spotNear(world, x, z);
  const goal = spotNear(world, target.x, target.z);
  const legs: Leg[] = [];
  const path = start && goal ? findRoute(graph, start, goal, 0, (road, from, until) => {
    if (Math.abs(until - from) >= GUIDANCE.minimumLegMetres) legs.push({ road, from, until });
  }) : null;
  const route = withOffRoadLeg(path, x, z, target);
  if (!route) return { points: [[x, z], [target.x, target.z]], metres: Math.hypot(target.x - x, target.z - z), guidance: null };
  const first = legs[0], origin = route.points[0];
  if (!first || !origin || route.points.length <= 2 || Math.hypot(origin[0] - x, origin[1] - z) > first.road.halfWidth + GUIDANCE.shoulderMetres) {
    return { ...route, guidance: null };
  }
  const joinsNow = legs.length > 1 && Math.abs(first.until - first.from) <= first.road.halfWidth;
  if (joinsNow) legs.shift();
  const lead = legs[0] ?? first;
  const atJunction = joinsNow || graph.anchors.get(lead.road)?.some((a) => Math.abs(a.s - lead.from) <= lead.road.halfWidth);
  return {
    ...route,
    guidance: {
      heading: direction(lead, lead.from),
      road: lead.road.name,
      turn: nextTurn(legs),
      junction: atJunction ? roadPointAt(lead.road, lead.from) : null,
    },
  };
}

export function drivingCue(route: GpsRoute, yaw: number): GpsCue | null {
  if (!route.guidance) return null;
  const { heading, road, turn, junction } = route.guidance;
  const dx = Math.sin(yaw), dz = Math.cos(yaw);
  const facing = heading.x * dx + heading.z * dz;
  if (facing < GUIDANCE.reverseCosine) return { kind: 'reverse', road };
  if (junction && facing < GUIDANCE.alignedCosine) {
    const cross = dx * heading.z - dz * heading.x;
    return { kind: cross > 0 ? 'right' : 'left', road, metres: 0, x: junction.x, z: junction.z };
  }
  return turn;
}
