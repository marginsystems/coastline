import assert from 'node:assert/strict';
import { test } from 'node:test';
import { provokeBot } from './bots.ts';
import { createCoastlineSim } from './game.ts';
import {
  callPhoneParamedic,
  claimPhoneInsurance,
  clearPhoneWanted,
  countProvokedLocals,
  isVehicleDamaged,
  PHONE_SERVICES,
  PHONE_VEHICLE_CATALOG,
  repairPhoneVehicle,
  summonPhoneVehicle,
} from './phone-services.ts';
import { MOVE, placePlayerOnFoot } from './player.ts';
import { recoverActor } from './recovery.ts';
import { vehicleMaxHp } from './vehicle-catalog.ts';
import { WARD } from './world/hospital.ts';
import { reportCrime } from './world/police.ts';

test('phone can summon Sunset Viper Jet, meme vehicles, and garage classes cleanly onto nearby roads', () => {
  const sim = createCoastlineSim({ seed: 4242, startInCar: false });
  const h = sim.primaryHuman();
  const gy = sim.world.groundAt(0, 220);
  placePlayerOnFoot(h.player, 0, gy, 220, 0);

  assert.ok(PHONE_VEHICLE_CATALOG.some((c) => c.kind === 'jet'));
  assert.ok(PHONE_VEHICLE_CATALOG.some((c) => c.kind === 'cart'));
  assert.ok(PHONE_VEHICLE_CATALOG.some((c) => c.kind === 'banana'));
  assert.ok(PHONE_VEHICLE_CATALOG.some((c) => c.kind === 'duck'));
  assert.ok(PHONE_VEHICLE_CATALOG.some((c) => c.kind === 'couch'));

  for (const kind of ['gt4rs', 'vantage', 'gts911', 'jet', 'ufo', 'cart', 'banana', 'duck', 'couch', 'supercar'] as const) {
    const res = summonPhoneVehicle(sim, kind);
    assert.equal(res.ok, true, `expected ${kind} summon to succeed: ${res.message}`);
    assert.ok(res.vehicle);
    assert.equal(res.vehicle.kind, kind);
    assert.equal(res.vehicle.id, PHONE_SERVICES.summonVehicleId);
    assert.equal(res.vehicle.hp, vehicleMaxHp(kind));
    assert.equal(sim.vehicles.filter((v) => v.id === PHONE_SERVICES.summonVehicleId).length, 1);
    const dist = Math.hypot(res.vehicle.car.x - h.player.x, res.vehicle.car.z - h.player.z);
    assert.ok(dist >= PHONE_SERVICES.minPlayerDist && dist <= PHONE_SERVICES.maxPlayerDist);
  }
});

test('Roadside Mechanic repairs damaged vehicles, charges deductible when affordable, and rejects totaled wrecks', () => {
  const sim = createCoastlineSim({ seed: 777, startInCar: true });
  const h = sim.primaryHuman();
  const car = sim.vehicles[0];
  assert.ok(car);

  const mint = repairPhoneVehicle(sim);
  assert.equal(mint.ok, false, 'mint car should not waste repair cash');

  car.hp = 120;
  car.car.damage = 0.65;
  car.empStallTimer = 4;
  assert.equal(isVehicleDamaged(car), true);
  h.cash = 500;
  const fixed = repairPhoneVehicle(sim);
  assert.equal(fixed.ok, true);
  assert.equal(fixed.cost, PHONE_SERVICES.repairCost);
  assert.equal(h.cash, 500 - PHONE_SERVICES.repairCost);
  assert.equal(car.hp, vehicleMaxHp(car.kind));
  assert.equal(car.car.damage, 0);
  assert.equal(car.empStallTimer, 0);

  car.hp = 80;
  h.cash = 20;
  const freeFix = repairPhoneVehicle(sim);
  assert.equal(freeFix.ok, true, 'roadside repair waives fee when player has less than repairCost');
  assert.equal(freeFix.cost, 0);
  assert.equal(car.hp, vehicleMaxHp(car.kind));

  car.hp = 0;
  const totaled = repairPhoneVehicle(sim);
  assert.equal(totaled.ok, false, 'totaled vehicle directs player to insurance claim');
});

test('Mors Malibu Mutual replaces destroyed vehicles and recovers stranded cars right to the hospital curb', () => {
  const sim = createCoastlineSim({ seed: 9001, startInCar: false });
  const h = sim.primaryHuman();
  const garageCar = sim.vehicles[0];
  assert.ok(garageCar);

  garageCar.hp = 0;
  garageCar.wreckTimer = 3;
  garageCar.car.x = 500;
  garageCar.car.z = 500;
  h.cash = 600;
  recoverActor(h, sim.world);
  h.player.recovery = 0;

  const claim = claimPhoneInsurance(sim);
  assert.equal(claim.ok, true, `expected insurance claim near hospital to succeed: ${claim.message}`);
  assert.equal(claim.cost, PHONE_SERVICES.insuranceCost);
  assert.equal(h.cash, 600 - PHONE_SERVICES.insuranceCost);
  assert.equal(garageCar.hp, vehicleMaxHp(garageCar.kind));
  assert.equal(garageCar.wreckTimer, 0);
  const distAfterClaim = Math.hypot(garageCar.car.x - h.player.x, garageCar.car.z - h.player.z);
  assert.ok(distAfterClaim <= PHONE_SERVICES.maxPlayerDist, `replaced car should arrive near hospital, got ${distAfterClaim}m`);

  const alreadyNear = claimPhoneInsurance(sim);
  assert.equal(alreadyNear.ok, false, 'intact nearby car does not need recovery');

  garageCar.car.x = -380;
  garageCar.car.z = 420;
  const hospitalRecovery = claimPhoneInsurance(sim);
  assert.equal(hospitalRecovery.ok, true, 'stranded intact car is recovered to player street for free');
  assert.equal(hospitalRecovery.cost, 0);
  assert.ok(Math.hypot(garageCar.car.x - h.player.x, garageCar.car.z - h.player.z) <= PHONE_SERVICES.maxPlayerDist);
});

