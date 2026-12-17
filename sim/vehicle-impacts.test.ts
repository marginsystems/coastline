import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DT } from './clock.ts';
import { createCoastlineSim } from './game.ts';
import { placePlayerOnFoot, stepPlayerRagdoll } from './player.ts';
import { resolveVehicleActorStrikes } from './vehicle-impacts.ts';
import { vehicleSurfaces } from './vehicle-surfaces.ts';
import { bumpPedestrian, stepPedestrianFall, type PedestrianBody } from './world/town.ts';

test('player vehicle strikes on-foot and exiting actors cleanly into ragdoll without leaving them on the roof', () => {
  const sim = createCoastlineSim({ seed: 1337, startInCar: true });
  const hero = sim.primaryHuman();
  const v = sim.vehicles.find((cand) => cand.driverId === hero.id);
  assert.ok(v);
  v.car.x = 0;
  v.car.z = 200;
  v.car.yaw = 0;
  v.car.vx = 0;
  v.car.vz = 18;
  v.car.speed = 18;
  v.car.forwardSpeed = 18;
  v.air.y = 0;

  const target = sim.addHuman(9, 'CopTarget');
  placePlayerOnFoot(target.player, 0.2, 0, 202.3, Math.PI);
  target.player.hp = 100;
  target.player.shield = 0;

  const events: ReturnType<typeof sim.step> = [];
  resolveVehicleActorStrikes(hero.id, hero.name, 'Malibu Coupe', v, [target], sim.vehicles, sim.loot, () => {}, events, sim.world);
  assert.ok(target.player.ragdoll !== null, 'actor hit by bumper must enter ragdoll');
  assert.equal(target.player.ragdoll.source, v.id, 'ragdoll source must ignore striking vehicle roof during launch');
  assert.equal(target.player.alive, false, 'high-speed impact at 18 m/s must knock out a 100-HP target in one hit');
  assert.ok(target.player.vz > v.car.vz, `victim should launch faster than striking car (${target.player.vz.toFixed(1)} vs ${v.car.vz})`);
  assert.ok(target.player.vy >= 1.8 && target.player.vy <= 4.6, `victim should have grounded impact arc without air hover, got vy=${target.player.vy}`);

  for (let i = 0; i < 45; i++) {
    v.car.z += v.car.vz * DT;
    sim.world.vehicleSurfaces = vehicleSurfaces([{ id: v.id, kind: v.kind, x: v.car.x, y: v.air.y, z: v.car.z, yaw: v.car.yaw, vx: v.car.vx, vz: v.car.vz }]);
    if (target.player.ragdoll) stepPlayerRagdoll(target.player, sim.world, DT);
    assert.equal(target.player.platform, undefined, 'struck victim must never land on striking car roof');
  }

  const slowTarget = sim.addHuman(10, 'SlowBump');
  placePlayerOnFoot(slowTarget.player, 0.2, 0, 202.3, Math.PI);
  slowTarget.player.hp = 100;
  slowTarget.player.shield = 0;
  v.car.z = 200;
  v.car.vz = 6;
  v.car.speed = 6;
  v.car.forwardSpeed = 6;
  resolveVehicleActorStrikes(hero.id, hero.name, 'Malibu Coupe', v, [slowTarget], sim.vehicles, sim.loot, () => {}, events, sim.world);
  assert.equal(slowTarget.player.alive, true, 'low-speed 6 m/s bump should damage without 1-hit knockout');
  assert.ok(slowTarget.player.hp > 50 && slowTarget.player.hp < 80, `expected partial damage at 6 m/s, got hp=${slowTarget.player.hp}`);
});

test('bumpPedestrian launches street pedestrians cleanly without air hover and returns them to the road', () => {
  const sim = createCoastlineSim({ seed: 1337, startInCar: true });
  const v = sim.vehicles[0];
  assert.ok(v);
  const car = v.car;
  car.x = 0;
  car.z = 10;
  car.yaw = 0;
  car.vx = 0;
  car.vz = 16;
  const ped: PedestrianBody = {
    x: 0.3, y: 0.02, z: 10.5, yaw: 0, stride: 0, walking: true, waiting: false, down: 0, grace: 0, vx: 0, vz: 0,
  };
  assert.equal(bumpPedestrian(ped, car, 0, 9.5, 0), true);
  assert.ok((ped.vy ?? 0) >= 1.8 && (ped.vy ?? 0) <= 4.5, `expected low crisp arc without air hover, got vy=${ped.vy}`);
  assert.ok(ped.vz > 14, `expected strong forward launch, got vz=${ped.vz}`);
  let peakY = ped.y;
  for (let i = 0; i < 180; i++) {
    stepPedestrianFall(ped, DT);
    peakY = Math.max(peakY, ped.y);
  }
  assert.ok(peakY > 0.2 && peakY < 1.2, `expected realistic pedestrian bounce height, peakY=${peakY.toFixed(2)}`);
  assert.ok(Math.abs(ped.y - 0.02) < 0.05, `expected pedestrian to land back near road, got y=${ped.y.toFixed(2)}`);
});
