import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCoastlineSim } from './game.ts';
import { createRng } from './rng.ts';
import { clearHeat, copWitnesses, sightRange, stepPolice, type Cop } from './world/police.ts';
import { applyCombatDamage } from './combat.ts';
import { BTN } from './input.ts';
import { MOVE } from './player.ts';
import { nearestRoadTo } from './world/world.ts';
import { DT } from './clock.ts';

const SCENE = { x: 2, z: 183, parkedAt: 175, farX: -1100, farZ: 150, spareId: 40 } as const;

function shootout(id?: number) {
  const sim = createCoastlineSim({ seed: 4242, traffic: [], startInCar: false });
  sim.bots.length = 0;
  const p = sim.primaryHuman().player;
  const first = sim.police.cops[0];
  assert.ok(first);
  const cop: Cop = id === undefined ? first : { ...first, id };
  if (id !== undefined) sim.police.cops.push(cop);
  const stand = (x: number, z: number) => Object.assign(p, { x, z, y: sim.world.groundAt(x, z), vx: 0, vz: 0, yaw: Math.PI });
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < seconds * sim.tickHz; i++) {
      Object.assign(p, { hp: MOVE.maxHp, shield: MOVE.maxShield, alive: true, ragdoll: null });
      sim.step(new Map([[1, { b: BTN.ACTIVE, yaw: Math.PI, pitch: 0 }]]));
      each?.();
    }
  };
  const crew = () => sim.street.patrols.units.get(cop)?.officers ?? [];
  const shoot = (index: number) => {
    const actor = crew()[index];
    assert.ok(actor);
    applyCombatDamage(1, 'Driver', actor, 400, 'AR', false, sim.vehicles, sim.loot, () => {}, [], p.x, p.z, false, sim.world);
    assert.equal(actor.player.alive, false);
    return actor;
  };
  stand(SCENE.x, SCENE.z);
  const beat = nearestRoadTo(sim.world.malibu, SCENE.x, SCENE.parkedAt);
  assert.ok(beat);
  Object.assign(cop, { mode: 'chase', x: SCENE.x, z: SCENE.parkedAt, yaw: 0, speed: 0, road: beat.road, s: beat.index * beat.road.spacing });
  sim.police.heat.level = 1;
  run(4);
  assert.ok(crew().every((a) => a.player.mode.kind === 'on-foot'), 'both officers must have stepped out');
  return { sim, p, cop, crew, shoot, stand, run };
}

test('a patrol cruiser whose crew was shot stays put in view and goes back on patrol with a new crew once out of sight', () => {
  const { sim, p, cop, crew, shoot, stand, run } = shootout();
  const bodies = [shoot(0), shoot(1)];
  clearHeat(sim.police, sim.world.malibu, p);
  const at = { x: cop.x, z: cop.z };
  run(20);
  assert.ok(Math.hypot(cop.x - at.x, cop.z - at.z) < 1, 'an empty cruiser must not drive off');
  assert.deepEqual(crew(), bodies, 'bodies stay where the player can see them');
  assert.equal(copWitnesses(sim.police, p.x, p.z, 30), false, 'an empty cruiser sees nothing');
  stand(SCENE.farX, SCENE.farZ);
  run(1);
  assert.equal(cop.mode, 'patrol');
  assert.ok(crew().length === 2 && crew().every((a) => a.player.alive && a.player.mode.kind === 'driving'));
  assert.equal(new Set([...bodies, ...crew()].map((officer) => officer.id)).size, 4);
  let driven = 0, last = { x: cop.x, z: cop.z };
  run(10, () => {
    driven += Math.hypot(cop.x - last.x, cop.z - last.z);
    last = { x: cop.x, z: cop.z };
  });
  assert.ok(driven > 60, `expected the cruiser back on its beat, drove ${driven.toFixed(1)} m`);
});

test('a cruiser back from a wreck carries a new crew', () => {
  const { cop, crew, stand, run } = shootout();
  Object.assign(cop, { mode: 'wrecked', health: 0, wreckSeconds: 0 });
  run(1);
  stand(SCENE.farX, SCENE.farZ);
  run(26);
  assert.equal(cop.mode, 'patrol');
  assert.ok(crew().length === 2 && crew().every((a) => a.player.alive && a.player.mode.kind === 'driving'));
});

