import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCoastlineSim } from './game.ts';
import { BTN } from './input.ts';
import { clearHeat } from './world/police.ts';
import { createTownTraffic, type TownCar } from './world/town.ts';

function setup() {
  const traffic: TownCar[] = [];
  const sim = createCoastlineSim({ seed: 4242, traffic, startInCar: false });
  sim.bots.length = 0;
  const p = sim.primaryHuman().player;
  Object.assign(p, { x: 2, y: 0, z: 183, grounded: true, yaw: Math.PI });
  const cop = sim.police.cops[0];
  assert.ok(cop);
  sim.police.cops.splice(1);
  Object.assign(cop, { mode: 'chase', x: 2, z: 175, yaw: 0, speed: 0 });
  sim.police.heat.level = 1;
  const step = (b = 0, yaw = Math.PI) => sim.step(new Map([[1, { b: b | BTN.ACTIVE, yaw, pitch: 0 }]]));
  return { sim, p, cop, traffic, step };
}

test('both patrol seats deploy, engage, and reboard their own car after heat clears', () => {
  const { sim, cop, step } = setup();
  const shots = new Set<number>();
  for (let i = 0; i < sim.tickHz * 4; i++) {
    for (const event of step()) if (event.kind === 'shot') shots.add(event.actorId);
  }
  const unit = sim.street.patrols.units.get(cop);
  assert.ok(unit);
  assert.equal(unit.officers.length, 2);
  assert.equal(cop.deployed, true);
  for (const actor of unit.officers) {
    assert.equal(actor.player.mode.kind, 'on-foot');
    assert.ok(shots.has(actor.id));
  }
  clearHeat(sim.police, sim.world.malibu, cop);
  for (let i = 0; i < sim.tickHz * 3; i++) step();
  assert.ok(unit.officers.every((a) => a.player.mode.kind === 'driving'));
  assert.equal(cop.deployed, false);
});

test('a pursuing cruiser makes contact at the front bumper and throws the pedestrian before the solid hull pushes them away', () => {
  const { sim, cop, p, step } = setup();
  cop.speed = 17;
  sim.police.heat.level = 2;
  for (let i = 0; i < sim.tickHz && !p.ragdoll; i++) step();
  assert.ok(p.ragdoll);
  assert.ok(cop.hitCooldown > 0);
});

for (const kind of ['ambulance', 'sedan', 'cruiser']) {
  test('taking a street vehicle of type ' + kind + ' transfers exactly one solid vehicle and keeps it drivable', () => {
    const { sim, cop, p, step, traffic } = setup();
    const source = createTownTraffic(sim.world.malibu).find((c) => !!c.ambulance === (kind === 'ambulance'));
    assert.ok(source);
    if (kind !== 'cruiser') {
      sim.police.cops.length = 0;
      sim.police.heat.level = 0;
      traffic.push(Object.assign(source, { x: 2, z: 175, yaw: 0, speed: 0 }));
    }
    p.x = 4.4;
    p.z = 174.5;
    const count = sim.vehicles.length;
    step(BTN.INTERACT_P);
    assert.equal(sim.vehicles.length, count + 1);
    const car = sim.vehicles.at(-1);
    assert.ok(car);
    assert.equal(car.kind, kind);
    for (let i = 0; i < sim.tickHz * 3; i++) step();
    assert.equal(p.mode.kind, 'driving');
    assert.equal(car.driverId, 1);
    assert.equal(sim.street.fleet.filter((v) => v.id === car.id).length, 1);
    if (kind === 'cruiser') {
      assert.ok(!sim.police.cops.includes(cop));
      assert.equal(sim.street.patrols.units.get(cop)?.lostCar, true);
    } else assert.ok(source.taken);
    for (let i = 0; i < sim.tickHz; i++) step(BTN.FWD, 0);
    assert.ok(car.car.z > 175);
  });
}

test('returning from battle royale restores an enterable traffic car without the previous reservation or driver', () => {
  const { sim, traffic, p, step } = setup();
  const town = createTownTraffic(sim.world.malibu)[0];
  assert.ok(town);
  sim.police.cops.length = 0;
  sim.police.heat.level = 0;
  traffic.push(Object.assign(town, { x: 2, z: 175, yaw: 0, speed: 0 }));
  p.x = 4.4;
  p.z = 174.5;
  step(BTN.INTERACT_P);
  const taken = sim.vehicles.at(-1);
  assert.ok(taken);
  for (let i = 0; i < sim.tickHz * 3; i++) step();
  assert.equal(taken.driverId, 1);
  sim.switchMode('br');
  sim.switchMode('freeroam');
  step();
  const restored = sim.street.fleet.find((v) => v.id === taken.id);
  assert.ok(restored);
  assert.notEqual(restored, taken);
  assert.equal(restored.driverId, null);
  assert.equal(restored.reservedBy, null);
});
