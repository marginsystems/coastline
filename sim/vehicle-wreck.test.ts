import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { DT } from './clock.ts';
import { fireActorWeapon, type CombatTarget, type SimEvent } from './combat.ts';
import { createCoastlineSim, type CoastlineSim } from './game.ts';
import { activeWeapon, createInventory, giveFreeroamLoadout } from './inventory.ts';
import { createPlayerState, MOVE } from './player.ts';
import { createRng } from './rng.ts';
import { blastShare, damageDrivenVehicle, damageVehicle, detonateVehicle, isVehicleBurning, stepVehicleBurn, WRECK_BLAST, WRECK_BURN, type WreckScene } from './vehicle-wreck.ts';
import { IDLE_INPUT } from './car.ts';
import { placeCar } from './world/drive.ts';
import { resolveVehicleContacts, stepVehicle, stepVehicleWrecks, VEHICLE_SIM, type Vehicle } from './vehicles.ts';
import { VEHICLES } from './world/vehicle-contact.ts';

function arena(): { readonly sim: CoastlineSim; readonly a: Vehicle; readonly b: Vehicle; readonly c: Vehicle } {
  const sim = createCoastlineSim({ seed: 4242, startInCar: false });
  const [a, b, c] = sim.vehicles;
  assert.ok(a && b && c);
  const x = a.car.x;
  const z = a.car.z;
  const yaw = a.car.yaw;
  placeCar(a.car, a.air, x, z, yaw);
  a.air.y = sim.world.groundAt(x, z);
  placeCar(b.car, b.air, x + 3, z, yaw);
  b.air.y = sim.world.groundAt(x + 3, z);
  placeCar(c.car, c.air, x + 60, z, yaw);
  c.air.y = sim.world.groundAt(x + 60, z);
  return { sim, a, b, c };
}

function target(id: number, x: number, y: number, z: number): CombatTarget {
  const player = createPlayerState(x, y, z);
  player.shield = 0;
  return { id, name: `P${id}`, player, inv: createInventory() };
}

function scene(sim: CoastlineSim, targets: readonly CombatTarget[], events: SimEvent[]): WreckScene {
  return { vehicles: sim.vehicles, targets, world: sim.world, loot: sim.loot, onEliminated: () => {}, events };
}

test('blast falloff is full at the centre, linear, and zero at the radius', () => {
  assert.equal(blastShare(0, 10), 1);
  assert.equal(blastShare(5, 10), 0.5);
  assert.equal(blastShare(10, 10), 0);
  assert.equal(blastShare(14, 10), 0);
  assert.ok(blastShare(2, 10) > blastShare(6, 10));
});

test('vehicle damage reports destruction exactly once', () => {
  const { a } = arena();
  assert.equal(damageVehicle(a, VEHICLE_SIM.maxHp - 1), false);
  assert.equal(a.hp, 1);
  assert.equal(damageVehicle(a, 30), true);
  assert.equal(a.hp, 0);
  assert.equal(damageVehicle(a, 30), false);
  assert.equal(a.hp, 0);
});