test('an abandoned cruiser stops counting as a chaser so another one takes over', () => {
  const { sim, cop, shoot, run } = shootout();
  sim.police.cops.splice(0, sim.police.cops.length, cop);
  shoot(0);
  run(1, () => { sim.police.heat.evadeSeconds = 0; });
  assert.equal(sim.police.cops.length, 1, 'one living officer still holds the chase');
  shoot(1);
  run(2, () => { sim.police.heat.evadeSeconds = 0; });
  assert.ok(sim.police.cops.some((c) => c !== cop && c.mode === 'chase'), 'a replacement must join the chase');
  assert.equal(sim.police.cops.includes(cop), true, 'the empty cruiser stays while the player looks at it');
});

test('an abandoned reinforcement cruiser is removed only after the player lost sight of it', () => {
  const { sim, p, cop, shoot, stand, run } = shootout(SCENE.spareId);
  shoot(0);
  shoot(1);
  clearHeat(sim.police, sim.world.malibu, p);
  run(5);
  assert.ok(sim.police.cops.includes(cop));
  stand(SCENE.farX, SCENE.farZ);
  run(1);
  assert.equal(sim.police.cops.includes(cop), false);
  assert.equal(sim.street.patrols.units.has(cop), false);
});

test('a surviving passenger takes the wheel, drives off and has a partner again on patrol', () => {
  const { sim, p, cop, crew, shoot, stand, run } = shootout();
  const driver = crew()[0], partner = crew()[1];
  assert.ok(driver && partner && driver.side === 1 && partner.side === -1);
  shoot(0);
  clearHeat(sim.police, sim.world.malibu, p);
  run(12);
  assert.equal(partner.side, 1, 'the survivor sits behind the wheel');
  assert.equal(partner.player.mode.kind, 'driving');
  assert.equal(cop.deployed, false);
  assert.ok(crew().includes(driver), 'the body stays while the player stands next to it');
  stand(SCENE.farX, SCENE.farZ);
  run(20);
  assert.equal(cop.mode, 'patrol');
  assert.ok(crew().length === 2 && crew().every((a) => a.player.alive && a.player.mode.kind === 'driving'));
});

test('a room cruiser the server keeps driving gets a new crew out of sight without being moved', () => {
  const { sim, cop, crew, shoot, stand, run } = shootout();
  sim.police.report = () => {};
  shoot(0);
  shoot(1);
  run(2);
  assert.ok(crew().every((a) => !a.player.alive));
  const at = { x: cop.x, z: cop.z, mode: cop.mode };
  stand(SCENE.x + sightRange(5) * 2, SCENE.z);
  run(1);
  assert.deepEqual({ x: cop.x, z: cop.z, mode: cop.mode }, at);
  assert.ok(crew().length === 2 && crew().every((a) => a.player.alive && a.player.mode.kind === 'driving'));
});

test('wrecking a police cruiser kills and ragdoll-launches seated officers while sparing officers already on foot', () => {
  const sim = createCoastlineSim({ seed: 42, startInCar: true });
  sim.street.refresh(true);
  const unit = Array.from(sim.street.patrols.units.values())[0];
  assert.ok(unit, 'expected at least one assigned patrol unit');
  assert.equal(unit.officers.length, 2);
  const [driver, passenger] = unit.officers;
  assert.ok(driver && passenger);

  passenger.player.mode = { kind: 'on-foot' };
  passenger.player.x = unit.cop.x + 8;
  passenger.player.z = unit.cop.z + 8;

  unit.cop.mode = 'wrecked';
  unit.cop.health = 0;
  const killedIds: number[] = [];
  const events: ReturnType<typeof sim.step> = [];
  sim.street.patrols.step(
    sim.primaryHuman(),
    sim.street.fleet,
    sim.vehicles,
    sim.loot,
    createRng(7),
    (_k, victim) => killedIds.push(victim),
    events,
  );

  assert.equal(driver.player.alive, false, 'officer still inside exploding cruiser must die');
  assert.equal(driver.player.hp, 0);
  assert.equal(driver.player.mode.kind, 'on-foot');
  assert.ok(driver.player.ragdoll !== null, 'officer killed by cruiser explosion must launch into ragdoll');
  assert.ok(killedIds.includes(driver.id), 'elimination callback must fire for killed occupant');
  assert.equal(passenger.player.alive, true, 'officer already on foot outside must remain alive');
});

