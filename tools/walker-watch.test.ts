import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MALIBU } from '../sim/world/malibu.ts';
import { buildWorld, shoreAt } from '../sim/world/world.ts';
import { createWatcher, FAULTS, summary, WATCH, watchLocals, worstCases, type FaultKind, type ParkedCar, type Person } from './walker-watch.ts';

const world = buildWorld(MALIBU);
const pavement = { name: 'pavement', x: -8, z: 40 }, shore = { name: 'shore', x: 0, z: shoreAt(world.map, 0) - 10 };
const lamp = world.lampPosts.find((post) => Math.hypot(post.x, post.z) < 200) ?? { x: 0, z: 0 };
const SECONDS = 4;

type Scene = (at: number) => readonly Partial<Person>[];

function faultsOf(scene: Scene, spot: { readonly name: string; readonly x: number; readonly z: number } = pavement, cars: readonly ParkedCar[] = []) {
  const watcher = createWatcher(world, spot);
  for (let i = 0; i < SECONDS / WATCH.dt; i++) {
    const people = scene(i * WATCH.dt).map((person, id): Person => ({ id, x: spot.x, z: spot.z, yaw: 0, walking: false, where: 'outside', doing: 'test', ...person }));
    watcher.look(people, cars, 720 + i * WATCH.dt, WATCH.dt);
  }
  return watcher.faults;
}

const kinds = (...args: Parameters<typeof faultsOf>): FaultKind[] => [...new Set(faultsOf(...args).map((fault) => fault.kind))];
const stroll: Scene = (at) => [{ z: pavement.z + at * 1.5, walking: true }];

test('a person strolling along the pavement or standing still raises nothing', () => {
  assert.deepEqual(kinds(stroll), []);
  assert.deepEqual(kinds(() => [{}]), []);
});

test('each fault is seen on its own', () => {
  const scenes: readonly (readonly [FaultKind, Parameters<typeof faultsOf>])[] = [
    ['wall', [() => [{}], { name: 'lamp', x: lamp.x, z: lamp.z }]],
    ['water', [() => [{ z: shore.z + 14 }], shore]],
    ['marching', [() => [{ walking: true }]]],
    ['flipping', [(at) => [{ yaw: Math.sin(at * 12) * 0.5 }]]],
    ['jump', [(at) => [{ z: pavement.z + (at > 2 ? 9 : 0) }]]],
    ['overlap', [() => [{}, { x: pavement.x + 0.1 }]]],
    ['car', [stroll, pavement, [{ x: pavement.x, z: pavement.z + 3, yaw: 0 }]]],
    ['lane', [() => [{ x: 0 }]]],
    ['appear', [(at) => (at > 3 ? [{}] : [])]],
    ['vanish', [(at) => (at > 3 ? [] : [{}])]],
  ];
  assert.deepEqual(scenes.map(([kind]) => kind).sort(), [...FAULTS].sort());
  for (const [kind, scene] of scenes) assert.deepEqual(kinds(...scene), [kind], kind);
});

test('doors, cars and death let people go, open street does not', () => {
  const door = world.doors.defs.find((def) => def.y < 1) ?? { x: 0, z: 0 }, street = { name: 'door', x: door.x, z: door.z };
  const leaving = (where: Person['where']): Scene => (at) => [{ where: at > 2 ? where : 'outside' }];
  assert.ok(!kinds(leaving('indoors'), street).includes('vanish'));
  assert.deepEqual(kinds(leaving('driving')), []);
  assert.deepEqual(kinds(leaving('down')), []);
  assert.deepEqual(kinds((at) => [{ where: at > 2 ? 'outside' : 'down' }]), ['appear']);
  assert.deepEqual(kinds(leaving('indoors'), { name: 'sand', x: 0, z: shore.z }), ['vanish']);
});

test('one long fault counts once for each person in it, with its length and place in the report', () => {
  const faults = faultsOf(() => [{}, { x: pavement.x + 0.1 }]);
  assert.deepEqual(faults.map(({ id }) => id), [0, 1]);
  assert.ok(Math.abs((faults[0]?.seconds ?? 0) - SECONDS) < 0.1, String(faults[0]?.seconds));
  assert.match(summary(faults).find((line) => line.startsWith('overlap')) ?? '', /overlap +2 +2 +8\.0 +2/);
  assert.match(worstCases(faults)[0] ?? '', /overlap +Mon 12:00 person +0 test +at -8\.0, 40\.0 \(pavement\) 4\.0 s/);
});

test('the armed locals can be watched in the full game', () => {
  const faults = watchLocals(world, { name: 'locals', x: -200, z: 180 }, 0.05);
  assert.equal(faults.filter(({ kind }) => kind === 'water' || kind === 'vanish').length, 0);
});
