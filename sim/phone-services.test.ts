import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCoastlineSim } from './game.ts';
import {
  claimPhoneInsurance,
  isVehicleDamaged,
  PHONE_SERVICES,
  PHONE_VEHICLE_CATALOG,
  repairPhoneVehicle,
  summonPhoneVehicle,
} from './phone-services.ts';
import { placePlayerOnFoot } from './player.ts';
import { recoverActor } from './recovery.ts';
import { vehicleMaxHp } from './vehicle-catalog.ts';

test('phone can summon Sunset Viper Jet, meme vehicles, and garage classes cleanly onto nearby roads', () => {
  const sim = createCoastlineSim({ seed: 4242, startInCar: false });
  const h = sim.primaryHuman();
  const gy = sim.world.groundAt(0, 220);
  placePlayerOnFoot(h.player, 0, gy, 220, 0);

  assert.ok(PHONE_VEHICLE_CATALOG.some((c) => c.kind === 'jet'));
  assert.ok(PHONE_VEHICLE_CATALOG.some((c) => c.kind === 'cart'));
  assert.ok(PHONE_VEHICLE_CATALOG.some((c) => c.kind === 'banana'));
  assert.ok(PHONE_VEHICLE_CATALOG.some((c) => c.kind === 'duck'));

  for (const kind of ['jet', 'cart', 'banana', 'duck', 'supercar'] as const) {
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