test('officers who are outside when their cruiser blows up keep chasing and shooting', () => {
  const { sim, p, cop, crew, stand } = shootout();
  Object.assign(cop, { mode: 'wrecked', health: 0, wreckSeconds: 0 });
  stand(SCENE.x, SCENE.z + 22);
  const gaps = () => crew().map((a) => Math.hypot(a.player.x - p.x, a.player.z - p.z));
  const before = gaps();
  let shots = 0;
  for (let i = 0; i < 8 * sim.tickHz; i++) {
    Object.assign(p, { hp: MOVE.maxHp, shield: MOVE.maxShield, alive: true, ragdoll: null });
    sim.police.heat.level = 1;
    const events = sim.step(new Map([[1, { b: BTN.ACTIVE, yaw: Math.PI, pitch: 0 }]]));
    shots += events.filter((e) => e.kind === 'shot' && crew().some((a) => a.id === e.actorId)).length;
  }
  assert.ok(crew().length === 2 && crew().every((a) => a.player.alive));
  assert.ok(shots > 6, `only ${shots} shots after the explosion`);
  gaps().forEach((gap, i) => assert.ok(gap < (before[i] ?? 0) - 5, `officer ${i} is still ${gap.toFixed(1)} m away`));
});

test('ramming a police cruiser off-center transfers momentum and angular spinout', () => {
  const sim = createCoastlineSim({ seed: 99, startInCar: true });
  const heroVeh = sim.vehicles[0];
  const cop = sim.police.cops[0];
  assert.ok(heroVeh && cop);
  cop.mode = 'chase';
  cop.yaw = 0;
  cop.speed = 4;
  cop.slip = 0;
  heroVeh.car.x = cop.x + 0.55;
  heroVeh.car.z = cop.z - 4.0;
  heroVeh.car.yaw = 0;
  heroVeh.car.vx = 0;
  heroVeh.car.vz = 24;
  heroVeh.car.speed = 24;
  heroVeh.car.forwardSpeed = 24;

  const startYaw = cop.yaw;
  const startSpeed = cop.speed;
  stepPolice(sim.police, sim.world.malibu, heroVeh.car, DT, () => 0.5, 0, false);
  assert.ok(Math.abs(cop.yawRate ?? 0) > 0.25, `expected spinout yawRate on off-center ram, got ${cop.yawRate}`);
  assert.ok((cop.shoveTimer ?? 0) > 0.4, `expected shove recovery window, got ${cop.shoveTimer}`);
  assert.ok(cop.speed > startSpeed + 2, `expected forward momentum transfer to cruiser (${startSpeed} -> ${cop.speed})`);
  for (let i = 0; i < 25; i++) {
    stepPolice(sim.police, sim.world.malibu, heroVeh.car, DT, () => 0.5, 0, false);
  }
  assert.ok(Math.abs(cop.yaw - startYaw) > 0.12, `expected cruiser yaw to visibly rotate during spinout (${startYaw} -> ${cop.yaw})`);
});

test('critically burning police cruiser drains health over 6s and automatically wrecks', () => {
  const sim = createCoastlineSim({ seed: 77, startInCar: true });
  const heroVeh = sim.vehicles[0];
  const cop = sim.police.cops[0];
  assert.ok(heroVeh && cop);
  cop.health = 0.6;
  let wreckedEvent = false;
  for (let i = 0; i < 780; i++) {
    const evts = stepPolice(sim.police, sim.world.malibu, heroVeh.car, DT, () => 0.5, 0, true);
    if (evts.some((e) => e.kind === 'cop-wrecked' && e.cop === cop)) wreckedEvent = true;
  }
  assert.equal(cop.mode, 'wrecked', 'burning cruiser must transition to wrecked');
  assert.equal(cop.health, 0, 'burning cruiser health must reach 0');
  assert.equal(wreckedEvent, true, 'burning cruiser must emit cop-wrecked event');
});

test('the officers of a stolen cruiser go only when a building hides them or they are too far away to be drawn', () => {
  const { sim, cop, shoot, stand, run } = shootout();
  shoot(0);
  shoot(1);
  sim.street.patrols.displaced(cop);
  sim.police.cops.length = 0;
  const lying = () => sim.street.patrols.units.has(cop);
  stand(SCENE.x, SCENE.parkedAt + 80);
  run(1);
  assert.ok(lying(), 'both bodies lie 80 m down an open street');
  stand(SCENE.x, SCENE.parkedAt + 112);
  run(1);
  assert.equal(lying(), false);
});
