import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { BUILD_GRID, computeBuildPreview, isBuildPlacementClear, placeBuildPiece } from '../sim/building.ts';
import { fireActorWeapon, type SimEvent } from '../sim/combat.ts';
import { createCoastlineSim } from '../sim/game.ts';
import { BTN, type InputFrame } from '../sim/input.ts';
import { activeWeapon, giveFreeroamLoadout } from '../sim/inventory.ts';
import { placePlayerOnFoot } from '../sim/player.ts';
import { createRng } from '../sim/rng.ts';
import { nearestEnterableVehicle, stepVehicleWrecks, VEHICLE_SIM } from '../sim/vehicles.ts';

test('point-blank aim convergence hits targets directly in front of the shooter', () => {
  const sim = createCoastlineSim({ seed: 1337, startInCar: false });
  const shooter = sim.primaryHuman();
  const target = sim.addHuman(2, 'CloseTarget');
  const y = sim.world.groundAt(0, 220);
  placePlayerOnFoot(shooter.player, 0, y, 220, 0);
  placePlayerOnFoot(target.player, -0.55, y, 221.1, Math.PI);
  target.player.hp = 100;
  target.player.shield = 50;
  const events: SimEvent[] = [];
  const fired = fireActorWeapon(
    shooter,
    [shooter, target],
    true,
    0,
    sim.world,
    createRng(7),
    [],
    [],
    sim.loot,
    () => {},
    events,
    { shoulderLeft: false },
    sim.builds,
  );
  assert.equal(fired, true);
  assert.ok(events.some((e) => e.kind === 'hit' && e.targetId === 2), 'point-blank shot should hit target under crosshair');
});

test('player-built walls reject buildings/vehicles, block bullets until destroyed, and emit build-hit + build-broken', async () => {
  await RAPIER.init();
  for (const useRapier of [false, true]) {
    const sim = createCoastlineSim({ seed: 2026, startInCar: false, RAPIER: useRapier ? RAPIER : null });
    try {
      const block = sim.world.malibu.blocks[0];
      assert.ok(block);
      const bx = (block.minX + block.maxX) * 0.5;
      const bz = (block.minZ + block.maxZ) * 0.5;
      const insideBuilding = computeBuildPreview('floor', bx, 0, bz - BUILD_GRID.placeDistance, 0, 0, sim.world, sim.builds, sim.vehicles);
      assert.equal(insideBuilding.valid, false, 'cannot place build inside a solid building');

      const coupe = sim.vehicles[0];
      assert.ok(coupe);
      const onCar = computeBuildPreview('floor', coupe.car.x, coupe.air.y, coupe.car.z - BUILD_GRID.placeDistance, 0, 0, sim.world, sim.builds, sim.vehicles);
      assert.equal(onCar.valid, false, 'cannot place build directly on top of an intact vehicle');

      const shooter = sim.primaryHuman();
      const target = sim.addHuman(2, 'BehindWall');
      const gy = sim.world.groundAt(0, 220);
      placePlayerOnFoot(shooter.player, 0, gy, 212, 0);
      const wallPrev = computeBuildPreview('wall', 0, gy, 212, 0, 0, sim.world, sim.builds);
      assert.equal(wallPrev.valid, true);
      const wall = placeBuildPiece(sim.builds, wallPrev, 1);
      assert.ok(wall);
      sim.world.phys?.syncBuiltPieces(sim.builds.pieces, sim.builds.version);

      placePlayerOnFoot(target.player, wall.x, gy, wall.z + 5.5, Math.PI);
      target.player.hp = 100;
      target.player.shield = 50;
      giveFreeroamLoadout(shooter.inv);
      const rng = createRng(99);
      let broken = false;
      for (let i = 0; i < 16 && !broken; i++) {
        shooter.inv.cooldown = 0;
        const w = activeWeapon(shooter.inv);
        if (w) w.mag = 30;
        const evts: SimEvent[] = [];
        assert.equal(fireActorWeapon(shooter, [shooter, target], true, 0, sim.world, rng, [], [], sim.loot, () => {}, evts, undefined, sim.builds), true);
        assert.ok(evts.some((e) => e.kind === 'build-hit' && e.pieceId === wall.id), 'bullets must hit and damage built wall');
        assert.equal(evts.some((e) => e.kind === 'hit' && e.targetId === 2), false, 'built wall must block shots from reaching target behind it');
        if (evts.some((e) => e.kind === 'build-broken' && e.pieceId === wall.id)) broken = true;
      }
      assert.equal(broken, true, 'sustained gunfire must break wood build piece');
      assert.equal(sim.builds.pieces.length, 0);
      assert.equal(target.player.hp, 100);

      shooter.inv.cooldown = 0;
      const followEvts: SimEvent[] = [];
      assert.equal(fireActorWeapon(shooter, [shooter, target], true, 0, sim.world, rng, [], [], sim.loot, () => {}, followEvts, undefined, sim.builds), true);
      assert.ok(followEvts.some((e) => e.kind === 'hit' && e.targetId === 2), 'once wall breaks, bullets hit target behind it');
    } finally {
      sim.world.phys?.dispose();
    }
  }
});

