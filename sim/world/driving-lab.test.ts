import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCitizenSim, createCitizenSimFromRegistry, stepCitizens } from './citizen-sim.ts';
import { createDrivingLab, readLabMemory } from './driving-lab.ts';
import { buildWorld } from './world.ts';
import { MALIBU } from './malibu.ts';

const world = buildWorld(MALIBU);
const city = createCitizenSim(world);
const setup = () => {
  const sim = createCitizenSimFromRegistry(city.registry, city.crossings);
  const lab = createDrivingLab();
  sim.lab = lab;
  const hero = { x: -66, z: 117.65, yaw: Math.PI / 2, halfLength: 2.4, speed: 0, radius: 1.15, labPlayer: true };
  let ticks = 0;
  const advance = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 30); i++) {
      const time = ticks++ / 30;
      stepCitizens(sim, world, 470 + time, time, 1 / 30, [hero], [hero]);
    }
  };
  return { sim, lab, hero, advance };
};

test('live Colony Road commuters learn from passes, including the next driver', () => {
  const { lab, advance } = setup();
  advance(25);
  assert.ok(lab.memory.passed >= 2);
  assert.equal(lab.memory.contacts, 0);
  assert.equal(lab.updates, lab.memory.passed);
  assert.ok(new Set(lab.history.map(h => h.id)).size >= 2);
  assert.ok(lab.history.every(h => h.change > 0));
  const saved = readLabMemory(JSON.stringify(lab.memory));
  assert.deepEqual(saved, lab.memory);
  const next = createDrivingLab(saved);
  next.freeze(true);
  assert.ok((next.rank(0, 13.5, -1)[0]?.prediction ?? 0) > 0.5);
});

test('contacts change the ranking once, while pausing and resetting cancel pending learning', () => {
  const { lab, advance } = setup();
  advance(7);
  const trial = [...lab.trials.values()][0];
  assert.ok(trial);
  lab.impact(trial.driver.id);
  lab.impact(trial.driver.id);
  assert.equal(lab.updates, 1);
  assert.equal(lab.memory.contacts, 1);
  assert.ok((lab.history[0]?.change ?? 0) < 0);
  assert.notEqual(lab.rank(0, 13.5, -1)[0]?.index, trial.choice.index);
  lab.freeze(true);
  advance(17);
  assert.equal(lab.updates, 1);
  lab.reset();
  assert.equal(lab.updates, 0);
  assert.ok(lab.memory.weights.every(w => w === 0));
});

test('moving the blocker away or removing the citizen cannot earn a successful pass', () => {
  for (const remove of [false, true]) {
    const { lab, sim, hero, advance } = setup();
    advance(7);
    const trial = [...lab.trials.values()][0];
    assert.ok(trial);
    if (remove) sim.active.delete(trial.driver.id);
    else hero.x += 4;
    lab.observe(sim, hero, 1 / 30);
    assert.equal(lab.interrupted, 1);
    assert.equal(lab.updates, 0);
    assert.equal(lab.trials.size, 0);
  }
});

test('ordinary obstacles never train and malformed storage is discarded', () => {
  const { lab, hero, advance } = setup();
  hero.labPlayer = false;
  advance(18);
  assert.equal(lab.updates, 0);
  assert.equal(lab.trials.size, 0);
  for (const raw of ['{}', 'bad', 'null', JSON.stringify({ ...lab.memory, contacts: 1 })]) {
    assert.equal(readLabMemory(raw), null);
  }
});

test('unrelated wall and traffic impulses interrupt a pass without a player penalty', () => {
  const { lab, sim, hero, advance } = setup();
  advance(7);
  const trial = [...lab.trials.values()][0];
  assert.ok(trial);
  trial.driver.shoveTimer = 0.5;
  lab.observe(sim, hero, 1 / 30);
  assert.equal(lab.interrupted, 1);
  assert.equal(lab.memory.contacts, 0);
  assert.equal(lab.updates, 0);
});

test('player overlap is still charged when the driver also receives an impulse', () => {
  const { lab, sim, hero, advance } = setup();
  advance(7);
  const trial = [...lab.trials.values()][0];
  assert.ok(trial);
  Object.assign(trial.driver, { x: hero.x, z: hero.z, shoveTimer: 0.5 });
  lab.observe(sim, hero, 1 / 30);
  assert.equal(lab.memory.contacts, 1);
  assert.equal(lab.updates, 1);
});
