import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BOUNTY_RULES, createBountyState, recallVehicleNear, stepBounty } from './bounties.ts';
import { createCoastlineSim } from './game.ts';
import { placePlayerOnFoot } from './player.ts';

test('bounty system selects an alive Malibu street boss, boosts shield, and rotates cleanly after elimination', () => {
  const sim = createCoastlineSim({ seed: 707, startInCar: false });
  const bounty = createBountyState();
  const h = sim.primaryHuman();
  const target = stepBounty(bounty, sim.bots, h.player.x, h.player.z, BOUNTY_RULES.firstDelaySeconds + 0.1);
  assert.ok(target);
  assert.equal(bounty.targetBotId, target.id);
  assert.equal(target.player.shield, 100);

  target.player.alive = false;
  assert.equal(stepBounty(bounty, sim.bots, h.player.x, h.player.z, 0.1), null);
  assert.equal(bounty.targetBotId, null);

  const next = stepBounty(bounty, sim.bots, h.player.x, h.player.z, BOUNTY_RULES.respawnDelaySeconds + 0.1);
  assert.ok(next);
  assert.notEqual(next.id, target.id);
});

test('vehicle recall delivers intact coupe to a nearby road lane and refuses wrecked cars', () => {
  const sim = createCoastlineSim({ seed: 808, startInCar: false });
  const coupe = sim.vehicles[0];
  assert.ok(coupe);
  const h = sim.primaryHuman();
  placePlayerOnFoot(h.player, 180, sim.world.groundAt(180, 320), 320, 0);
  const delivered = recallVehicleNear(coupe, h.player.x, h.player.z, sim.world);
  assert.equal(delivered, true);
  assert.ok(Math.hypot(coupe.car.x - h.player.x, coupe.car.z - h.player.z) < 40);

  coupe.hp = 0;
  assert.equal(recallVehicleNear(coupe, h.player.x, h.player.z, sim.world), false);

  const second = sim.vehicles[1];
  assert.ok(second);
  h.lastVehicleId = second.id;
  const evts = sim.step(new Map([[1, { b: 0, yaw: 0, pitch: 0, cmd: { kind: 'recall-car' } }]]));
  assert.ok(evts.some((e) => e.kind === 'vehicle-recall' && e.delivered));
  assert.ok(Math.hypot(second.car.x - h.player.x, second.car.z - h.player.z) < 40);
});
