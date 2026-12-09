import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCoastlineSim } from './game.ts';
import { BTN, type InputFrame } from './input.ts';
import { activeWeapon } from './inventory.ts';
import { townWeather } from './world/town-weather.ts';

test('bullets damage and explode vehicles, traffic hits launch ragdoll, auto-reload fires, and sun shadows stay stable', () => {
  const w0 = townWeather(0);
  const w1 = townWeather(180);
  assert.equal(w0.angle, w1.angle);
  assert.equal(w0.day, w1.day);

  const sim = createCoastlineSim({ seed: 4242, startInCar: false });
  const h = sim.primaryHuman();
  const coupe = sim.vehicles[0];
  assert.ok(coupe);
  h.player.x = coupe.car.x;
  h.player.z = coupe.car.z - 6;
  h.player.y = sim.world.groundAt(h.player.x, h.player.z);
  h.player.yaw = 0;
  h.player.pitch = -0.1;

  const slot = activeWeapon(h.inv);
  assert.ok(slot);
  slot.mag = 1;

  const frames = new Map<number, InputFrame>();
  frames.set(1, { b: BTN.ACTIVE | BTN.FIRE | BTN.FIRE_P, yaw: 0, pitch: -0.1 });
  const evts = sim.step(frames);
  assert.ok(evts.some((e) => e.kind === 'vehicle-hit'), 'expected vehicle-hit when shooting coupe');
  assert.ok(evts.some((e) => e.kind === 'reload'), 'expected auto-reload when firing last round');
  assert.ok(coupe.hp < 350);

  coupe.hp = 10;
  h.inv.reloading = 0;
  slot.mag = 5;
  h.inv.cooldown = 0;
  const blastEvts = sim.step(frames);
  assert.ok(blastEvts.some((e) => e.kind === 'vehicle-explode'), 'expected vehicle-explode at 0 hp');
  assert.ok(h.player.ragdoll !== null, 'expected nearby player ragdolled by explosion');

  h.player.ragdoll = null;
  h.player.hp = 100;
  h.player.shield = 50;
  const hitEvts = sim.hitActorFromTraffic(1, h.player.x - 1, h.player.z, 12, 0, 12);
  assert.ok(hitEvts.some((e) => e.kind === 'player-damaged'), 'expected player-damaged from traffic impact');
  assert.ok(h.player.ragdoll !== null, 'expected ragdoll launch from traffic car hit');
  assert.ok(h.player.shield < 50 || h.player.hp < 100);
});