test('a detonation throws the car up with spin, ejects and hurts the driver, and splashes bystanders with falloff', () => {
  const { sim, a } = arena();
  const ground = sim.world.groundAt(a.car.x, a.car.z);
  const driver = target(1, a.car.x, ground, a.car.z);
  driver.player.mode = { kind: 'driving', vehicleId: a.id };
  a.driverId = 1;
  const near = target(2, a.car.x - 3, ground, a.car.z);
  const mid = target(3, a.car.x - 6, ground, a.car.z);
  const far = target(4, a.car.x - 20, ground, a.car.z);
  const events: SimEvent[] = [];
  a.hp = 0;
  const blown = detonateVehicle(a, a.car.x, a.car.z - 10, { id: 9, name: 'Shooter' }, scene(sim, [driver, near, mid, far], events));

  assert.deepEqual(blown.slice(0, 1), [a.id]);
  const boom = events.find((e) => e.kind === 'vehicle-explode');
  assert.ok(boom && boom.kind === 'vehicle-explode');
  assert.equal(boom.driverId, 1);
  assert.equal(boom.attackerId, 9);
  assert.equal(a.driverId, null);
  assert.equal(driver.player.mode.kind, 'on-foot');
  assert.equal(driver.player.hp, MOVE.maxHp - Math.round(WRECK_BLAST.playerMaxDamage * WRECK_BLAST.occupantShare));
  assert.ok(driver.player.ragdoll !== null);

  const lostNear = MOVE.maxHp - near.player.hp;
  const lostMid = MOVE.maxHp - mid.player.hp;
  assert.equal(lostNear, Math.round(WRECK_BLAST.playerMaxDamage * blastShare(3, WRECK_BLAST.playerRadius)));
  assert.ok(lostNear > lostMid && lostMid > 0);
  assert.equal(far.player.hp, MOVE.maxHp);
  assert.equal(far.player.ragdoll, null);

  assert.ok(a.air.airborne);
  assert.ok(a.air.vy >= WRECK_BLAST.liftSpeed);
  assert.ok(Math.abs(a.car.yawRate) > 0);
  assert.ok(a.car.vz > 0, 'wreck is pushed away from the blast source');
  let peak = a.air.y;
  for (let i = 0; i < 240; i++) {
    stepVehicle(a, IDLE_INPUT, sim.world, DT);
    peak = Math.max(peak, a.air.y);
  }
  assert.ok(peak > ground + 1.5, `wreck should rise well clear of the ground, peaked at ${peak - ground}`);
  assert.equal(a.air.airborne, false, 'wreck lands again');
});

test('a blast chains into weakened cars, shoves wrecks, and leaves distant cars alone', () => {
  const { sim, a, b, c } = arena();
  b.hp = 20;
  const events: SimEvent[] = [];
  a.hp = 0;
  const blown = detonateVehicle(a, a.car.x, a.car.z, { id: 9, name: 'Shooter' }, scene(sim, [], events));
  assert.deepEqual(blown, [a.id, b.id]);
  assert.equal(events.filter((e) => e.kind === 'vehicle-explode').length, 2);
  assert.equal(b.hp, 0);
  assert.equal(c.hp, VEHICLE_SIM.maxHp);
  assert.ok(a.car.speed > 0, 'first wreck gets shoved by the chained blast');

  const { sim: sim2, a: a2, b: b2 } = arena();
  const events2: SimEvent[] = [];
  a2.hp = 0;
  detonateVehicle(a2, a2.car.x, a2.car.z, { id: 9, name: 'Shooter' }, scene(sim2, [], events2));
  assert.equal(b2.hp, VEHICLE_SIM.maxHp - Math.round(WRECK_BLAST.vehicleMaxDamage * blastShare(3, WRECK_BLAST.vehicleRadius)));
  assert.ok(b2.car.speed > 0 && b2.car.vx > 0, 'healthy neighbour is shoved away');
  assert.equal(events2.filter((e) => e.kind === 'vehicle-explode').length, 1);
});

test('the same detonation is deterministic', () => {
  const run = (): string => {
    const { sim, a, b } = arena();
    a.hp = 0;
    detonateVehicle(a, a.car.x - 4, a.car.z, { id: 9, name: 'Shooter' }, scene(sim, [], []));
    for (let i = 0; i < 120; i++) {
      for (const v of sim.vehicles) stepVehicle(v, IDLE_INPUT, sim.world, DT);
      stepVehicleWrecks(sim.vehicles, [], sim.world, DT);
    }
    return [a, b].map((v) => `${v.car.x},${v.air.y},${v.car.z},${v.car.yaw},${v.hp}`).join('|');
  };
  assert.equal(run(), run());
});

