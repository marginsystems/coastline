import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWorld } from '../../sim/world.ts';
import { buildGraph } from '../../sim/world/gps.ts';
import { drivingCue, planGpsRoute } from './gps-guidance.ts';

const city = createWorld();
const world = city.malibu;
const graph = buildGraph(world);
const pier = { x: 700, z: 760 };

test('a southbound driver turns left to go east on Surfrider and right to go west', () => {
  const spawn = city.map.vehicleSpawns[0];
  assert.ok(spawn);
  for (const [x, kind] of [[180, 'left'], [-180, 'right']] as const) {
    const route = planGpsRoute(world, graph, spawn.x, spawn.z, { x, z: 320 });
    const cue = drivingCue(route, spawn.yaw);
    assert.ok(cue && cue.kind === kind);
    assert.equal(cue.road, 'Surfrider St');
    assert.deepEqual([Math.round(cue.x), Math.round(cue.z)], [0, 320]);
    assert.equal(Math.round(cue.metres), Math.round(320 - spawn.z));
    assert.deepEqual(drivingCue(route, spawn.yaw + Math.PI), { kind: 'reverse', road: 'Main Street' });
  }
});

test('guidance counts down to the next turn and skips straight crossings on the way to the pier', () => {
  const approaching = drivingCue(planGpsRoute(world, graph, -2, 310, pier), 0);
  assert.ok(approaching?.kind === 'left');
  assert.equal(Math.round(approaching.metres), 10);
  const eastbound = drivingCue(planGpsRoute(world, graph, 60, 320, pier), Math.PI / 2);
  assert.ok(eastbound?.kind === 'right');
  assert.equal(eastbound.road, 'Rambla Ave');
  assert.equal(Math.round(eastbound.metres), 340);
  assert.equal(drivingCue(planGpsRoute(world, graph, 700, 569, pier), 0), null);
});

test('following the switchbacks of Latigo Canyon Road needs no turn at a bend', () => {
  const route = planGpsRoute(world, graph, -480, -150, { x: -900, z: -10 });
  assert.ok(route.metres > 700);
  assert.equal(route.guidance?.road, 'Latigo Canyon Road');
  assert.equal(drivingCue(route, -Math.PI / 2), null);
});

test('a distant road, an off-road shortcut and a disconnected pin do not invent driving cues', () => {
  const distant = planGpsRoute(world, graph, 98, 219, pier);
  assert.ok(distant.points.length > 2);
  assert.equal(drivingCue(distant, 0), null);
  const shortcut = planGpsRoute(world, graph, 0, 220, { x: 60, z: 225 });
  assert.deepEqual(shortcut.points, [[0, 220], [60, 225]]);
  assert.equal(drivingCue(shortcut, Math.PI), null);
  const direct = planGpsRoute(world, { ...graph, anchors: new Map() }, 0, 220, pier);
  assert.deepEqual(direct.points, [[0, 220], [pier.x, pier.z]]);
  assert.equal(direct.metres, Math.hypot(pier.x, pier.z - 220));
  assert.equal(drivingCue(direct, Math.PI), null);
});

test('the turn stays visible inside a junction until the car faces the exit', () => {
  for (const z of [316, 319, 320, 321]) {
    const route = planGpsRoute(world, graph, -2, z, pier);
    const cue = drivingCue(route, 0);
    assert.equal(cue?.kind, 'left');
    assert.equal(cue?.road, 'Surfrider St');
    const aligned = drivingCue(route, Math.PI / 2);
    assert.equal(aligned?.kind, 'right');
    assert.equal(aligned?.road, 'Rambla Ave');
  }
  const straight = planGpsRoute(world, graph, -2, 320, { x: 0, z: 470 });
  assert.equal(drivingCue(straight, 0), null);
});
