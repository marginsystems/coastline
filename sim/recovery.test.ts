import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCoastlineSim } from './game.ts';
import { BTN, type InputFrame } from './input.ts';
import { WARD } from './world/hospital.ts';

test('each hospital accepts nearby casualties, clears pursuit, protects the rise and opens onto the street', () => {
  const sim = createCoastlineSim({ startInCar: false });
  const human = sim.primaryHuman(), p = human.player, hospitals = sim.world.malibu.hospitals;
  sim.bots.length = 0;
  assert.equal(hospitals.size, WARD.sites.length);
  const go = new Map<number, InputFrame>([[1, { b: BTN.ACTIVE | BTN.FWD, yaw: 0, pitch: 0 }]]);
  let auto = true;
  for (const room of hospitals.values()) {
    p.x = room.x + 18;
    p.z = room.z + 6;
    p.alive = false;
    p.hp = 0;
    sim.police.heat.level = 2;
    if (auto) {
      for (let i = 0; i < sim.tickHz * 3 && !p.alive; i++) sim.step(new Map());
      auto = false;
    } else sim.step(new Map([[1, { b: 0, yaw: 2, pitch: 0, cmd: { kind: 'respawn' } }]]));
    assert.equal(p.recovery > 0 && p.alive, true);
    assert.equal(sim.police.heat.level, 0);
    assert.equal(p.x, room.x);
    assert.equal(p.z, room.z + WARD.standZ);
    assert.equal(sim.world.blockedAt(p.x, p.y, p.z, p.height), null);
    assert.ok(sim.world.blockedAt(room.x, p.y, room.z + WARD.bedZ, p.height));
    sim.applyExternalDamage(1, 'Other', 'Test', 200, p.x + 1, p.z, { vx: 7, vy: 4, vz: 1 });
    assert.equal(p.ragdoll, null);
    assert.equal(p.vx, 0);
    assert.equal(p.hp, 100);
    for (let i = 0; i < sim.tickHz * 3 && p.recovery > 0; i++) sim.step(go);
    assert.equal(p.recovery, 0);
    assert.equal(p.z, room.z + WARD.standZ);
    for (let i = 0; i < sim.tickHz * 2; i++) sim.step(go);
    assert.ok(p.z > room.z + 1, room.name + ' ' + (p.z - room.z));
  }
});
