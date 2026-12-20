import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BENCH } from './bench.ts';
import { createCoastlineSim } from './game.ts';
import { BTN } from './input.ts';
import { IMPACT_RULES, pedestrianBody, resolveCopPedestrianHits } from './vehicle-impacts.ts';
import { MOVE, placePlayerOnFoot } from './player.ts';

function sidewalk() {
  const sim = createCoastlineSim({ startInCar: false });
  const [car] = sim.police.cops;
  assert.ok(car);
  sim.bots.length = sim.police.cops.length = 0;
  const p = sim.primaryHuman().player;
  const seat = sim.world.malibu.scenery.sidewalk.street.benches[0];
  assert.ok(seat);
  const point = (front: number) => ({ x: seat.x + Math.sin(seat.yaw) * front, z: seat.z + Math.cos(seat.yaw) * front });
  const place = (front: number) => {
    const { x, z } = point(front);
    placePlayerOnFoot(p, x, sim.world.groundAt(x, z), z, seat.yaw + Math.PI);
  };
  const step = (b = 0) => sim.step(new Map([[1, { b: b | BTN.ACTIVE, yaw: 0, pitch: 0 }]]));
  return { sim, p, seat, place, point, step, car };
}

test('F walks around the back of the bench, turns, sits until prompted, then stands in place', () => {
  const { sim, p, seat, place, point, step } = sidewalk();
  place(-1.3);
  assert.equal(sim.interactPrompt(1)?.kind, 'bench');
  step(BTN.INTERACT_P);
  const phases = new Set<string>();
  for (let i = 0; i < 6 * sim.tickHz; i++) {
    const { x, z } = p;
    step();
    assert.equal(p.mode.kind, 'bench');
    phases.add(p.mode.phase);
    assert.ok(Math.hypot(p.x - x, p.z - z) <= BENCH.speed / sim.tickHz + BENCH.arrive);
    assert.ok(!sim.world.blockedAt(p.x, p.y + 0.08, p.z, p.height));
  }
  assert.deepEqual([...phases], ['approach', 'turn', 'sit', 'rest']);
  assert.ok(Math.cos(p.yaw - seat.yaw) > 0.99999);
  const end = point(BENCH.front);
  assert.ok(Math.hypot(p.x - end.x, p.z - end.z) < 0.001);
  assert.match(sim.interactPrompt(1)?.label ?? '', /Stand up/);
  step(BTN.INTERACT_P);
  for (let i = 0; i < sim.tickHz; i++) step();
  assert.equal(p.mode.kind, 'on-foot');
  assert.equal(p.height, MOVE.standHeight);
});

test('the closest guided target wins, new movement cancels approach, occupied and displaced benches are skipped', () => {
  const { sim, p, seat, place, point, step } = sidewalk();
  const car = sim.vehicles[0];
  assert.ok(car);
  Object.assign(car.car, point(3.9), { yaw: seat.yaw + Math.PI / 2 });
  car.driverId = null;
  car.air.y = seat.y;
  place(2.41);
  assert.equal(sim.interactPrompt(1)?.kind, 'vehicle');
  place(1.6);
  assert.equal(sim.interactPrompt(1)?.kind, 'bench');
  step(BTN.INTERACT_P | BTN.FWD);
  step(BTN.FWD);
  assert.equal(p.mode.kind, 'bench');
  const second = sim.addHuman(2, 'Guest').player;
  placePlayerOnFoot(second, p.x, p.y, p.z, p.yaw);
  assert.notEqual(sim.interactPrompt(2)?.kind, 'bench');
  step(BTN.LEFT);
  assert.equal(p.mode.kind, 'on-foot');
  sim.world.malibu.released.set(seat.prop, seat.prop);
  assert.notEqual(sim.interactPrompt(1)?.kind, 'bench');
});

test('traffic clears the boots of a seated player and a direct impact interrupts the pose', () => {
  const { sim, p, seat, place, point, step, car } = sidewalk();
  place(1.1);
  step(BTN.INTERACT_P);
  for (let i = 0; i < 4 * sim.tickHz; i++) step();
  const body = pedestrianBody(p);
  assert.ok(body && Math.hypot(body.x - seat.x, body.z - seat.z) < 0.1);
  const health = p.hp + p.shield;
  const speed = 8;
  const drive = (front: number) => {
    const { x, z } = point(front);
    const yaw = seat.yaw + Math.PI / 2;
    Object.assign(car, { yaw, x: x - Math.sin(yaw), z: z - Math.cos(yaw), speed, mode: 'chase' });
    resolveCopPedestrianHits([car], [sim.primaryHuman()], sim.vehicles, sim.loot, () => {}, [], sim.world);
  };
  drive(1.9);
  assert.equal(p.mode.kind, 'bench');
  assert.equal(p.hp + p.shield, health);
  drive(0.8);
  assert.ok(p.ragdoll);
  assert.equal(p.hp + p.shield, health - Math.round(speed * IMPACT_RULES.damagePerSpeed));
  assert.equal(p.mode.kind, 'on-foot');
  assert.equal(pedestrianBody(p), null);
});
