import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT, TICK_HZ } from './clock.ts';
import { createSuspension, stepSuspension, VEHICLE_SUSPENSION } from './suspension.ts';
import type { VehicleKind } from './world/vehicle-contact.ts';

const WHEELS = [
  { x: 0.8, z: 1.25, rear: false },
  { x: -0.8, z: 1.25, rear: false },
  { x: 0.8, z: -1.25, rear: true },
  { x: -0.8, z: -1.25, rear: true },
] as const;

function peakBodyRoll(kind?: VehicleKind): number {
  const suspension = createSuspension(WHEELS);
  let peak = 0;
  for (let i = 0; i < TICK_HZ; i++) {
    stepSuspension(
      suspension,
      {
        longAccel: 0,
        latAccel: 8,
        speed: 20,
        distance: i * 0.16,
        onRoad: true,
        structure: kind ? { kind } : undefined,
      },
      DT,
    );
    peak = Math.max(peak, Math.abs(suspension.roll.x));
  }
  return peak;
}

test('coupe suspension stays reference while SUV and ambulance roll heavier and GT and supercar stay flatter', () => {
  assert.equal(VEHICLE_SUSPENSION.coupe.rollScale, 1);
  assert.equal(peakBodyRoll(undefined), peakBodyRoll('coupe'));

  const coupeRoll = peakBodyRoll('coupe');
  const gtRoll = peakBodyRoll('gt');
  const superRoll = peakBodyRoll('supercar');
  const sedanRoll = peakBodyRoll('sedan');
  const cruiserRoll = peakBodyRoll('cruiser');
  const suvRoll = peakBodyRoll('suv');
  const ambulanceRoll = peakBodyRoll('ambulance');

  assert.ok(superRoll < gtRoll && gtRoll < coupeRoll);
  assert.ok(coupeRoll < cruiserRoll && cruiserRoll < sedanRoll && sedanRoll < suvRoll && suvRoll < ambulanceRoll);
  assert.ok(suvRoll > coupeRoll * 1.7);
});
