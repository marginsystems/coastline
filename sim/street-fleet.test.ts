import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCoastlineSim } from './game.ts';
import { BTN } from './input.ts';
import { vehicleStockTune } from './vehicle-catalog.ts';
import { driverDoorWorld } from './vehicles.ts';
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
    assert.equal(p.mode.kind, 'entering-vehicle');
    assert.equal(sim.vehicles.length, count, 'occupied street vehicle stays live during approach before door grab');
    for (let i = 0; i < sim.tickHz * 4 && p.mode.kind === 'entering-vehicle'; i++) step();
    assert.equal(sim.vehicles.length, count + 1);
    const car = sim.vehicles.at(-1);
    assert.ok(car);
    assert.equal(car.kind, kind);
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
  for (let i = 0; i < sim.tickHz * 4 && p.mode.kind === 'entering-vehicle'; i++) step();
  const taken = sim.vehicles.at(-1);
  assert.ok(taken);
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

for (const kind of ['sedan', 'cruiser', 'ambulance'] as const) {
  test('stolen ' + kind + ' keeps its own tune instead of inheriting player garage class, tune, and upgrades', () => {
    const { sim, p, step, traffic } = setup();
    sim.setVehicleClass(1, 'supercar');
    sim.setGarageUpgrades(1, { ecu: true, roadTyres: true, brakes: true, nitro: true, armor: true });
    step(0, Math.PI);
    sim.step(new Map([[1, { b: BTN.ACTIVE, yaw: Math.PI, pitch: 0, cmd: { kind: 'tune', tuneId: 'grip' } }]]));

    const garageCar = sim.vehicles[0];
    assert.ok(garageCar);
    assert.equal(garageCar.kind, 'supercar');
    assert.equal(garageCar.tune, sim.primaryHuman().resolvedTune);

    const source = createTownTraffic(sim.world.malibu).find((c) => !!c.ambulance === (kind === 'ambulance'));
    assert.ok(source);
    if (kind !== 'cruiser') {
      sim.police.cops.length = 0;
      sim.police.heat.level = 0;
      traffic.push(Object.assign(source, { x: 2, z: 175, yaw: 0, speed: 0 }));
    }
    p.x = 4.4;
    p.z = 174.5;
    step(BTN.INTERACT_P);
    for (let i = 0; i < sim.tickHz * 4 && p.mode.kind === 'entering-vehicle'; i++) step();
    const stolen = sim.vehicles.at(-1);
    assert.ok(stolen);
    assert.equal(p.mode.kind, 'driving');
    assert.equal(stolen.driverId, 1);

    for (let i = 0; i < 60; i++) step(BTN.FWD, 0);
    assert.equal(stolen.tune, vehicleStockTune(kind));
    assert.notEqual(stolen.tune, sim.primaryHuman().resolvedTune);
    assert.equal(stolen.tune.roadTyres, undefined);
    assert.equal(stolen.tune.armorScale, undefined);

    sim.setGarageUpgrades(1, { ecu: true, roadTyres: false, brakes: true, nitro: true, armor: true });
    sim.step(new Map([[1, { b: BTN.ACTIVE | BTN.FWD, yaw: 0, pitch: 0, cmd: { kind: 'tune', tuneId: 'drift' } }]]));
    assert.equal(stolen.tune, vehicleStockTune(kind));
    assert.equal(garageCar.tune, sim.primaryHuman().resolvedTune);
  });
}

test('boarding a parked non-garage coupe keeps stock coupe tune instead of player supercar upgrades', () => {
  const sim = createCoastlineSim({ seed: 4242, startInCar: false });
  sim.bots.length = 0;
  sim.setVehicleClass(1, 'supercar');
  sim.setGarageUpgrades(1, { ecu: true, roadTyres: true, brakes: true, nitro: true, armor: true });
  const garageCar = sim.vehicles[0];
  const parked = sim.vehicles[1];
  assert.ok(garageCar && parked);
  assert.equal(parked.kind, 'coupe');

  const p = sim.primaryHuman().player;
  const door = driverDoorWorld(parked, sim.world);
  p.x = door.x;
  p.z = door.z;
  p.y = door.y;
  p.grounded = true;
  sim.step(new Map([[1, { b: BTN.ACTIVE | BTN.INTERACT_P, yaw: 0, pitch: 0 }]]));
  for (let i = 0; i < sim.tickHz * 3; i++) {
    sim.step(new Map([[1, { b: BTN.ACTIVE, yaw: 0, pitch: 0 }]]));
  }
  assert.equal(p.mode.kind, 'driving');
  assert.equal(parked.driverId, 1);
  for (let i = 0; i < 30; i++) {
    sim.step(new Map([[1, { b: BTN.ACTIVE | BTN.FWD, yaw: 0, pitch: 0 }]]));
  }
  assert.equal(parked.tune, vehicleStockTune('coupe'));
  assert.notEqual(parked.tune, garageCar.tune);
});

