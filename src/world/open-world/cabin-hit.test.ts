import assert from 'node:assert/strict';
import { test } from 'node:test';
import { vehicleSeatLayout } from '../../../sim/vehicle-catalog.ts';
import { driverHit } from './cabin-hit.ts';

test('side glass and windscreen expose the driver at the actual seat while door panels and cover protect them', () => {
  const seat = vehicleSeatLayout('sedan');
  const car = { x: 6, z: 2, yaw: Math.PI / 2 }, lift = 0.12;
  const y = lift + seat.hipHeight + 0.64;
  const front = { x: 11, y, z: car.z - seat.seatX }, backward = { x: -1, y: 0, z: 0 };
  assert.equal(driverHit('sedan', car, lift, front, backward, 10)?.headshot, true);
  assert.equal(driverHit('sedan', car, lift, front, backward, 3), null);
  assert.equal(driverHit('sedan', car, lift, { ...front, z: car.z + seat.seatX }, backward, 10), null);
  const side = { x: car.x + seat.hipZ, y, z: -5 }, across = { x: 0, y: 0, z: 1 };
  assert.equal(driverHit('sedan', car, lift, side, across, 10)?.headshot, true);
  assert.equal(driverHit('sedan', car, lift, { ...side, y: lift + seat.hipHeight + 0.2 }, across, 10), null);
  assert.equal(driverHit('sedan', car, lift, { x: side.x, z: front.z, y: 5 }, { x: 0, y: -1, z: 0 }, 10), null);
});
