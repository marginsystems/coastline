import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CITY_LOCAL_TUNE, turnedAway } from './city-locals.ts';
import { applyCombatDamage } from './combat.ts';
import { createCoastlineSim } from './game.ts';
import { BTN } from './input.ts';
import { MOVE } from './player.ts';
import { canSee } from './sight.ts';

const PLAN = { watchSeconds: 20, awaySeconds: 40, corner: { x: 900, z: 380 }, bodies: 6, spread: 4 } as const;

function townWithBodies() {
  const sim = createCoastlineSim({ seed: 4242, traffic: [], startInCar: false });
  sim.police.cops.length = 0;
  const p = sim.primaryHuman().player;
  let yaw = 0;
  const step = () => {
    Object.assign(p, { hp: MOVE.maxHp, shield: MOVE.maxShield, alive: true, ragdoll: null });
    sim.police.heat.level = 0;
    sim.step(new Map([[1, { b: BTN.ACTIVE, yaw, pitch: 0 }]]));
  };
  sim.bots.splice(PLAN.bodies);
  sim.bots.forEach((bot, i) => {
    Object.assign(bot.player, { x: p.x + (i - PLAN.bodies / 2) * PLAN.spread, z: p.z + 20 });
    bot.player.y = sim.world.groundAt(bot.player.x, bot.player.z);
  });
  const shoot = () => {
    for (const bot of sim.bots) {
      applyCombatDamage(1, 'Driver', bot, 400, 'AR', false, sim.vehicles, sim.loot, () => {}, [], p.x, p.z, false, sim.world);
      assert.equal(bot.player.alive, false);
    }
  };
  return { sim, p, step, shoot, face: (next: number) => { yaw = next; } };
}

test('a local shot in front of the player lies there while watched, whatever the clock says', () => {
  const { sim, step, shoot } = townWithBodies();
  step();
  shoot();
  const fell = sim.bots.map((bot) => ({ x: bot.player.x, z: bot.player.z }));
  for (let i = 0; i < PLAN.watchSeconds * sim.tickHz; i++) {
    step();
    sim.bots.forEach((bot, at) => {
      const start = fell[at];
      assert.ok(start);
      assert.equal(bot.player.alive, false, `local ${bot.id} got up after ${(i / sim.tickHz).toFixed(2)} s`);
      assert.ok(Math.hypot(bot.player.x - start.x, bot.player.z - start.z) < 3, 'the body stays where it fell');
    });
  }
});

test('locals come back only after lying for a few seconds, from out of sight to out of sight', () => {
  const { sim, p, step, shoot } = townWithBodies();
  step();
  shoot();
  Object.assign(p, PLAN.corner);
  p.y = sim.world.groundAt(p.x, p.z);
  const back = new Map<number, number>();
  for (let i = 1; i <= PLAN.awaySeconds * sim.tickHz && back.size < sim.bots.length; i++) {
    step();
    for (const bot of sim.bots) {
      if (!bot.player.alive || back.has(bot.id)) continue;
      back.set(bot.id, i / sim.tickHz);
      assert.equal(canSee(sim.world, p, bot.player, { always: CITY_LOCAL_TUNE.respawnSeenMetres }), false, `local ${bot.id} appeared in view`);
    }
  }
  assert.equal(back.size, sim.bots.length, 'every local is back in town');
  for (const seconds of back.values()) assert.ok(seconds >= CITY_LOCAL_TUNE.lieSeconds - 0.1, `one was back after ${seconds} s`);
});

test('a player camping next to a body only has to look away for the town to get its local back', () => {
  const { sim, p, step, shoot, face } = townWithBodies();
  step();
  shoot();
  const [body] = sim.bots;
  assert.ok(body);
  face(Math.PI);
  step();
  assert.ok(turnedAway(p, body.player));
  for (let i = 0; i < (CITY_LOCAL_TUNE.watchedLieSeconds - 1) * sim.tickHz; i++) step();
  assert.ok(sim.bots.every((bot) => !bot.player.alive));
  for (let i = 0; i < 4 * sim.tickHz; i++) step();
  assert.ok(sim.bots.every((bot) => bot.player.alive));
});
