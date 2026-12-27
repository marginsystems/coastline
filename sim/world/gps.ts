import { mod } from '../math.ts';
import { roadSample, type Road } from './roads.ts';
import { nearestRoadTo, type World } from './world.ts';

export interface RoadSpot {
  readonly road: Road;
  readonly s: number;
}

interface Edge {
  readonly to: number;
  readonly road: Road;
  readonly from: number;
  readonly until: number;
  readonly metres: number;
  readonly cost: number;
}

interface Anchor {
  readonly road: Road;
  readonly s: number;
  readonly node: number;
}

export interface RoadGraph {
  readonly nodes: readonly { readonly x: number; readonly z: number }[];
  readonly edges: readonly (readonly Edge[])[];
  readonly anchors: ReadonlyMap<Road, readonly Anchor[]>;
}

export interface Route {
  readonly points: readonly (readonly [number, number])[];
  readonly metres: number;
}

export const GPS = {
  junctionSnap: 1,
  pointEveryMetres: 6,
  arrivedMetres: 25,
  cutThroughCost: 3,
} as const;

const keyOf = (x: number, z: number): string => `${Math.round(x / GPS.junctionSnap)},${Math.round(z / GPS.junctionSnap)}`;

function meetingAt(road: Road, x: number, z: number): number | null {
  let nearest = road.halfWidth ** 2, at: number | null = null;
  for (const sample of road.samples) {
    const gap = (sample.x - x) ** 2 + (sample.z - z) ** 2;
    if (gap < nearest) {
      nearest = gap;
      at = sample.s;
    }
  }
  return at;
}

function joinIslands(anchors: ReadonlyMap<Road, Anchor[]>, nodes: RoadGraph['nodes'], sharedBy: (x: number, z: number) => number): ReadonlySet<Road> {
  const connected = ({ node }: Anchor): boolean => {
    const at = nodes[node];
    return at !== undefined && sharedBy(at.x, at.z) > 1;
  };
  const islands = [...anchors].filter(([road, list]) => !road.closed && !list.some(connected));
  const ends = islands.flatMap(([, list]) => [list[0], list[list.length - 1]]);
  for (const end of ends) {
    const at = end && nodes[end.node];
    if (!at) continue;
    for (const [other, joined] of anchors) {
      if (other === end.road) continue;
      const s = meetingAt(other, at.x, at.z);
      if (s !== null) joined.push({ road: other, s, node: end.node });
    }
  }
  for (const list of anchors.values()) list.sort((a, b) => a.s - b.s);
  return new Set(islands.map(([road]) => road));
}

const roadGraphs = new WeakMap<World, RoadGraph>();

export function roadGraphFor(world: World): RoadGraph {
  let graph = roadGraphs.get(world);
  if (!graph) {
    graph = buildGraph(world);
    roadGraphs.set(world, graph);
  }
  return graph;
}

