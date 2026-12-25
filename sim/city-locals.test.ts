import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  botThink,
  calmBots,
  CITY_LOCAL_TUNE,
  isBotHostile,
  isClearBotSpot,
  provokeBot,
} from './bots.ts';
import {
  collectCityLocalAnchors,
  canClearBody,
  turnedAway,
} from './city-locals.ts';
import { createCoastlineSim, SIM_RULES } from './game.ts';
import { BTN, type InputFrame } from './input.ts';
import { placePlayerOnFoot } from './player.ts';
import { createRng } from './rng.ts';

test('Malibu freeroam populates busy city sidewalks with peaceful locals who never shoot unprovoked', () => {
  const sim = createCoastlineSim({ seed: 4242, startInCar: false });
  assert.equal(sim.bots.length, SIM_RULES.cityBotCount);
  assert.ok(sim.bots.length >= 20, 'freeroam city should feel populated with at least 20 locals');

  const anchors = collectCityLocalAnchors(sim.world, (x, z) => isClearBotSpot(sim.world, x, z));
  assert.ok(anchors.length >= 24, `expected at least 24 clear city sidewalk anchors, got ${anchors.length}`);
  const start = sim.world.map.playerSpawns[0];
  assert.ok(start);
  for (const a of anchors) {
    assert.equal(isClearBotSpot(sim.world, a.x, a.z), true);
    assert.ok(Math.hypot(a.x - start.x, a.z - start.z) >= CITY_LOCAL_TUNE.spawnClearStartMetres);
  }

  const h = sim.primaryHuman();
  const bot = sim.bots[0];
  assert.ok(bot);
  const gy = sim.world.groundAt(0, 220);
  placePlayerOnFoot(h.player, 0, gy, 220, 0);
  placePlayerOnFoot(bot.player, 0, gy, 232, Math.PI);
  assert.equal(isBotHostile(bot, true), false);
  assert.equal(isBotHostile(bot, false), true, 'BR bots stay hostile immediately');

  const frames = new Map<number, InputFrame>();
  let botShots = 0;
  let botThrows = 0;
  for (let i = 0; i < 120; i++) {
    frames.set(1, { b: BTN.ACTIVE, yaw: 0, pitch: 0 });
    const evts = sim.step(frames);
    botShots += evts.filter((e) => e.kind === 'shot' && e.actorId >= 100).length;
    botThrows += evts.filter((e) => e.kind === 'throwable-thrown' && e.actorId >= 100).length;
  }
  assert.equal(botShots, 0, 'unprovoked freeroam locals must not shoot peaceful players');
  assert.equal(botThrows, 0, 'unprovoked freeroam locals must not throw grenades at peaceful players');
  assert.equal(h.player.hp, 100);
  assert.equal(bot.player.walking, true, 'peaceful freeroam locals stroll at casual walking pace');
});

test('firing a weapon in freeroam provokes nearby locals who draw weapons and fight back without shooting other locals', () => {
  const sim = createCoastlineSim({ seed: 7331, startInCar: false });
  const h = sim.primaryHuman();
  const nearby = sim.bots[0];
  const witness = sim.bots[1];
  const farBot = sim.bots[2];
  assert.ok(nearby && witness && farBot);
  const gy = sim.world.groundAt(0, 220);
  placePlayerOnFoot(h.player, 0, gy, 220, 0);
  placePlayerOnFoot(nearby.player, 0, gy, 234, Math.PI);
  placePlayerOnFoot(witness.player, 10, gy, 230, Math.PI);
  placePlayerOnFoot(farBot.player, 400, sim.world.groundAt(400, 120), 120, 0);

  const frames = new Map<number, InputFrame>();
  frames.set(1, { b: BTN.ACTIVE | BTN.FIRE | BTN.FIRE_P, yaw: 0.45, pitch: 0.25 });
  sim.step(frames);

  assert.equal(isBotHostile(nearby, true), true, 'nearby local becomes hostile when player opens fire');
  assert.equal(isBotHostile(witness, true), true, 'witness within gunshot range also aggros');
  assert.equal(isBotHostile(farBot, true), false, 'far local across town stays peaceful');

  let botFiredBack = false;
  for (let i = 0; i < 90 && !botFiredBack; i++) {
    frames.set(1, { b: BTN.ACTIVE, yaw: 0, pitch: 0 });
    const evts = sim.step(frames);
    if (evts.some((e) => e.kind === 'shot' && e.actorId === nearby.id)) botFiredBack = true;
  }
  assert.equal(botFiredBack, true, 'provoked local fires back at the player');
  assert.equal(nearby.player.walking, false, 'provoked local exits casual walking pace');

  nearby.thinkTimer = 0;
  nearby.cachedTargetId = null;
  const onlyOtherBot = [
    { id: witness.id, x: 0, y: gy, z: 228, alive: true, chute: 'none', isBot: true },
  ];
  const frameVsLocal = botThink(nearby, onlyOtherBot, sim.loot, sim.zone, sim.world, createRng(9), 0.1, {
    freeroam: true,
    vehicles: [],
    builds: sim.builds,
  });
  assert.equal(frameVsLocal.b & BTN.FIRE, 0, 'provoked freeroam locals must not shoot other city locals');

  calmBots(sim.bots);
  assert.equal(isBotHostile(nearby, true), false);
  assert.equal(isBotHostile(witness, true), false);
});

