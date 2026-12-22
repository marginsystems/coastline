import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveFleetContacts, type FleetBody } from './fleet-contacts.ts';
import { VEHICLES, type VehicleKind } from './vehicle-contact.ts';

function body(id: number, kind: VehicleKind, z: number, vz = 0): FleetBody {
  return { id, kind, inVehicle: true, x: 0, z, yaw: 0, vx: 0, vz, speed: vz, yawRate: 0, shoveTimer: 0 };
}

test('impacts travel both ways through a cruiser, ambulance and parked sedan using actual masses', () => {
  for (const dir of [1, -1]) {
    const player = body(9, 'suv', 0, dir * 24);
    const cruiser = body(5, 'cruiser', dir * 4.96);
    const ambulance = body(1, 'ambulance', dir * 10.16);
    const parked = body(3, 'sedan', dir * 15.27);
    parked.sleeping = true;
    const cars = [player, cruiser, ambulance, parked];
    const momentum = () => cars.reduce((sum, car) => sum + car.vz * VEHICLES[car.kind ?? 'sedan'].mass, 0);
    const before = momentum();
    player.z += dir * 2.4;
    resolveFleetContacts(new Map(cars.map(c => [c.id, c])), new Map([[9, { x: 0, z: 0 }]]), 0.1);
    assert.ok(Math.abs(momentum() - before) < 0.001);
    assert.ok(cars.every(c => c.vz * dir > 1));
    assert.equal(parked.sleeping, false);
    assert.ok((parked.z - ambulance.z) * dir >= 5.108 && (ambulance.z - cruiser.z) * dir >= 5.198);
  }
});

test('a parked pair stays asleep and an airborne vehicle clears the roof', () => {
  const parked = { ...body(1, 'sedan', 0), sleeping: true };
  const next = { ...body(2, 'sedan', 4.91), sleeping: true };
  const van = { ...body(3, 'ambulance', -4, 10), bottom: 3 };
  const cars = [parked, next, van];
  resolveFleetContacts(new Map(cars.map(c => [c.id, c])));
  assert.equal(parked.z, 0);
  assert.equal(next.z, 4.91);
  assert.equal(van.vz, 10);
});

test('a car rammed against a wall stays out of the wall and the rammer stops against it', () => {
  const wall = 3, { halfLength } = VEHICLES.sedan;
  const pinned = body(1, 'sedan', wall - halfLength), rammer = body(2, 'suv', wall - halfLength - 4.4, 20);
  const confine = (car: FleetBody): number => {
    const depth = car.z + VEHICLES[car.kind ?? 'sedan'].halfLength - wall;
    if (depth <= 0) return 0;
    car.z -= depth;
    car.vz = Math.min(0, car.vz);
    return depth;
  };
  resolveFleetContacts(new Map([pinned, rammer].map((car) => [car.id, car])), undefined, 0, undefined, undefined, undefined, confine);
  assert.ok(pinned.z + halfLength <= wall + 0.001);
  assert.ok(pinned.z - rammer.z >= halfLength + VEHICLES.suv.halfLength - 0.05);
  assert.ok(pinned.vz <= 0.001);
});
