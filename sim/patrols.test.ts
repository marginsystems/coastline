import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCoastlineSim } from './game.ts';
import { createRng } from './rng.ts';
import { stepPolice } from './world/police.ts';
import { DT } from './clock.ts';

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