test('a wreck stays solid, shovable, and respawns intact', () => {
  const { sim, a, b } = arena();
  a.hp = 0;
  detonateVehicle(a, a.car.x, a.car.z, { id: 9, name: 'Shooter' }, scene(sim, [], []));
  for (let i = 0; i < 300; i++) {
    for (const v of sim.vehicles) stepVehicle(v, IDLE_INPUT, sim.world, DT);
    stepVehicleWrecks(sim.vehicles, [{ x: a.car.x, z: a.car.z }], sim.world, DT);
  }
  assert.equal(a.hp, 0, 'observer nearby keeps the wreck in place');
  const restX = a.car.x;
  b.hp = VEHICLE_SIM.maxHp;
  placeCar(b.car, b.air, a.car.x - 4, a.car.z, Math.PI / 2);
  b.air.y = sim.world.groundAt(b.car.x, b.car.z);
  b.driverId = 7;
  for (let i = 0; i < 90; i++) {
    stepVehicle(b, { ...IDLE_INPUT, throttle: 1 }, sim.world, DT);
    stepVehicle(a, IDLE_INPUT, sim.world, DT);
    for (const v of [a, b]) v.air.y = Math.max(v.air.y, sim.world.groundAt(v.car.x, v.car.z));
    stepVehicleWrecks([a], [{ x: a.car.x, z: a.car.z }], sim.world, DT);
    resolveVehicleContacts([a, b]);
  }
  assert.ok(a.car.x > restX + 0.3, `rammed wreck should be shoved, moved ${a.car.x - restX}`);
  a.wreckTimer = VEHICLE_SIM.wreckRespawnSeconds;
  stepVehicleWrecks([a], [], sim.world, DT);
  assert.equal(a.hp, VEHICLE_SIM.maxHp);
  assert.equal(a.air.airborne, false);
});

test('every vehicle hp-loss path emits vehicle-explode when it destroys a car', () => {
  const bullets = arena();
  const shooter = target(1, bullets.a.car.x, bullets.sim.world.groundAt(bullets.a.car.x, bullets.a.car.z - 8), bullets.a.car.z - 8);
  giveFreeroamLoadout(shooter.inv);
  const slot = activeWeapon(shooter.inv);
  assert.ok(slot);
  shooter.player.yaw = 0;
  shooter.player.pitch = -0.08;
  bullets.a.hp = 1;
  const bulletEvents: SimEvent[] = [];
  fireActorWeapon(shooter, [shooter], false, 0, bullets.sim.world, createRng(1), bullets.sim.vehicles, [], bullets.sim.loot, () => {}, bulletEvents);
  assert.ok(bulletEvents.some((e) => e.kind === 'vehicle-hit' && e.destroyed), 'bullet kill flags the hit');
  assert.ok(bulletEvents.some((e) => e.kind === 'vehicle-explode' && e.vehicleId === bullets.a.id), 'bullet kill explodes');

  const splash = arena();
  splash.b.hp = 1;
  splash.a.hp = 0;
  const splashEvents: SimEvent[] = [];
  detonateVehicle(splash.a, splash.a.car.x, splash.a.car.z, { id: 9, name: 'Shooter' }, scene(splash.sim, [], splashEvents));
  assert.ok(splashEvents.some((e) => e.kind === 'vehicle-explode' && e.vehicleId === splash.b.id), 'splash kill explodes');

  const remote = arena();
  const driver = target(1, remote.a.car.x, remote.a.air.y, remote.a.car.z);
  driver.player.mode = { kind: 'driving', vehicleId: remote.a.id };
  remote.a.driverId = 1;
  const remoteEvents: SimEvent[] = [];
  remote.a.car.yaw = 0;
  const first = damageDrivenVehicle(driver, 100, { id: 0, name: 'Remote' }, remote.a.car.x, remote.a.car.z - 20, scene(remote.sim, [driver], remoteEvents));
  assert.deepEqual(first, { destroyed: false, killed: false });
  assert.equal(driver.player.hp, MOVE.maxHp, 'bullets into a car hit the car, not the driver');
  const rearHit = remoteEvents.find((e) => e.kind === 'vehicle-hit');
  assert.ok(rearHit && rearHit.kind === 'vehicle-hit');
  assert.ok(Math.abs(rearHit.x - remote.a.car.x) < 1e-4);
  assert.ok(Math.abs(rearHit.z - (remote.a.car.z - VEHICLES[remote.a.kind].halfLength)) < 1e-4, 'rear peer hit projects to rear bumper');
  const sideEvents: SimEvent[] = [];
  damageDrivenVehicle(driver, 25, { id: 0, name: 'Remote' }, remote.a.car.x + 20, remote.a.car.z, scene(remote.sim, [driver], sideEvents));
  const sideHit = sideEvents.find((e) => e.kind === 'vehicle-hit');
  assert.ok(sideHit && sideHit.kind === 'vehicle-hit');
  assert.ok(Math.abs(sideHit.x - (remote.a.car.x + VEHICLES[remote.a.kind].halfWidth)) < 1e-4, 'side peer hit projects to facing door');
  assert.ok(Math.abs(sideHit.z - remote.a.car.z) < 1e-4);
  const second = damageDrivenVehicle(driver, VEHICLE_SIM.maxHp, { id: 0, name: 'Remote' }, remote.a.car.x, remote.a.car.z - 20, scene(remote.sim, [driver], remoteEvents));
  assert.equal(second.destroyed, true);
  assert.ok(remoteEvents.some((e) => e.kind === 'vehicle-explode' && e.vehicleId === remote.a.id), 'remote kill explodes');
  assert.equal(driver.player.mode.kind, 'on-foot');
  assert.ok(driver.player.hp < MOVE.maxHp);

  const sim = createCoastlineSim({ seed: 4242 });
  const human = sim.primaryHuman();
  assert.equal(human.player.mode.kind, 'driving');
  const external = sim.applyExternalVehicleDamage(1, 'Remote', VEHICLE_SIM.maxHp, human.player.x, human.player.z - 15);
  assert.equal(external.destroyed, true);
  assert.ok(external.events.some((e) => e.kind === 'vehicle-explode'));
  assert.equal(human.player.mode.kind, 'on-foot');
});

