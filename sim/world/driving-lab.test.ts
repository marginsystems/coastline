import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCitizenSim, createCitizenSimFromRegistry, stepCitizens } from './citizen-sim.ts';
import { CITIZEN_OBS_SIZE } from './citizen-sensors.ts';
import { createDrivingLab, readLabMemory } from './driving-lab.ts';
import { buildWorld } from './world.ts';
import { MALIBU } from './malibu.ts';

const SCENE = { commuterGapMinute: 470, clearOncomingMinute: 484 } as const;

const world = buildWorld(MALIBU);
const city = createCitizenSim(world);
const setup = (lab = createDrivingLab(), minute: number = SCENE.commuterGapMinute) => {
  const sim = createCitizenSimFromRegistry(city.registry, city.crossings);
  sim.lab = lab;
  const hero = { x: -66, z: 117.65, yaw: Math.PI / 2, halfLength: 2.4, speed: 0, radius: 1.15, labPlayer: true };
  let ticks = 0;
  const advance = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 30); i++) {
      const time = ticks++ / 30;
      stepCitizens(sim, world, minute + time, time, 1 / 30, [hero], [hero]);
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

test('ordinary obstacles never train the pass ranking and malformed storage is discarded', () => {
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

test('ordinary driving and stopped traffic teach controls independently of player pass trials', () => {
  const { lab, hero, advance, sim } = setup();
  hero.labPlayer = false;
  const initial = structuredClone(lab.memory);
  advance(3);
  const network = lab.memory.controller;
  assert.ok(network.samples > 0);
  assert.notDeepEqual(network.weights, initial.controller.weights);
  const moving = network.samples;
  let queued = false;
  for (let i = 0; i < 120; i++) {
    advance(0.1);
    for (const driver of sim.active.values()) {
      const reading = lab.controller.reading(driver);
      if (driver.blockedSeconds > 0 && reading?.cmd.brake) queued = true;
    }
  }
  assert.ok(queued);
  assert.ok(network.samples > moving);
  assert.equal(lab.updates, 0);
  lab.freeze(true);
  const saved = structuredClone(network);
  advance(3);
  assert.deepEqual(network, saved);
  assert.equal(readLabMemory(JSON.stringify({ ...lab.memory, controller: { ...saved, weights: [0] } })), null);
  const legacy = readLabMemory(JSON.stringify({ ...lab.memory, controller: undefined }));
  assert.deepEqual(legacy?.controller, initial.controller);
  lab.reset();
  assert.deepEqual(lab.memory, initial);
});

test('one shared controller drives both cruise and player passes and changes all three control outputs', () => {
  const { lab, advance } = setup();
  const baseline = createDrivingLab();
  let steering = false, gas = false, braking = false, passing = false;
  const drive = lab.controller.drive;
  lab.controller.drive = (driver, route, obs, plan, speed, dt, learn) => {
    const before = baseline.controller.drive(driver, route, obs, plan, speed, dt, false);
    const after = drive(driver, route, obs, plan, speed, dt, learn);
    steering ||= Math.abs(after.steer - before.steer) > 0.01;
    gas ||= Math.abs(after.throttle - before.throttle) > 0.02;
    braking ||= Math.abs(after.brake - before.brake) > 0.02;
    passing ||= !!plan.shortLookahead && !!plan.wantBypass && after.throttle > 0 && after.throttle !== plan.cmd.throttle;
    assert.ok(after.brake >= plan.cmd.brake);
    assert.ok(Math.abs(after.steer) <= 0.52);
    assert.ok(!after.brake || after.throttle === 0);
    if (plan.emergencyStop || obs.redLightStop) assert.equal(after.brake, 1);
    return after;
  };
  advance(25);
  assert.deepEqual({ steering, gas, braking, passing }, { steering: true, gas: true, braking: true, passing: true });
});

test('trained controls reduce mean absolute teacher error on a separate frozen Malibu replay', () => {
  const training = setup();
  training.advance(25);
  const trained = createDrivingLab(readLabMemory(JSON.stringify(training.lab.memory)));
  const replay = setup();
  replay.hero.x -= 5;
  replay.lab.freeze(true);
  const baseline = replay.lab.controller.drive;
  let count = 0, cold = 0, warm = 0;
  replay.lab.controller.drive = (driver, route, obs, plan, speed, dt) => {
    const before = baseline(driver, route, obs, plan, speed, dt, false);
    const after = trained.controller.drive(driver, route, obs, plan, speed, dt, false);
    const error = (cmd: typeof before) => (Math.abs(cmd.steer - plan.cmd.steer) / 0.52 +
      Math.abs(cmd.throttle - plan.cmd.throttle) + Math.abs(cmd.brake - plan.cmd.brake)) / 3;
    cold += error(before);
    warm += error(after);
    count++;
    return before;
  };
  replay.advance(25);
  assert.ok(count > 100);
  console.log({ count, cold: cold / count, warm: warm / count });
  assert.ok(warm < cold);
});

test('a learned taste for braking never makes a car brake that did not mean to', () => {
  const memory = createDrivingLab().memory, brakeBias = 20;
  memory.rewards.actor[brakeBias] = 2;
  const { lab, advance } = setup(createDrivingLab(readLabMemory(JSON.stringify(memory))));
  const plain = createDrivingLab();
  lab.freeze(true);
  const drive = lab.controller.drive;
  let rolling = 0, dragging = 0;
  lab.controller.drive = (driver, route, obs, plan, speed, dt) => {
    const cmd = drive(driver, route, obs, plan, speed, dt, false);
    if (plain.controller.drive(driver, route, obs, plan, speed, dt, false).brake === 0) {
      rolling++;
      if (cmd.brake > 0) dragging++;
    }
    return cmd;
  };
  advance(5);
  assert.ok(rolling > 500, `${rolling} rolling steps`);
  assert.equal(dragging, 0);
});

test('a learned dislike of braking brakes properly or not at all', () => {
  const brakeBias = 20, faintest = 0.14, inputs = CITIZEN_OBS_SIZE + 6, hidden = 12, context = 5;
  const eager = createDrivingLab().memory;
  eager.controller.weights[inputs * hidden + (inputs + hidden) * 2 + context] = 1;
  const plain = createDrivingLab(readLabMemory(JSON.stringify(eager)));
  eager.rewards.actor[brakeBias] = -2;
  const { lab, advance } = setup(createDrivingLab(readLabMemory(JSON.stringify(eager))));
  lab.freeze(true);
  const drive = lab.controller.drive;
  let braking = 0, faint = 0;
  lab.controller.drive = (driver, route, obs, plan, speed, dt) => {
    const cmd = drive(driver, route, obs, plan, speed, dt, false);
    if (plan.cmd.brake === 0 && plain.controller.drive(driver, route, obs, plan, speed, dt, false).brake > 0) {
      braking++;
      if (cmd.brake > 0 && cmd.brake < faintest) faint++;
    }
    return cmd;
  };
  advance(3);
  assert.ok(braking > 300, `${braking} braking steps`);
  assert.equal(faint, 0);
});

test('reward feedback changes the actor independently of imitation and charges an impact only once', () => {
  const { sim, lab, advance } = setup();
  advance(2);
  const rl = lab.memory.rewards;
  assert.ok(rl.steps > 0 && rl.actor.some(Boolean) && rl.critic.some(Boolean));
  const actor = rl.actor.slice();
  const teacher = structuredClone(lab.memory.controller);
  const active = [...sim.active.values()].find(a => a.speed > 2 && lab.controller.reading(a));
  assert.ok(active);
  const before = rl.mean;
  lab.impact(active.id);
  lab.impact(active.id);
  assert.equal(rl.impacts, 1);
  assert.ok(rl.mean < before);
  assert.notDeepEqual(rl.actor, actor);
  assert.deepEqual(teacher, lab.memory.controller);
  assert.equal(lab.updates, 0);
  lab.freeze(true);
  const frozen = structuredClone(lab.memory);
  advance(5);
  lab.impact(active.id);
  assert.deepEqual(lab.memory, frozen);
});

test('a crosswise blocker requires a novel width, which persists for a frozen replay and is rechecked', () => {
  const train = setup(undefined, SCENE.clearOncomingMinute);
  const crosswise = { yaw: 0, radius: 0.985, halfLength: 2.55 };
  Object.assign(train.hero, crosswise);
  train.advance(25);
  const memory = train.lab.memory;
  assert.ok(memory.successes.length > 0);
  assert.ok(memory.rewards.path.some(Boolean));
  assert.ok(memory.successes.every(e => Math.abs(e.side) > 3.65 && e.entry !== e.side));
  const saved = readLabMemory(JSON.stringify(memory));
  assert.deepEqual(saved, memory);
  for (const mode of ['fresh', 'trained', 'weights', 'sealed']) {
    const run = setup(createDrivingLab(mode === 'fresh' ? null : structuredClone(saved)), SCENE.clearOncomingMinute);
    Object.assign(run.hero, crosswise);
    if (mode === 'weights') run.lab.memory.successes = [];
    if (mode === 'sealed') run.hero.halfLength = 5;
    run.lab.freeze(true);
    const before = structuredClone(run.lab.memory);
    const attempted = new Set<number>();
    const merged = new Set<number>();
    for (let tick = 0; tick < 250; tick++) {
      run.advance(0.1);
      for (const a of run.sim.active.values()) {
        if (a.pass?.entry !== undefined) attempted.add(a.id);
        if (attempted.has(a.id) && !a.pass && a.x < run.hero.x - 6 && Math.abs(a.z - run.hero.z) < 0.9) merged.add(a.id);
      }
    }
    if (mode === 'trained' || mode === 'weights') assert.ok(merged.size > 0);
    else assert.equal(attempted.size, 0);
    assert.deepEqual(run.lab.memory, before);
  }
});

test('repeat migrates preset totals and rejects malformed reward weights and trajectories', () => {
  const { memory } = createDrivingLab();
  const old = { controller: memory.controller, weights: Array(16).fill(0), attempts: [1, 3, 2, 0], passed: 4, contacts: 1 };
  const migrated = readLabMemory(JSON.stringify(old));
  assert.deepEqual(migrated?.attempts, [3, 3]);
  assert.equal(migrated?.passed, 4);
  assert.equal(migrated?.contacts, 1);
  assert.equal(readLabMemory(JSON.stringify({ ...memory, rewards: { ...memory.rewards, actor: [] } })), null);
  assert.equal(readLabMemory(JSON.stringify({ ...memory, successes: [{ side: 200 }] })), null);
});