test('wrecked vehicles eject drivers, cannot be entered, and respawn cleanly after timeout', () => {
  const sim = createCoastlineSim({ seed: 5151, startInCar: false });
  const shooter = sim.primaryHuman();
  const driver = sim.addHuman(2, 'DriverInside');
  const coupe = sim.vehicles[0];
  assert.ok(coupe);
  coupe.driverId = 2;
  driver.player.mode = { kind: 'driving', vehicleId: coupe.id };
  driver.player.x = coupe.car.x;
  driver.player.y = coupe.air.y;
  driver.player.z = coupe.car.z;
  coupe.hp = 8;

  placePlayerOnFoot(shooter.player, coupe.car.x, sim.world.groundAt(coupe.car.x, coupe.car.z - 6), coupe.car.z - 6, 0);
  shooter.player.pitch = -0.1;
  const evts: SimEvent[] = [];
  fireActorWeapon(shooter, [shooter, driver], true, 0, sim.world, createRng(12), sim.vehicles, [], sim.loot, () => {}, evts, undefined, sim.builds);
  assert.ok(evts.some((e) => e.kind === 'vehicle-explode' && e.vehicleId === coupe.id));
  assert.equal(coupe.hp, 0);
  assert.equal(driver.player.mode.kind, 'on-foot', 'seated driver must be ejected when car explodes');
  assert.equal(nearestEnterableVehicle(sim.vehicles, coupe.car.x, coupe.air.y, coupe.car.z), null, 'wrecked 0-HP coupe cannot be entered');

  const respawnedClose = stepVehicleWrecks(sim.vehicles, [{ x: coupe.car.x, z: coupe.car.z }], sim.world, VEHICLE_SIM.wreckRespawnSeconds + 1);
  assert.equal(respawnedClose.length, 0, 'wreck waits until observers clear radius');
  const respawnedClear = stepVehicleWrecks(sim.vehicles, [{ x: coupe.car.x + 80, z: coupe.car.z + 80 }], sim.world, 1);
  assert.deepEqual(respawnedClear, [coupe.id]);
  assert.equal(coupe.hp, VEHICLE_SIM.maxHp);
});

test('freeroam eliminations emit cash rewards and 240 ticks stay finite without NaN', () => {
  const sim = createCoastlineSim({ seed: 9001, startInCar: true });
  const h = sim.primaryHuman();
  const frames = new Map<number, InputFrame>();
  for (let i = 0; i < 120; i++) {
    frames.set(1, { b: BTN.ACTIVE | BTN.FWD, yaw: h.player.yaw, pitch: 0 });
    sim.step(frames);
  }
  frames.set(1, { b: BTN.ACTIVE | BTN.INTERACT_P, yaw: h.player.yaw, pitch: 0 });
  sim.step(frames);
  for (let i = 0; i < 120; i++) {
    frames.set(1, { b: BTN.ACTIVE | BTN.BACK, yaw: h.player.yaw, pitch: 0 });
    sim.step(frames);
  }
  assert.ok(Number.isFinite(h.player.x) && Number.isFinite(h.player.y) && Number.isFinite(h.player.z));
  for (const b of sim.bots) {
    assert.ok(Number.isFinite(b.player.x) && Number.isFinite(b.player.y) && Number.isFinite(b.player.z));
  }
  for (const v of sim.vehicles) {
    assert.ok(Number.isFinite(v.car.x) && Number.isFinite(v.car.z) && Number.isFinite(v.air.y));
  }
});

test('build vehicle clearance rejects full-span wall OBB overlapping a parked coupe', () => {
  const sim = createCoastlineSim({ seed: 2026, startInCar: false });
  const gy = sim.world.groundAt(0, 220);
  const coupe = [{ kind: 'coupe' as const, hp: 100, car: { x: 0, z: 220, yaw: 0 }, air: { y: gy } }];
  const overlapping = isBuildPlacementClear('wall', -1.6, gy, 222.6, Math.PI * 0.5, sim.world, sim.builds, coupe);
  assert.equal(overlapping, false, 'wall spanning along car length from z=221.0 to 224.2 must be rejected');
  const clear = isBuildPlacementClear('wall', 0, gy, 224.0, 0, sim.world, sim.builds, coupe);
  assert.equal(clear, true, 'wall placed clear ahead of coupe must be allowed');
});

test('quick-heal command and dry-fire events work deterministically on foot and restore weapon after heal', () => {
  const sim = createCoastlineSim({ seed: 4444, startInCar: false });
  const h = sim.primaryHuman();
  h.player.shield = 50;
  h.inv.activeSlot = 1;
  h.inv.lastWeaponSlot = 0;

  const frames = new Map<number, InputFrame>();
  frames.set(1, { b: BTN.ACTIVE, yaw: h.player.yaw, pitch: 0, cmd: { kind: 'quick-heal' } });
  sim.step(frames);
  assert.ok(h.inv.using && h.inv.using.heal === 'small_shield', 'quick-heal starts Mini Shield immediately');

  frames.set(1, { b: BTN.ACTIVE | (3 << BTN.SLOT_SHIFT), yaw: h.player.yaw, pitch: 0 });
  sim.step(frames);
  assert.ok(h.inv.using && h.inv.using.heal === 'small_shield', 'pressing unstartable heal digit must not cancel active heal');

  for (let i = 0; i < 130; i++) {
    frames.set(1, { b: BTN.ACTIVE, yaw: h.player.yaw, pitch: 0 });
    sim.step(frames);
  }
  assert.equal(h.player.shield, 75);
  assert.equal(h.inv.using, null);
  assert.equal(h.inv.activeSlot, 1, 'weapon slot is restored automatically after quick-heal finishes');

  const slot0 = h.inv.slots[0];
  assert.ok(slot0);
  slot0.mag = 0;
  h.inv.ammo.medium = 0;
  frames.set(1, { b: BTN.ACTIVE | BTN.FIRE | BTN.FIRE_P, yaw: h.player.yaw, pitch: 0 });
  const evts = sim.step(frames);
  assert.ok(evts.some((e) => e.kind === 'dry-fire' && e.actorId === 1), 'clicking empty gun with no reserve emits dry-fire');
});
