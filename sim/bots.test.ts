import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeBuildPreview, placeBuildPiece } from './building.ts';
import { alertBot, BOT_TUNE, botThink, rallyBotsToSpot } from './bots.ts';
import { createCoastlineSim } from './game.ts';
import { BTN } from './input.ts';
import { placePlayerOnFoot } from './player.ts';
import { createRng } from './rng.ts';

test('street bots respect built cover LOS, swap to close-range weapons, heal out of sight, and react when shot from behind', () => {
  const sim = createCoastlineSim({ seed: 313, startInCar: false });
  const bot = sim.bots[0];
  assert.ok(bot);
  const gy = sim.world.groundAt(0, 220);
  placePlayerOnFoot(bot.player, 0, gy, 212, 0);
  const wallPrev = computeBuildPreview('wall', 0, gy, 212, 0, 0, sim.world, sim.builds);
  assert.equal(wallPrev.valid, true);
  const wall = placeBuildPiece(sim.builds, wallPrev, 1);
  assert.ok(wall);

  const behindWallTarget = [{ id: 1, x: wall.x, y: gy, z: wall.z + 5, alive: true, chute: 'none' }];
  bot.thinkTimer = 0;
  const blockedFrame = botThink(bot, behindWallTarget, sim.loot, sim.zone, sim.world, createRng(1), 0.1, {
    freeroam: true,
    vehicles: sim.vehicles,
    builds: sim.builds,
  });
  assert.equal(blockedFrame.b & BTN.FIRE, 0, 'bot must not blind-fire through solid player-built cover');

  bot.player.hp = 35;
  bot.healCooldown = 0;
  bot.thinkTimer = 0;
  botThink(bot, behindWallTarget, sim.loot, sim.zone, sim.world, createRng(2), 0.1, {
    freeroam: true,
    vehicles: sim.vehicles,
    builds: sim.builds,
  });
  assert.equal(bot.player.hp, 35 + BOT_TUNE.healAmount, 'wounded bot heals behind cover');

  const closeOpenTarget = [{ id: 1, x: 0, y: gy, z: 204, alive: true, chute: 'none' }];
  bot.thinkTimer = 0;
  const closeFrame = botThink(bot, closeOpenTarget, sim.loot, sim.zone, sim.world, createRng(3), 0.1, {
    freeroam: true,
    vehicles: [],
    builds: sim.builds,
  });
  assert.notEqual(closeFrame.b & BTN.SWAP_P, 0, 'bot swaps to close-quarters shotgun when enemy rushes in');

  alertBot(bot, 40, 260);
  const alertFrame = botThink(bot, [], sim.loot, sim.zone, sim.world, createRng(4), 0.1, { freeroam: true });
  assert.equal(bot.goalX, 40);
  assert.equal(bot.goalZ, 260);
  assert.notEqual(alertFrame.b & BTN.FWD, 0);

  const rallied = rallyBotsToSpot(sim.bots, bot.player.x + 25, bot.player.z, 2, 220);
  assert.ok(rallied >= 1 && rallied <= 2, 'rallyBotsToSpot sends nearest guards to landed supply drop');
});
