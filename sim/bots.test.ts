import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeBuildPreview, placeBuildPiece } from './building.ts';
import {
  alertBot,
  BOT_LOADOUTS,
  BOT_TUNE,
  botThink,
  giveBotFreeroamLoadout,
  isClearBotSpot,
  pickBotRespawnSpot,
  pickClearBotSpot,
  rallyBotsToSpot,
  spawnBots,
  type BotSpotWorldQuery,
} from './bots.ts';
import { createCoastlineSim } from './game.ts';
import { BTN } from './input.ts';
import { createInventory } from './inventory.ts';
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

  const slot0 = bot.inv.slots[0];
  assert.ok(slot0);
  slot0.mag = 0;
  bot.inv.reloading = 1.2;
  bot.inv.reloadTotal = 2.0;
  bot.thinkTimer = 0;
  const reloadingFrame = botThink(bot, closeOpenTarget, sim.loot, sim.zone, sim.world, createRng(5), 0.1, {
    freeroam: true,
    vehicles: [],
    builds: sim.builds,
  });
  assert.equal(reloadingFrame.b & BTN.SWAP_P, 0, 'actively reloading bot must not cancel its reload to swap weapons');
  assert.notEqual(reloadingFrame.b & BTN.BACK, 0, 'reloading bot under fire backs away while facing target');
  assert.equal(reloadingFrame.b & BTN.FIRE, 0);

  alertBot(bot, bot.player.x + 2, bot.player.z + 2);
  botThink(bot, [], sim.loot, sim.zone, sim.world, createRng(6), 0.1, { freeroam: true });
  assert.equal(bot.alertTimer, 0, 'reaching an alert spot with no enemy clears alertTimer so bot resumes patrolling');
});

test('bots receive varied weapon archetypes and respawn away from nearby human players', () => {
  const rng = createRng(91);
  const primaries = new Set<string>();
  const secondaries = new Set<string>();
  for (let i = 0; i < BOT_LOADOUTS.length; i++) {
    const inv = createInventory();
    giveBotFreeroamLoadout(inv, i, rng);
    assert.ok(inv.slots[0] && inv.slots[1]);
    primaries.add(inv.slots[0].id);
    secondaries.add(inv.slots[1].id);
  }
  assert.ok(primaries.size >= 3, 'freeroam bots span AR, SMG, and Sniper primaries');
  assert.ok(secondaries.size >= 3, 'freeroam bots span Shotgun, Sniper, and SMG secondaries');

  const spawns = [
    { x: 0, z: 0 },
    { x: 12, z: 10 },
    { x: 120, z: 0 },
  ];
  const safe = pickBotRespawnSpot(spawns, [{ x: 2, z: 3 }], 0);
  assert.deepEqual(safe, { x: 120, z: 0 }, 'skips spawn points within respawnMinHumanDist');

  const crowded = pickBotRespawnSpot(
    [{ x: 0, z: 0 }, { x: 25, z: 0 }],
    [{ x: 2, z: 0 }],
    0,
  );
  assert.deepEqual(crowded, { x: 25, z: 0 }, 'falls back to furthest spawn when all spots are crowded');
});

test('spawnBots and pickClearBotSpot keep every Malibu street bot out of buildings and deep water', () => {
  const sim = createCoastlineSim({ seed: 4242, startInCar: false });
  for (const seed of [1, 7, 42, 999]) {
    const spawned = spawnBots(12, sim.world, createRng(seed), false);
    for (const bot of spawned) {
      assert.equal(
        isClearBotSpot(sim.world, bot.player.x, bot.player.z),
        true,
        `seed ${seed} bot ${bot.name} at (${bot.player.x.toFixed(1)}, ${bot.player.z.toFixed(1)}) must not spawn inside a wall or deep water`,
      );
    }
  }

  const mockWorld: BotSpotWorldQuery = {
    groundAt: () => 0,
    isDeepWater: (x) => x < 80,
    blockedAt: () => null,
    pushCircleOut: () => null,
    map: {
      ...sim.world.map,
      playerSpawns: [{ x: 100, y: 0, z: 50, yaw: 0 }],
    },
  };
  const [px, pz] = pickClearBotSpot(mockWorld, 0, 0, 18, createRng(3));
  assert.equal(px, 100);
  assert.equal(pz, 50);
});
