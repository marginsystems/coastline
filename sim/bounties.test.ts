import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyPoliceEvents, BOUNTY_RULES, createBountyState, pursuitEscapeReward, recallVehicleNear, stepBounty } from './bounties.ts';
import type { SimEvent } from './combat.ts';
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
  assert.ok(
    Math.hypot(second.car.x - coupe.car.x, second.car.z - coupe.car.z) >= BOUNTY_RULES.recallVehicleClearance,
    'recalled coupe must avoid spawning inside an already-parked vehicle at the primary road slot',
  );
  assert.ok(
    Math.hypot(second.car.x - h.player.x, second.car.z - h.player.z) >= BOUNTY_RULES.recallPlayerClearance,
    'recalled coupe must stay clear of the standing player',
  );
  assert.equal(sim.world.isDeepWater(second.car.x, second.car.z), false);
});

test('pursuit escape, cruiser takedown, ticket, and busted events award/deduct cash and halt vehicle on bust', () => {
  assert.equal(pursuitEscapeReward(0), 0);
  assert.equal(pursuitEscapeReward(1), BOUNTY_RULES.escapeRewards[1]);
  assert.equal(pursuitEscapeReward(5), BOUNTY_RULES.escapeRewards[5]);
  assert.equal(pursuitEscapeReward(9), BOUNTY_RULES.escapeRewards[5]);

  const sim = createCoastlineSim({ seed: 909, startInCar: true });
  const veh = sim.vehicles[0];
  assert.ok(veh);
  veh.car.vx = 12;
  veh.car.vz = 8;
  veh.car.speed = 14.4;
  const wallet = { id: 1, cash: 500 };
  const out: SimEvent[] = [];
  const fakeCop = sim.police.cops[0];
  assert.ok(fakeCop);

  applyPoliceEvents(
    [
      { kind: 'escaped', level: 3 },
      { kind: 'cop-wrecked', cop: fakeCop },
      { kind: 'ticket', fine: 250, crime: 'speeding' },
      { kind: 'busted' },
    ],
    wallet,
    veh,
    sim.world,
    out,
  );

  assert.equal(
    wallet.cash,
    500 + pursuitEscapeReward(3) + BOUNTY_RULES.copTakedownReward - 250 - BOUNTY_RULES.bustedFine,
  );
  assert.ok(out.some((e) => e.kind === 'escaped' && e.level === 3 && e.reward === pursuitEscapeReward(3)));
  assert.ok(out.some((e) => e.kind === 'cop-wrecked'));
  assert.ok(out.some((e) => e.kind === 'ticket' && e.fine === 250));
  assert.ok(out.some((e) => e.kind === 'busted' && e.fine === BOUNTY_RULES.bustedFine));
  assert.equal(veh.car.speed, 0, 'getting busted must halt residual vehicle velocity');
  assert.equal(veh.car.vx, 0);
  assert.equal(veh.car.vz, 0);
});
