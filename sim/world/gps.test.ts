import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildGraph, findRoute, routeLength, spotNear, type Route } from './gps.ts';
import { MALIBU } from './malibu.ts';
import { buildWorld } from './world.ts';

const TUNE = { longestJump: 12 } as const;

const world = buildWorld(MALIBU);
const graph = buildGraph(world);

function routeBetween(from: readonly [number, number], to: readonly [number, number]): Route {
  const start = spotNear(world, from[0], from[1]), goal = spotNear(world, to[0], to[1]);
  assert.ok(start && goal);
  const route = findRoute(graph, start, goal);
  assert.ok(route, `no route from ${from.join()} to ${to.join()}`);
  return route;
}

function longestJump({ points }: Route): number {
  let longest = 0;
  points.forEach(([x, z], i) => {
    const before = points[i - 1];
    if (before) longest = Math.max(longest, Math.hypot(x - before[0], z - before[1]));
  });
  return longest;
}

function roadsAlong({ points }: Route): Set<string> {
  return new Set(points.map(([x, z]) => spotNear(world, x, z)?.road.id ?? 'none'));
}

test('every node of the road graph is reachable from the first', () => {
  const reached = new Set([0]);
  for (const node of reached) for (const edge of graph.edges[node] ?? []) reached.add(edge.to);
  assert.equal(reached.size, graph.nodes.length);
});

test('anchors run in order along every road', () => {
  for (const [road, list] of graph.anchors) {
    list.forEach((anchor, i) => assert.ok(anchor.s >= (list[i - 1]?.s ?? 0), `${road.id} anchor ${i} is out of order`));
  }
});

test('Overlook Drive reaches the coast road without leaving the asphalt', () => {
  const route = routeBetween([625, -555], [-52, 518]);
  assert.ok(roadsAlong(route).has('overlook'));
  assert.ok(longestJump(route) <= TUNE.longestJump, `jump of ${longestJump(route).toFixed(1)} m`);
});

test('an island street joins the avenues at both of its ends', () => {
  const west = routeBetween([450, -546], [400, -500]);
  assert.deepEqual([...roadsAlong(west)].sort(), ['avenue-400', 'overlook']);
  assert.ok(west.metres < 120, `took ${west.metres.toFixed(0)} m`);
  const east = routeBetween([1060, -573], [1100, -540]);
  assert.deepEqual([...roadsAlong(east)].sort(), ['heron', 'overlook']);
  assert.ok(east.metres < 100, `took ${east.metres.toFixed(0)} m`);
});

test('through traffic does not cut along an island street', () => {
  const route = routeBetween([400, -520], [1100, -560]);
  assert.ok(!roadsAlong(route).has('overlook'));
  assert.ok(longestJump(route) <= TUNE.longestJump);
});

test('a forced cut-through still reports the distance driven', () => {
  const route = routeBetween([400, -544], [1100, -575]);
  assert.ok(Math.abs(route.metres / routeLength(route.points) - 1) < 0.01);
});

test('visiting each driven leg preserves direct and multi-road paths and their distances', () => {
  const start = spotNear(world, 0, 220);
  assert.ok(start);
  for (const [x, z, roads] of [[0, 260, ['Main Street']], [150, 320, ['Main Street', 'Surfrider St']]] as const) {
    const goal = spotNear(world, x, z);
    assert.ok(goal);
    const visited: string[] = [];
    let metres = 0;
    const route = findRoute(graph, start, goal, 0, (road, from, until) => {
      visited.push(road.name);
      metres += Math.abs(until - from);
    });
    assert.ok(route);
    assert.deepEqual(route, findRoute(graph, start, goal));
    assert.deepEqual(visited, roads);
    assert.ok(Math.abs(route.metres - metres) < 1e-6);
  }
});
