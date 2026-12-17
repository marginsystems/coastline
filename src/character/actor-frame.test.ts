import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT } from '../../sim/clock.ts';
import { createCar } from '../../sim/car.ts';
import { createPlayerState, launchPlayerRagdoll } from '../../sim/player.ts';
import { createWorld } from '../../sim/world.ts';
import type { Vehicle } from '../../sim/vehicles.ts';
import { createActorFrameTracker } from './actor-frame.ts';

test('actor frame tracker interpolates non-ejected ragdolls and wraps roll angles cleanly', () => {
  const tracker = createActorFrameTracker();
  const p = createPlayerState(1, 2, 3, 0.2);
  launchPlayerRagdoll(p, 6, 3, 12, 2.0);
  const rd = p.ragdoll;
  assert.ok(rd);
  rd.roll = Math.PI - 0.05;
  tracker.capturePlayer(p);

  p.x += 6 * DT;
  p.y += 3 * DT;
  p.z += 12 * DT;
  p.yaw = 0.4;
  rd.elapsed += DT;
  rd.timer -= DT;
  rd.roll = -Math.PI + 0.05;

  const mid = tracker.samplePlayer(p, 0.5);
  assert.notEqual(mid, p);
  assert.ok(Math.abs(mid.x - (1 + 3 * DT)) < 1e-8);
  assert.ok(Math.abs(mid.z - (3 + 6 * DT)) < 1e-8);
  assert.ok(Math.abs(mid.yaw - 0.3) < 1e-8);
  assert.ok(mid.ragdoll);
  assert.ok(Math.abs(mid.ragdoll.elapsed - DT * 0.5) < 1e-8);
  assert.ok(Math.abs(mid.ragdoll.roll) >= Math.PI - 0.06);

  const reused = tracker.samplePlayer(p, 0.75);
  assert.equal(reused, mid);
  assert.equal(reused.ragdoll, mid.ragdoll);
});

test('actor frame tracker interpolates moving vehicles, rejects teleports, and interpolates hero wheel offsets', () => {
  const tracker = createActorFrameTracker();
  const car = createCar(createWorld().malibu.loopTrack);
  car.x = 10;
  car.z = 20;
  car.yaw = Math.PI - 0.04;
  const veh = {
    id: 2,
    kind: 'sedan',
    car,
    air: { y: 0.5, vy: 0, pitch: 0.02, roll: -0.02, airborne: false, landed: 0, surface: 'road', curbStrike: false, rapierOffsets: [0.02, -0.02, 0.04, -0.04] },
  } as unknown as Vehicle;

  tracker.captureVehicles([veh]);
  tracker.captureHeroWheels(veh);

  veh.car.x = 12;
  veh.car.z = 22;
  veh.car.yaw = -Math.PI + 0.04;
  veh.air.y = 0.7;
  veh.air.pitch = 0.06;
  veh.air.roll = 0.02;
  veh.air.rapierOffsets = [0.06, 0.02, 0.08, 0.0];

  const half = tracker.sampleVehicle(veh, 0.5);
  assert.ok(Math.abs(half.x - 11) < 1e-8);
  assert.ok(Math.abs(half.y - 0.6) < 1e-8);
  assert.ok(Math.abs(half.z - 21) < 1e-8);
  assert.ok(Math.abs(half.yaw) >= Math.PI - 0.05);
  assert.ok(Math.abs(half.pitch - 0.04) < 1e-8);
  assert.ok(Math.abs(half.roll) < 1e-8);

  assert.ok(Math.abs((tracker.sampleHeroWheel(veh, 0, 0.5) ?? 0) - 0.04) < 1e-8);
  assert.ok(Math.abs((tracker.sampleHeroWheel(veh, 1, 0.5) ?? 0) - 0) < 1e-8);

  veh.car.x = 100;
  const teleported = tracker.sampleVehicle(veh, 0.5);
  assert.equal(teleported.x, 100);
});
