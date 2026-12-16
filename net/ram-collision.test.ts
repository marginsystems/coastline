import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkSweptVehicleRam, computeCarToCarBump, vehicleRamLabel } from './ram-collision.ts';

test('checkSweptVehicleRam catches high-speed swept bumper hits across car classes and rejects wide side-mirror misses', () => {
  const highSpeed = checkSweptVehicleRam(0, 0, 0, 3.0, 0, 'supercar', 0.2, 1.5);
  assert.equal(highSpeed.hit, true);
  assert.ok(highSpeed.t >= 0 && highSpeed.t <= 1);

  const ambulanceBumper = checkSweptVehicleRam(0, 0, 0, 0.5, 0, 'ambulance', 0, 3.3);
  assert.equal(ambulanceBumper.hit, true);

  const sideMiss = checkSweptVehicleRam(0, -4, 0, 4, 0, 'coupe', 1.9, 0);
  assert.equal(sideMiss.hit, false, '1.9 m off centerline must not hit a 1.97 m wide coupe');

  const rotatedHit = checkSweptVehicleRam(0, 0, 2, 0, Math.PI / 2, 'suv', 3.4, 0.5);
  assert.equal(rotatedHit.hit, true);
});

test('computeCarToCarBump separates overlapping vehicles with mass-weighted impulse and ignores clear passes', () => {
  const clear = computeCarToCarBump(
    { x: 0, z: 0, vx: 0, vz: 25, yaw: 0, kind: 'coupe' },
    { x: 3.5, z: 0, vx: 0, vz: 25, yaw: 0, kind: 'suv' },
  );
  assert.equal(clear, null);

  const coupeVsSuv = computeCarToCarBump(
    { x: 0, z: 0, vx: 0, vz: 20, yaw: 0, kind: 'coupe' },
    { x: 0, z: 4.2, vx: 0, vz: 0, yaw: 0, kind: 'suv' },
  );
  const suvVsCoupe = computeCarToCarBump(
    { x: 0, z: 0, vx: 0, vz: 20, yaw: 0, kind: 'suv' },
    { x: 0, z: 4.2, vx: 0, vz: 0, yaw: 0, kind: 'coupe' },
  );
  assert.ok(coupeVsSuv !== null && suvVsCoupe !== null);
  assert.ok(coupeVsSuv.sepZ < 0 && coupeVsSuv.dvz < 0, 'rear-ending a car ahead pushes the striker backward');
  assert.ok(Math.abs(coupeVsSuv.dvz) > Math.abs(suvVsCoupe.dvz), 'lighter coupe takes larger delta-v against heavy SUV');
  assert.ok(coupeVsSuv.chassisDamage > suvVsCoupe.chassisDamage && coupeVsSuv.chassisDamage <= 24);
  const gentle = computeCarToCarBump(
    { x: 0, z: 0, vx: 0, vz: 3, yaw: 0, kind: 'coupe' },
    { x: 0, z: 4.2, vx: 0, vz: 0, yaw: 0, kind: 'coupe' },
  );
  assert.ok(gentle !== null && gentle.chassisDamage === 0, 'low-speed door scrape causes zero chassis damage');
  assert.equal(vehicleRamLabel('supercar'), 'Monza 458 GT');
  assert.equal(vehicleRamLabel(undefined), 'Malibu Coupe');
});