test('entering a parked citizen sedan and hijacking a driving citizen sedan both transfer drivable sedans', () => {
  const { sim, p, step } = setup();
  sim.police.cops.length = 0;
  sim.police.heat.level = 0;
  const hijacked: { id: number; wasDriving: boolean }[] = [];
  sim.citizenBridge.onHijack = (id, _x, _z, _yaw, wasDriving) => {
    hijacked.push({ id, wasDriving });
  };

  sim.citizenBridge.colliders.push({
    id: 77, x: 2, z: 175, yaw: 0, vx: 0, vz: 0, speed: 0, wrecked: false, movable: false, paint: 0xf4f2ec, parked: true,
  });
  p.x = 4.2;
  p.z = 174.5;
  step();
  const prompt = sim.interactPrompt(1);
  assert.equal(prompt?.kind, 'vehicle');
  assert.equal(prompt?.label, '[F] Enter Sedan');

  const countBefore = sim.vehicles.length;
  step(BTN.INTERACT_P);
  assert.equal(sim.vehicles.length, countBefore + 1);
  assert.equal(sim.citizenBridge.colliders.length, 0);
  assert.deepEqual(hijacked, [{ id: 77, wasDriving: false }]);
  assert.equal(sim.police.heat.level, 0);
  const stolenParked = sim.vehicles.at(-1);
  assert.ok(stolenParked);
  assert.equal(stolenParked.kind, 'sedan');
  assert.equal(stolenParked.livery, 0xf4f2ec);
  for (let i = 0; i < sim.tickHz * 3; i++) step();
  assert.equal(p.mode.kind, 'driving');
  assert.equal(stolenParked.driverId, 1);

  step(BTN.INTERACT_P);
  for (let i = 0; i < sim.tickHz * 2; i++) step();
  assert.equal(p.mode.kind, 'on-foot');

  p.x += 8;
  sim.citizenBridge.colliders.push({
    id: 88, x: p.x - 2.2, z: p.z, yaw: 0, vx: 0, vz: 2.5, speed: 2.5, wrecked: false, movable: true, paint: 0x2b4468, parked: false,
  });
  step();
  const drivePrompt = sim.interactPrompt(1);
  assert.equal(drivePrompt?.kind, 'vehicle');
  assert.equal(drivePrompt?.label, '[F] Take Sedan');
  step(BTN.INTERACT_P);
  const currentMode = () => sim.primaryHuman().player.mode;
  assert.equal(currentMode().kind, 'entering-vehicle');
  assert.equal(hijacked.length, 1, 'driver must stay seated while player approaches door');
  assert.equal(sim.police.heat.level, 0, 'crime must not trigger until driver is pulled out');
  let sawEject = false;
  for (let i = 0; i < sim.tickHz * 4 && currentMode().kind === 'entering-vehicle'; i++) {
    step();
    const m = currentMode();
    if (m.kind === 'entering-vehicle' && m.phase === 'eject') sawEject = true;
  }
  assert.equal(sawEject, true, 'occupied citizen hijack must run eject phase before seating player');
  assert.equal(hijacked.length, 2);
  assert.deepEqual(hijacked[1], { id: 88, wasDriving: true });
  assert.ok(sim.police.heat.level >= 1);
  assert.equal(currentMode().kind, 'driving');
});

test('cancelling approach on an occupied moving citizen car leaves driver seated without hijack or heat', () => {
  const { sim, p, step } = setup();
  sim.police.cops.length = 0;
  sim.police.heat.level = 0;
  const reservedLog: boolean[] = [];
  let hijackCount = 0;
  sim.citizenBridge.onReserve = (_id, reserved) => { reservedLog.push(reserved); };
  sim.citizenBridge.onHijack = () => { hijackCount++; };
  sim.citizenBridge.colliders.push({
    id: 99, x: 2, z: 175, yaw: 0, vx: 0, vz: 3.2, speed: 3.2, wrecked: false, movable: true, paint: 0x3b4d6b, parked: false,
  });
  p.x = 5.4;
  p.z = 174.5;
  step();
  step(BTN.INTERACT_P);
  assert.equal(p.mode.kind, 'entering-vehicle');
  assert.deepEqual(reservedLog, [true]);
  step(BTN.JUMP_P);
  assert.equal(p.mode.kind, 'on-foot');
  assert.deepEqual(reservedLog, [true, false]);
  assert.equal(hijackCount, 0);
  assert.equal(sim.police.heat.level, 0);
});

test('cancelling approach on a parked citizen car rolls back promotion and releases the collider', () => {
  const { sim, p, step } = setup();
  sim.police.cops.length = 0;
  sim.police.heat.level = 0;
  const released: number[] = [];
  sim.citizenBridge.onReleaseParked = (id) => { released.push(id); };
  sim.citizenBridge.colliders.push({
    id: 105, x: 2, z: 175, yaw: 0, vx: 0, vz: 0, speed: 0, wrecked: false, movable: false, paint: 0xf4f2ec, parked: true,
  });
  p.x = 5.2;
  p.z = 174.5;
  step();
  const vehiclesBefore = sim.vehicles.length;
  step(BTN.INTERACT_P);
  assert.equal(p.mode.kind, 'entering-vehicle');
  step(BTN.JUMP_P);
  assert.equal(p.mode.kind, 'on-foot');
  assert.equal(sim.vehicles.length, vehiclesBefore, 'cancelled parked approach must remove promoted vehicle');
  assert.ok(sim.citizenBridge.colliders.some((c) => c.id === 105), 'cancelled parked approach must restore collider');
  assert.deepEqual(released, [105]);
});
