import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeBuildPreview, placeBuildPiece } from './building.ts';
import {
  alertBot,
  BOT_LOADOUTS,
  BOT_TUNE,
  BOT_WEAPON_PROFILES,
  botThink,
  giveBotFreeroamLoadout,
  isClearBotSpot,
  pickBotRespawnSpot,
  pickClearBotSpot,
  pickOpenStrafeDir,
  provokeBot,
  rallyBotsToSpot,
  spawnBots,
  type BotActor,
  type BotSpotWorldQuery,
} from './bots.ts';
import { createCoastlineSim } from './game.ts';
import { BTN, type InputFrame } from './input.ts';
import { createInventory } from './inventory.ts';
import { placePlayerOnFoot } from './player.ts';
import { createRng } from './rng.ts';
import { overPanel } from './vehicle-surfaces.ts';
import { onAnyRoad } from './world/roads.ts';
import { VEHICLES } from './world/vehicle-contact.ts';

test('street bots respect built cover LOS, swap to close-range weapons, heal out of sight, and react when shot from behind', () => {
  const sim = createCoastlineSim({ seed: 313, startInCar: false });
  const bot = sim.bots[0];
  assert.ok(bot);
  const gy = sim.world.groundAt(0, 220);
  placePlayerOnFoot(bot.player, 0, gy, 212, 0);
  provokeBot(bot, 0, 220);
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

test('pickOpenStrafeDir flips away from walls and deep water toward open space', () => {
  const rightBlocked = {
    groundAt: () => 0,
    isDeepWater: () => false,
    blockedAt: (x: number) => (x < -0.5 ? { minX: -2, maxX: -0.5, minY: 0, maxY: 3, minZ: -2, maxZ: 2 } : null),
    pushCircleOut: () => null,
  };
  assert.equal(pickOpenStrafeDir(rightBlocked, 0, 0, 0, 0, 1.8, 1), -1);
  assert.equal(pickOpenStrafeDir(rightBlocked, 0, 0, 0, 0, 1.8, -1), -1);

  const leftWater = {
    groundAt: () => 0,
    isDeepWater: (x: number) => x > 0.5,
    blockedAt: () => null,
    pushCircleOut: () => null,
  };
  assert.equal(pickOpenStrafeDir(leftWater, 0, 0, 0, 0, 1.8, -1), 1);
});

test('street bots use weapon-aware bursts, sniper crouch-aim, wounded backpedal, corner flank pursuit, and stuck recovery', () => {
  const sim = createCoastlineSim({ seed: 515, startInCar: false });
  const bot = sim.bots[0];
  assert.ok(bot);
  const gy = sim.world.groundAt(0, 220);
  placePlayerOnFoot(bot.player, 0, gy, 212, 0);
  provokeBot(bot, 0, 234);
  bot.inv.slots = [
    { id: 'ar', rarity: 'common', mag: 30 },
    { id: 'shotgun', rarity: 'common', mag: 5 },
  ];
  bot.inv.activeSlot = 1;

  const midTarget = [{ id: 1, x: 0, y: gy, z: 234, alive: true, chute: 'none' }];
  const rng = createRng(19);
  let sawFire = false;
  let sawPause = false;
  bot.thinkTimer = 0;
  for (let i = 0; i < 40; i++) {
    const f = botThink(bot, midTarget, sim.loot, sim.zone, sim.world, rng, 0.05, { freeroam: true, vehicles: [], builds: sim.builds });
    if ((f.b & BTN.FIRE) !== 0) sawFire = true;
    else sawPause = true;
  }
  assert.ok(sawFire && sawPause, 'AR bot should cycle between controlled fire bursts and breath pauses');

  bot.player.hp = 30;
  bot.healCooldown = 5;
  bot.thinkTimer = 0;
  const woundedFrame = botThink(bot, midTarget, sim.loot, sim.zone, sim.world, rng, 0.05, { freeroam: true, vehicles: [], builds: sim.builds });
  assert.notEqual(woundedFrame.b & BTN.BACK, 0, 'wounded bot under fire backpedals even while heal is on cooldown');

  bot.player.hp = 100;
  bot.burstPausing = true;
  bot.burstTimer = 5;
  bot.burstWeapon = 'shotgun';
  bot.inv.slots[0] = { id: 'sniper', rarity: 'rare', mag: 5 };
  bot.cachedTargetId = 1;
  const farTarget = [{ id: 1, x: 0, y: gy, z: 248, alive: true, chute: 'none' }];
  const sniperFrame = botThink(bot, farTarget, sim.loot, sim.zone, sim.world, rng, 0.05, { freeroam: true, vehicles: [], builds: sim.builds });
  assert.equal(bot.burstWeapon, 'sniper', 'weapon change mid-engagement resets burst state to the new weapon');
  assert.equal(bot.burstPausing, false);
  assert.notEqual(sniperFrame.b & BTN.FIRE, 0);
  assert.notEqual(sniperFrame.b & BTN.CROUCH, 0, 'sniper bot crouches to steady shots at range');

  const wallPrev = computeBuildPreview('wall', 0, gy, 215, 0, 0, sim.world, sim.builds);
  assert.equal(wallPrev.valid, true);
  const wall = placeBuildPiece(sim.builds, wallPrev, 1);
  assert.ok(wall);
  const sightedPos = { x: farTarget[0]?.x ?? 0, z: farTarget[0]?.z ?? 248 };
  bot.alertTimer = 0;
  bot.thinkTimer = 0;
  const relocatedHidden = [{ id: 1, x: wall.x + 1.2, y: gy, z: wall.z + 18, alive: true, chute: 'none' }];
  botThink(bot, relocatedHidden, sim.loot, sim.zone, sim.world, rng, 0.05, { freeroam: true, vehicles: [], builds: sim.builds });
  assert.ok(bot.alertTimer > 0, 'healthy bot pursues last-known corner position when enemy ducks behind cover');
  assert.equal(bot.goalX, sightedPos.x, 'pursuit targets last sighted X, not hidden live X');
  assert.equal(bot.goalZ, sightedPos.z, 'pursuit targets last sighted Z, not hidden live Z');

  const zoneIn = { ...sim.zone, cx: 0, cz: 220, r: 120, nextCx: 0, nextCz: 220, nextR: 120 };
  bot.alertTimer = 0;
  bot.cachedTargetId = 1;
  bot.lastSeenX = sightedPos.x;
  bot.lastSeenZ = sightedPos.z;
  bot.hasLastSeen = true;
  bot.thinkTimer = 0;
  botThink(bot, relocatedHidden, sim.loot, zoneIn, sim.world, rng, 0.05, { freeroam: false, vehicles: [], builds: sim.builds });
  assert.ok(bot.alertTimer > 0, 'zone-mode bot pursues last-known corner inside the safe zone');
  assert.equal(bot.goalX, sightedPos.x);
  assert.equal(bot.goalZ, sightedPos.z);

  bot.cachedTargetId = null;
  bot.alertTimer = 0;
  bot.goalX = bot.player.x + 40;
  bot.goalZ = bot.player.z;
  const stuckGoalX = bot.goalX;
  const stuckGoalZ = bot.goalZ;
  bot.progressX = bot.player.x;
  bot.progressZ = bot.player.z;
  bot.stuckTimer = 0;
  for (let i = 0; i < 7; i++) {
    bot.thinkTimer = 0;
    botThink(bot, [], sim.loot, zoneIn, sim.world, rng, 0.05, { freeroam: false, vehicles: [], builds: sim.builds });
  }
  assert.ok(bot.goalX !== stuckGoalX || bot.goalZ !== stuckGoalZ, 'stuck zone bot repicks a clear goal after stalling');
  assert.equal(isClearBotSpot(sim.world, bot.goalX, bot.goalZ), true, 'stuck zone repick stays out of buildings and deep water');
});

test('peaceful locals pick places they can walk straight to, rest off the road, and try elsewhere when held up', () => {
  const sim = createCoastlineSim({ seed: 88, startInCar: false }), { world } = sim, rng = createRng(12), quiet = { freeroam: true, vehicles: [], builds: sim.builds };
  const think = (bot: BotActor): InputFrame => {
    bot.thinkTimer = 0;
    return botThink(bot, [], sim.loot, sim.zone, world, rng, 0.05, quiet);
  };
  const inRoad = (x: number, z: number): boolean => onAnyRoad(world.malibu.index, x, z) !== null;
  let onRoad = 0, blocked = 0, picked = 0;
  for (const bot of sim.bots) {
    think(bot);
    const { x, z } = bot.player, away = Math.hypot(bot.goalX - x, bot.goalZ - z);
    if (away === 0) continue;
    picked++;
    if (inRoad(bot.goalX, bot.goalZ)) onRoad++;
    for (let along = 1.5; along < away; along += 0.5) {
      if (world.pushCircleOut(x + (bot.goalX - x) * along / away, z + (bot.goalZ - z) * along / away, 0.35, 0.3, 1.8) === null) continue;
      blocked++;
      break;
    }
  }
  assert.ok(picked > sim.bots.length * 0.7, `${picked} of ${sim.bots.length} set off`);
  assert.deepEqual({ onRoad, blocked }, { onRoad: 0, blocked: 0 });

  const bot = sim.bots[0], street = world.malibu.roads.find(({ kind }) => kind === 'street'), middle = street?.samples[Math.floor(street.samples.length / 2)];
  assert.ok(bot && street && middle);
  placePlayerOnFoot(bot.player, middle.x, world.groundAt(middle.x, middle.z), middle.z, 0);
  Object.assign(bot, { goalX: middle.x + middle.nx * 4, goalZ: middle.z + middle.nz * 4, peacefulPause: 0, alertTimer: 0 });
  assert.notEqual(think(bot).b & BTN.FWD, 0, 'walks on when the goal is near but the road is not behind them');
  assert.equal(bot.peacefulPause, 0, 'never rests in the road');

  Object.assign(bot, { goalX: middle.x + middle.nx * 30, goalZ: middle.z + middle.nz * 30, progressX: middle.x, progressZ: middle.z, stuckTimer: 0 });
  const { goalX } = bot;
  for (let i = 0; i < 7; i++) think(bot);
  assert.notEqual(bot.goalX, goalX, 'gives up on a place after standing in front of something');
});

test('a local with no open way anywhere leaves the road first, and waits before looking again', () => {
  const sim = createCoastlineSim({ seed: 88, startInCar: false }), { world } = sim, bot = sim.bots[0], rng = createRng(12);
  const street = world.malibu.roads.find(({ kind }) => kind === 'street'), middle = street?.samples[Math.floor(street.samples.length / 2)];
  assert.ok(bot && street && middle);
  const { player } = bot, away = (): number => Math.hypot(bot.goalX - player.x, bot.goalZ - player.z);
  let looks = 0;
  Object.assign(world, {
    pushCircleOut: (x: number, z: number) => {
      if (x === player.x && z === player.z) looks++;
      return Math.abs((x - player.x) * middle.tx + (z - player.z) * middle.tz) > 1 ? { x: 1, z: 0, nx: 1, nz: 0, depth: 1 } : null;
    },
  });
  const think = (): InputFrame => {
    bot.thinkTimer = 0;
    return botThink(bot, [], sim.loot, sim.zone, world, rng, 0.05, { freeroam: true, vehicles: [], builds: sim.builds });
  };
  const arriveAt = (x: number, z: number): void => {
    placePlayerOnFoot(player, x, world.groundAt(x, z), z, 0);
    Object.assign(bot, { goalX: x, goalZ: z, progressX: x + 1, progressZ: z, stuckTimer: 0, peacefulPause: 0, alertTimer: 0 });
    looks = 0;
  };

  arriveAt(middle.x, middle.z);
  for (let i = 0; i < 4; i++) {
    assert.notEqual(think().b & BTN.FWD, 0, 'keeps walking while it stands in the road');
    player.x += (bot.goalX - player.x) / away() * 0.5;
  }
  assert.equal(looks, 2, 'looks for a place, then for the kerb, and not again on the way');
  assert.ok(Math.hypot(bot.goalX - middle.x, bot.goalZ - middle.z) < street.halfWidth + 3, 'takes the short way across');
  assert.equal(bot.peacefulPause, 0);
  assert.equal(onAnyRoad(world.malibu.index, bot.goalX, bot.goalZ), null);

  arriveAt(bot.goalX, bot.goalZ);
  for (let i = 0; i < 10; i++) assert.equal(think().b & BTN.FWD, 0, 'rests off the road');
  assert.equal(looks, 1);
  assert.ok(bot.peacefulPause > 0);
  for (let i = 0; i < 110; i++) think();
  assert.ok(looks > 1 && looks < 5, `${looks} looks in six seconds`);
});

test('a local who stands against a stopped car walks round it', () => {
  const sim = createCoastlineSim({ seed: 88, startInCar: false }), { world } = sim, bot = sim.bots[0], [vehicle] = sim.vehicles;
  assert.ok(bot && vehicle);
  const { car, kind } = vehicle, { player } = bot, you = sim.primaryHuman().player, out = VEHICLES[kind].halfWidth + 0.36;
  const x = car.x + Math.cos(car.yaw) * out, z = car.z - Math.sin(car.yaw) * out;
  placePlayerOnFoot(you, x + 8, world.groundAt(x + 8, z), z, 0);
  let picked = 0;
  for (let i = 0; i < 24; i++) {
    placePlayerOnFoot(player, x, world.groundAt(x, z), z, 0);
    Object.assign(bot, { goalX: x, goalZ: z, thinkTimer: 0, stuckTimer: 0, peacefulPause: 0, alertTimer: 0, provokedTimer: 0 });
    for (let k = 0; k < 20 && Math.hypot(bot.goalX - x, bot.goalZ - z) < 1; k++) {
      bot.peacefulPause = 0;
      sim.step(new Map());
    }
    const away = Math.hypot(bot.goalX - x, bot.goalZ - z);
    if (away < 1) continue;
    picked++;
    for (let along = 0.25; along <= away; along += 0.25) {
      const atX: number = x + (bot.goalX - x) * along / away, atZ: number = z + (bot.goalZ - z) * along / away;
      assert.equal(world.vehicleSurfaces.some((panel) => panel.id === vehicle.id && overPanel(panel, atX, atZ, 0.2)), false, `${atX}, ${atZ} is in the car`);
    }
  }
  assert.ok(picked > 12, String(picked));
});