export function buildGraph(world: World): RoadGraph {
  const counts = new Map<string, number>();
  for (const layout of world.map.roads) {
    const seen = new Set<string>();
    for (const [x, z] of layout.points) seen.add(keyOf(x, z));
    for (const key of seen) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const sharedBy = (x: number, z: number): number => counts.get(keyOf(x, z)) ?? 0;
  const nodes: { x: number; z: number }[] = [];
  const ids = new Map<string, number>();
  const nodeAt = (x: number, z: number): number => {
    const key = keyOf(x, z);
    const known = ids.get(key);
    if (known !== undefined) return known;
    ids.set(key, nodes.length);
    nodes.push({ x, z });
    return nodes.length - 1;
  };
  const anchors = new Map<Road, Anchor[]>();
  world.map.roads.forEach((layout, r) => {
    const road = world.roads[r];
    if (!road) return;
    const list: Anchor[] = [];
    layout.points.forEach(([x, z], i) => {
      const end = !layout.closed && (i === 0 || i === layout.points.length - 1);
      if (!end && sharedBy(x, z) < 2) return;
      list.push({ road, s: road.controlAt[i] ?? 0, node: nodeAt(x, z) });
    });
    anchors.set(road, list);
  });
  const islands = joinIslands(anchors, nodes, sharedBy);
  const edges: Edge[][] = nodes.map(() => []);
  const link = (a: Anchor, b: Anchor, until: number): void => {
    const metres = Math.abs(until - a.s);
    const cost = metres * (islands.has(a.road) ? GPS.cutThroughCost : 1);
    edges[a.node]?.push({ to: b.node, road: a.road, from: a.s, until, metres, cost });
    edges[b.node]?.push({ to: a.node, road: a.road, from: until, until: a.s, metres, cost });
  };
  for (const [road, list] of anchors) {
    for (let i = 0; i < list.length - 1; i++) {
      const a = list[i], b = list[i + 1];
      if (a && b) link(a, b, b.s);
    }
    const first = list[0], last = list[list.length - 1];
    if (road.closed && first && last && list.length > 1) link(last, first, first.s + road.length);
  }
  return { nodes, edges, anchors };
}

function sideAnchors(graph: RoadGraph, spot: RoadSpot): { before: Anchor; beforeAt: number; after: Anchor; afterAt: number } | null {
  const list = graph.anchors.get(spot.road);
  if (!list || list.length === 0) return null;
  const road = spot.road;
  for (let i = 0; i < list.length; i++) {
    const a = list[i], b = list[i + 1];
    if (a && b && spot.s >= a.s && spot.s <= b.s) return { before: a, beforeAt: a.s, after: b, afterAt: b.s };
  }
  const first = list[0], last = list[list.length - 1];
  if (!first || !last) return null;
  if (road.closed) return spot.s > last.s ? { before: last, beforeAt: last.s, after: first, afterAt: first.s + road.length } : { before: last, beforeAt: last.s - road.length, after: first, afterAt: first.s };
  return spot.s < first.s ? { before: first, beforeAt: first.s, after: first, afterAt: first.s } : { before: last, beforeAt: last.s, after: last, afterAt: last.s };
}

type VisitLeg = (road: Road, from: number, until: number) => void;

function walk(road: Road, from: number, until: number, into: [number, number][], visit?: VisitLeg): void {
  const metres = Math.abs(until - from);
  if (metres > 0) visit?.(road, from, until);
  const steps = Math.max(1, Math.ceil(metres / GPS.pointEveryMetres));
  for (let k = 0; k <= steps; k++) {
    const s = from + ((until - from) * k) / steps;
    const sample = roadSample(road, Math.round(s / road.spacing));
    const last = into[into.length - 1];
    if (last && last[0] === sample.x && last[1] === sample.z) continue;
    into.push([sample.x, sample.z]);
  }
}

export function spotNear(world: World, x: number, z: number): RoadSpot | null {
  const hit = nearestRoadTo(world, x, z);
  return hit ? { road: hit.road, s: roadSample(hit.road, hit.index).s } : null;
}

export function findRoute(graph: RoadGraph, start: RoadSpot, goal: RoadSpot, arrivalDirection = 0, visit?: VisitLeg): Route | null {
  const a = sideAnchors(graph, start), b = sideAnchors(graph, goal);
  if (!a || !b) return null;
  const count = graph.nodes.length;
  const dist = new Float64Array(count).fill(Number.POSITIVE_INFINITY);
  const via = new Array<{ readonly edge: Edge; readonly prev: number } | null>(count).fill(null);
  const done = new Uint8Array(count);
  const startLegs = [{ node: a.before.node, cost: Math.abs(start.s - a.beforeAt), from: start.s, until: a.beforeAt }, { node: a.after.node, cost: Math.abs(a.afterAt - start.s), from: start.s, until: a.afterAt }];
  const firstLeg = new Map<number, { from: number; until: number }>();
  for (const leg of startLegs) {
    if (leg.cost < (dist[leg.node] ?? Number.POSITIVE_INFINITY)) {
      dist[leg.node] = leg.cost;
      firstLeg.set(leg.node, { from: leg.from, until: leg.until });
    }
  }
  for (;;) {
    let current = -1, best = Number.POSITIVE_INFINITY;
    for (let i = 0; i < count; i++) {
      const d = dist[i] ?? Number.POSITIVE_INFINITY;
      if (!done[i] && d < best) { best = d; current = i; }
    }
    if (current < 0) break;
    done[current] = 1;
    for (const edge of graph.edges[current] ?? []) {
      if (arrivalDirection && edge.road === goal.road && (current === b.before.node && edge.to === b.after.node ||
          current === b.after.node && edge.to === b.before.node)) continue;
      const next = best + edge.cost;
      if (next < (dist[edge.to] ?? Number.POSITIVE_INFINITY)) {
        dist[edge.to] = next;
        via[edge.to] = { edge, prev: current };
        firstLeg.delete(edge.to);
      }
    }
  }
  const goalLegs = [{ node: b.before.node, cost: Math.abs(goal.s - b.beforeAt), from: b.beforeAt }, { node: b.after.node, cost: Math.abs(b.afterAt - goal.s), from: b.afterAt }];
  let arrival: { node: number; from: number; total: number } | null = null;
  for (const leg of goalLegs) {
    if ((goal.s - leg.from) * arrivalDirection < 0) continue;
    const total = (dist[leg.node] ?? Number.POSITIVE_INFINITY) + leg.cost;
    if (!arrival || total < arrival.total) arrival = { node: leg.node, from: leg.from, total };
  }
  const along = goal.s - start.s;
  const half = start.road.length / 2;
  const delta = start.road.closed ? mod(along + half, start.road.length) - half : along;
  const direct = delta * arrivalDirection >= 0 && start.road === goal.road && a.before.node === b.before.node && a.after.node === b.after.node ? Math.abs(delta) : Number.POSITIVE_INFINITY;
  const points: [number, number][] = [];
  if (Number.isFinite(direct) && direct <= (arrival?.total ?? Number.POSITIVE_INFINITY)) {
    walk(start.road, start.s, start.s + delta, points, visit);
    return { points, metres: direct };
  }
  if (!arrival || !Number.isFinite(arrival.total)) return null;
  const chain: Edge[] = [];
  let node = arrival.node;
  for (let guard = 0; guard < count; guard++) {
    const step = via[node];
    if (!step) break;
    chain.unshift(step.edge);
    node = step.prev;
  }
  const surcharge = chain.reduce((sum, edge) => sum + edge.cost - edge.metres, 0);
  const lead = firstLeg.get(node);
  if (lead) walk(start.road, lead.from, lead.until, points, visit);
  for (const edge of chain) walk(edge.road, edge.from, edge.until, points, visit);
  walk(goal.road, arrival.from, goal.s, points, visit);
  return { points, metres: arrival.total - surcharge };
}

export function routeLength(points: readonly (readonly [number, number])[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (a && b) total += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return total;
}
