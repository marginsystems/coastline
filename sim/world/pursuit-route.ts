import { clamp } from '../math.ts';
import { buildGraph, findRoute, spotNear, type RoadGraph, type Route } from './gps.ts';
import { pushOutOfBlocks, type World } from './world.ts';
import { VEHICLES } from './vehicle-contact.ts';

const NAV = {
  replan: 0.65, direct: 32, clearanceStep: 1.6, lead: 0.48, minLook: 6, maxLook: 15,
  cornerCos: 0.86, turnSpeed: 7, braking: 15, turnMargin: 8, routeScan: 65, maxDetour: 1.8,
} as const;

const graphs = new WeakMap<World, RoadGraph>();
type Point = { x: number; z: number };
export type PursuitPlan = { route: Route | null; remaining: number; index: number };


export function pursuitRoute(world: World, from: Point, to: Point) {
  const start = spotNear(world, from.x, from.z), goal = spotNear(world, to.x, to.z);
  if (!start || !goal) return null;
  let graph = graphs.get(world);
  if (!graph) {
    graph = buildGraph(world);
    graphs.set(world, graph);
  }
  return findRoute(graph, start, goal);
}

export function interceptRoute(world: World, from: Point, to: Point, range: number) {
  const gap = Math.hypot(to.x - from.x, to.z - from.z);
  if (gap > range) return null;
  const route = pursuitRoute(world, from, to);
  return route && route.metres <= Math.min(range, NAV.maxDetour * gap + NAV.direct) ? route : null;
}

function clear(world: World, from: Point, to: Point, gap: number) {
  for (let d = NAV.clearanceStep; d < gap; d += NAV.clearanceStep) {
    const t = d / gap;
    if (pushOutOfBlocks(world, from.x + (to.x - from.x) * t, from.z + (to.z - from.z) * t,
      VEHICLES.cruiser.halfWidth, 0, VEHICLES.cruiser.height)) return false;
  }
  return true;
}

export function pursuitTarget(world: World, cop: Point & { speed: number; plan?: PursuitPlan }, goal: Point, speed: number, dt: number) {
  const gap = Math.hypot(goal.x - cop.x, goal.z - cop.z);
  let plan = cop.plan;
  if (!plan || (plan.remaining -= dt) <= 0) {
    const direct = gap <= NAV.direct && clear(world, cop, goal, gap);
    plan = { route: direct ? null : pursuitRoute(world, cop, goal), index: 0, remaining: NAV.replan };
    cop.plan = plan;
  }
  const points = plan.route?.points;
  if (!points?.length) return { ...goal, speed };
  const distance = ([x, z]: readonly [number, number]) => Math.hypot(x - cop.x, z - cop.z);
  while (plan.index + 1 < points.length) {
    const here = points[plan.index], next = points[plan.index + 1];
    if (!here || !next || distance(next) > distance(here)) break;
    plan.index++;
  }
  const look = clamp(cop.speed * NAV.lead, NAV.minLook, NAV.maxLook);
  let target = points[plan.index];
  for (let i = plan.index; i < points.length; i++) {
    const b = points[i], a = points[i - 1], c = points[i + 1];
    if (!b || distance(b) > NAV.routeScan) break;
    if (!target || distance(target) < look) target = b;
    if (!a || !c) continue;
    const dx = b[0] - a[0], dz = b[1] - a[1], ex = c[0] - b[0], ez = c[1] - b[1];
    if (dx * ex + dz * ez < NAV.cornerCos * Math.hypot(dx, dz) * Math.hypot(ex, ez)) {
      speed = Math.min(speed, Math.sqrt(NAV.turnSpeed ** 2 + 2 * NAV.braking * Math.max(0, distance(b) - NAV.turnMargin)));
    }
  }
  if (!target || (target === points.at(-1) && distance(target) < NAV.minLook)) return { ...goal, speed };
  return { x: target[0], z: target[1], speed };
}