test('Malibu Fixer clears wanted stars, calms provoked locals, and charges per star when affordable', () => {
  const sim = createCoastlineSim({ seed: 1337, startInCar: false });
  const h = sim.primaryHuman();
  assert.equal(clearPhoneWanted(sim).ok, false, 'clean slate should not spend fixer cash');

  reportCrime(sim.police, 'hit-cop', true);
  reportCrime(sim.police, 'hit-cop', true);
  assert.ok(sim.police.heat.level >= 1, 'crime must raise police wanted stars');
  const firstBot = sim.bots[0];
  assert.ok(firstBot);
  provokeBot(firstBot, h.player.x, h.player.z);
  assert.ok(countProvokedLocals(sim) >= 1);

  const starsBefore = sim.police.heat.level;
  h.cash = 1000;
  const cleared = clearPhoneWanted(sim);
  assert.equal(cleared.ok, true);
  assert.equal(cleared.cost, starsBefore * PHONE_SERVICES.fixerCostPerStar);
  assert.equal(h.cash, 1000 - cleared.cost);
  assert.equal(sim.police.heat.level, 0);
  assert.equal(sim.police.heat.points, 0);
  assert.equal(countProvokedLocals(sim), 0);

  provokeBot(firstBot, h.player.x, h.player.z);
  h.cash = 20;
  const calmOnly = clearPhoneWanted(sim);
  assert.equal(calmOnly.ok, true);
  assert.equal(calmOnly.cost, 0);
  assert.equal(countProvokedLocals(sim), 0);

  reportCrime(sim.police, 'hit-cop', true);
  h.cash = 25;
  const waived = clearPhoneWanted(sim);
  assert.equal(waived.ok, true, 'fixer waives fee when player has less cash than star cost');
  assert.equal(waived.cost, 0);
  assert.equal(sim.police.heat.level, 0);
});

test('Emergency Paramedic restores full health and shield and waives fee when cash is low', () => {
  const sim = createCoastlineSim({ seed: 2468, startInCar: false });
  const h = sim.primaryHuman();
  h.player.hp = MOVE.maxHp;
  h.player.shield = MOVE.maxShield;
  assert.equal(callPhoneParamedic(sim).ok, false, 'already full player does not waste medkit fee');

  h.player.hp = 35;
  h.player.shield = 10;
  h.cash = 400;
  const healed = callPhoneParamedic(sim);
  assert.equal(healed.ok, true);
  assert.equal(healed.cost, PHONE_SERVICES.paramedicCost);
  assert.equal(h.cash, 400 - PHONE_SERVICES.paramedicCost);
  assert.equal(h.player.hp, MOVE.maxHp);
  assert.equal(h.player.shield, MOVE.maxShield);

  h.player.hp = 50;
  h.cash = 20;
  const covered = callPhoneParamedic(sim);
  assert.equal(covered.ok, true);
  assert.equal(covered.cost, 0);
  assert.equal(h.player.hp, MOVE.maxHp);
  assert.equal(h.player.shield, MOVE.maxShield);
});

test('every Malibu hospital supports insurance recovery and jet/ufo/duck/coupe phone summons', () => {
  const sim = createCoastlineSim({ seed: 5150, startInCar: false });
  const h = sim.primaryHuman();
  const hospitals = [...sim.world.malibu.hospitals.values()];
  assert.ok(hospitals.length >= 3, `expected at least 3 Malibu hospitals, found ${hospitals.length}`);

  for (const ward of hospitals) {
    for (const offsetZ of [WARD.standZ, 2.5]) {
      const garageCar = sim.vehicles[0];
      assert.ok(garageCar);
      garageCar.hp = 0;
      garageCar.wreckTimer = 4;
      garageCar.car.x = ward.x + 300;
      garageCar.car.z = ward.z + 300;
      const py = offsetZ < 0 ? WARD.floor : sim.world.groundAt(ward.x, ward.z + offsetZ);
      placePlayerOnFoot(h.player, ward.x, py, ward.z + offsetZ, 0);
      h.player.recovery = 0;

      const claim = claimPhoneInsurance(sim);
      assert.equal(claim.ok, true, `${ward.name} (offsetZ=${offsetZ}): insurance claim failed: ${claim.message}`);
      assert.ok(claim.vehicle);
      const claimDist = Math.hypot(claim.vehicle.car.x - h.player.x, claim.vehicle.car.z - h.player.z);
      assert.ok(claimDist <= PHONE_SERVICES.maxPlayerDist, `${ward.name}: claimed car ${claimDist}m away`);

      for (const kind of ['jet', 'ufo', 'duck', 'coupe'] as const) {
        const summoned = summonPhoneVehicle(sim, kind);
        assert.equal(summoned.ok, true, `${ward.name} (offsetZ=${offsetZ}): ${kind} summon failed: ${summoned.message}`);
        assert.ok(summoned.vehicle);
        const dist = Math.hypot(summoned.vehicle.car.x - h.player.x, summoned.vehicle.car.z - h.player.z);
        assert.ok(dist >= PHONE_SERVICES.minPlayerDist && dist <= PHONE_SERVICES.maxPlayerDist);
      }
    }
  }
});