test('provokeBot arms a single local immediately and Battle Royale bots fire without provocation', () => {
  const sim = createCoastlineSim({ seed: 551, initialMode: 'br', startInCar: false });
  const bot = sim.bots[0];
  assert.ok(bot);
  const gy = sim.world.groundAt(0, 220);
  placePlayerOnFoot(bot.player, 0, gy, 212, 0);
  bot.inv.slots = [{ id: 'ar', rarity: 'common', mag: 30 }, null];
  bot.inv.activeSlot = 1;
  bot.provokedTimer = 0;
  bot.thinkTimer = 0;
  const target = [{ id: 1, x: 0, y: gy, z: 230, alive: true, chute: 'none' }];
  const brFrame = botThink(bot, target, sim.loot, sim.zone, sim.world, createRng(4), 0.1, {
    freeroam: false,
    vehicles: [],
    builds: sim.builds,
  });
  assert.notEqual(brFrame.b & BTN.FIRE, 0, 'BR bot opens fire without needing provocation');

  provokeBot(bot, 0, 230);
  assert.ok(bot.provokedTimer >= CITY_LOCAL_TUNE.provokedDurationSeconds);
});

test('a player has turned away only from things well behind them', () => {
  const north = { x: 0, z: 0, yaw: 0 };
  assert.equal(turnedAway(north, { x: 0, z: -20 }), true);
  assert.equal(turnedAway(north, { x: 0, z: 20 }), false);
  assert.equal(turnedAway(north, { x: 20, z: 0 }), false, 'the side of the screen still shows it');
  assert.equal(turnedAway(north, { x: 0, z: -4 }), false, 'the camera behind the player still shows it');
});

test('a body may go after eight unseen seconds, or after thirty once the player on foot has turned their back', () => {
  const open = { groundAt: () => 0, shotRayDist: (_o: unknown, _d: unknown, reach: number) => reach };
  const walled = { groundAt: () => 0, shotRayDist: () => 2 };
  const body = { x: 0, z: 60 };
  const facing = { x: 0, y: 0, z: 0, yaw: 0, mode: { kind: 'on-foot' } } as const;
  const away = { ...facing, yaw: Math.PI };
  const seated = { ...away, mode: { kind: 'driving', vehicleId: 1 } } as const;
  assert.equal(canClearBody(walled, body, 7.9, [facing]), false);
  assert.equal(canClearBody(walled, body, 8, [facing]), true);
  assert.equal(canClearBody(walled, { x: 0, z: 20 }, 60, [facing]), false, 'a wall next to the player does not hide a near body from the camera');
  assert.equal(canClearBody(open, body, 600, [facing]), false);
  assert.equal(canClearBody(open, body, 29, [away]), false);
  assert.equal(canClearBody(open, body, 30, [away]), true);
  assert.equal(canClearBody(open, body, 30, [seated]), false, 'the camera of a driver can look anywhere');
  assert.equal(canClearBody(open, body, 30, [away, facing]), false, 'every player counts');
});