test('only the wreck module and player combat write hp losses', () => {
  const write = /\.hp\s*(-=|=\s*Math\.max\(\s*0\s*,)/;
  const owners = new Map<string, RegExp>([
    ['sim/vehicle-wreck.ts', /\bvehicle\.hp\b/],
    ['sim/combat.ts', /\bp\.hp\b/],
    ['sim/building.ts', /\bpiece\.hp\b/],
  ]);
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
    const path = join(dir, name).replace(/\\/g, '/');
    if (statSync(path).isDirectory()) return walk(path);
    return path.endsWith('.ts') && !path.endsWith('.test.ts') ? [path] : [];
  });
  for (const path of [...walk('sim'), ...walk('src')]) {
    const lines = readFileSync(path, 'utf8').split('\n');
    lines.forEach((line, i) => {
      if (!write.test(line)) return;
      const owner = owners.get(path);
      assert.ok(owner, `${path}:${i + 1} lowers hp outside the wreck module`);
      assert.match(line, owner, `${path}:${i + 1} lowers hp of something other than ${owner}`);
    });
  }
});

test('a grounded lethal wreck impact stops the victim in place while survivors are thrown', () => {
  const { sim, a } = arena();
  const down = target(7, a.car.x - 2, a.air.y, a.car.z);
  const standing = target(8, a.car.x - 2, a.air.y, a.car.z + 1);
  down.player.hp = 1;
  down.player.vx = 4;
  a.hp = 0;
  detonateVehicle(a, a.car.x, a.car.z - 10, { id: 9, name: 'Shooter' }, scene(sim, [down, standing], []));
  assert.equal(down.player.alive, false);
  assert.equal(down.player.vx, 0);
  assert.equal(down.player.ragdoll, null);
  assert.ok(standing.player.alive && standing.player.ragdoll);
});

test('a critically burning vehicle drains HP to zero over burnSeconds and detonates into an unusable wreck', () => {
  const { sim, a } = arena();
  a.hp = Math.round(VEHICLE_SIM.maxHp * WRECK_BURN.igniteHpShare);
  assert.equal(isVehicleBurning(a), true);
  const events: SimEvent[] = [];
  const sc = scene(sim, [], events);
  let blown: number[] = [];
  for (let i = 0; i < 780 && a.hp > 0; i++) {
    blown = stepVehicleBurn([a], DT, sc);
  }
  assert.equal(a.hp, 0);
  assert.equal(isVehicleBurning(a), false);
  assert.deepEqual(blown, [a.id]);
  assert.ok(events.some((e) => e.kind === 'vehicle-explode' && e.vehicleId === a.id));
  assert.ok(a.air.airborne);
});
