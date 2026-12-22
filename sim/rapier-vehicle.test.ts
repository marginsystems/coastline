import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createCoastlineSim } from './game.ts';
import { BTN, type InputFrame } from './input.ts';
import { placeCar } from './world/drive.ts';
import { obbOverlap, VEHICLES } from './world/vehicle-contact.ts';

test('dynamic Rapier ground vehicles accelerate cleanly, settle at road height, and drift without flipping', async () => {
  await RAPIER.init();
  const sim = createCoastlineSim({ seed: 4242, RAPIER, startInCar: true });
  try {
    const hero = sim.vehicles[0];
    assert.ok(hero);
    const startX = hero.car.x;
    const startZ = hero.car.z;

    const frames = new Map<number, InputFrame>();
    for (let i = 0; i < 360; i++) {
      frames.set(1, { b: BTN.ACTIVE | BTN.FWD | BTN.SPRINT, yaw: hero.car.yaw, pitch: 0 });
      sim.step(frames);
    }
    const straightSpeed = hero.car.speed;
    const roadY = sim.world.groundAt(hero.car.x, hero.car.z);
    assert.ok(straightSpeed > 25, `expected strong straight-line acceleration, got ${straightSpeed.toFixed(2)} m/s`);
    assert.ok(Math.hypot(hero.car.x - startX, hero.car.z - startZ) > 35, 'car should travel down the road');
    assert.ok(Math.abs(hero.air.y - roadY) < 0.22, `car ride height drifted from road (${roadY}): y=${hero.air.y.toFixed(3)}`);
    assert.ok(hero.air.rapierOffsets && hero.air.rapierOffsets.length === 4, 'expected 4-wheel Rapier suspension offsets');

    let maxAbsRoll = 0;
    let sawDrift = false;
    for (let i = 0; i < 180; i++) {
      const steerBits = i < 90 ? BTN.RIGHT | BTN.JUMP : BTN.RIGHT;
      frames.set(1, { b: BTN.ACTIVE | BTN.FWD | steerBits, yaw: hero.car.yaw, pitch: 0 });
      sim.step(frames);
      maxAbsRoll = Math.max(maxAbsRoll, Math.abs(hero.air.roll));
      if (hero.car.drifting) sawDrift = true;
    }
    assert.ok(sawDrift, 'handbrake turn at speed should enter Coastline drift state');
    assert.ok(maxAbsRoll < 0.65, `car should remain planted through drift without flipping, maxRoll=${maxAbsRoll.toFixed(3)}`);
    assert.ok(Number.isFinite(hero.car.x) && Number.isFinite(hero.air.y) && Number.isFinite(hero.car.z));
  } finally {
    sim.world.phys?.dispose();
  }
});

test('dynamic Rapier vehicle launches off Malibu ramp with real pitch, airtime, and suspension landing', async () => {
  await RAPIER.init();
  const sim = createCoastlineSim({ seed: 4242, RAPIER, startInCar: true });
  try {
    const hero = sim.vehicles[0];
    assert.ok(hero);
    const ramp = sim.world.malibu.ramps[0];
    assert.ok(ramp, 'Malibu world should have at least one stunt ramp');

    const backX = ramp.x - Math.sin(ramp.yaw) * (ramp.length * 0.5 + 32);
    const backZ = ramp.z - Math.cos(ramp.yaw) * (ramp.length * 0.5 + 32);
    placeCar(hero.car, hero.air, backX, backZ, ramp.yaw);
    hero.air.y = sim.world.groundAt(backX, backZ);
    hero.car.vx = Math.sin(ramp.yaw) * 26;
    hero.car.vz = Math.cos(ramp.yaw) * 26;
    hero.car.speed = 26;
    hero.car.forwardSpeed = 26;

    const frames = new Map<number, InputFrame>();
    let peakY = hero.air.y;
    let sawAirborne = false;
    let sawLanded = false;
    let maxPitchAbs = 0;
    for (let i = 0; i < 480; i++) {
      frames.set(1, { b: BTN.ACTIVE | BTN.FWD | BTN.SPRINT, yaw: ramp.yaw, pitch: 0 });
      sim.step(frames);
      peakY = Math.max(peakY, hero.air.y);
      maxPitchAbs = Math.max(maxPitchAbs, Math.abs(hero.air.pitch));
      if (hero.air.airborne) sawAirborne = true;
      if (hero.air.landed > 1.5) sawLanded = true;
    }
    assert.ok(peakY > ramp.height * 0.75, `expected ramp climb above ${ramp.height * 0.75}, got peakY=${peakY.toFixed(2)}`);
    assert.ok(sawAirborne, 'fast ramp drive should launch dynamic vehicle airborne');
    assert.ok(sawLanded, 'airborne vehicle should register touchdown landing impulse');
    assert.ok(maxPitchAbs > 0.08, `expected real 3D ramp pitch, got maxPitchAbs=${maxPitchAbs.toFixed(3)}`);
  } finally {
    sim.world.phys?.dispose();
  }
});

test('dynamic Rapier corner-hit PIT wakes parked vehicle with 3D spinout and wall slam triggers strikeCar & ejection', async () => {
  await RAPIER.init();
  const sim = createCoastlineSim({ seed: 4242, RAPIER, startInCar: true });
  try {
    const hero = sim.vehicles[0];
    const parked = sim.vehicles[1];
    assert.ok(hero && parked);

    const baseX = hero.car.x;
    const baseZ = hero.car.z;
    const yaw = hero.car.yaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const lx = fz;
    const lz = -fx;

    placeCar(parked.car, parked.air, baseX + fx * 22 + lx * 0.85, baseZ + fz * 22 + lz * 0.85, yaw);
    parked.air.y = sim.world.groundAt(parked.car.x, parked.car.z);
    const parkedStartX = parked.car.x;
    const parkedStartZ = parked.car.z;

    const frames = new Map<number, InputFrame>();
    let maxParkedYawRate = 0;
    let sawImpact = false;
    for (let i = 0; i < 300; i++) {
      frames.set(1, { b: BTN.ACTIVE | BTN.FWD | BTN.SPRINT, yaw, pitch: 0 });
      sim.step(frames);
      maxParkedYawRate = Math.max(maxParkedYawRate, Math.abs(parked.car.yawRate));
      if (hero.car.impact > 2.5 || parked.car.impact > 2.5) sawImpact = true;
    }
    const parkedMoved = Math.hypot(parked.car.x - parkedStartX, parked.car.z - parkedStartZ);
    assert.ok(parkedMoved > 2.0, `corner hit must wake and shove parked Rapier car, moved=${parkedMoved.toFixed(2)}m`);
    assert.ok(maxParkedYawRate > 0.35, `off-center corner hit must induce real 3D yaw spinout, got ${maxParkedYawRate.toFixed(2)} rad/s`);
    assert.ok(sawImpact, 'dynamic car-to-car crash must feed strikeCar impact telemetry');

    sim.setVehicleClass(1, 'gt4rs');
    assert.equal(hero.kind, 'gt4rs');
    for (let i = 0; i < 15; i++) {
      frames.set(1, { b: BTN.ACTIVE | BTN.FWD, yaw: hero.car.yaw, pitch: 0 });
      sim.step(frames);
    }
    assert.ok(Number.isFinite(hero.car.x) && Number.isFinite(hero.air.y), 'class swap must keep Rapier vehicle finite');

    const block = sim.world.malibu.blocks[0];
    assert.ok(block);
    const wallX = (block.minX + block.maxX) * 0.5;
    const startWallZ = block.minZ - 32;
    const human = sim.primaryHuman();
    human.player.mode = { kind: 'driving', vehicleId: hero.id };
    human.player.ragdoll = null;
    hero.driverId = 1;
    placeCar(hero.car, hero.air, wallX, startWallZ, 0);
    hero.air.y = sim.world.groundAt(wallX, startWallZ);
    hero.car.vx = 0;
    hero.car.vz = 32;
    hero.car.speed = 32;
    hero.car.forwardSpeed = 32;

    let ejected = false;
    let wallImpact = 0;
    for (let i = 0; i < 160; i++) {
      frames.set(1, { b: BTN.ACTIVE | BTN.FWD | BTN.SPRINT, yaw: 0, pitch: 0 });
      sim.step(frames);
      wallImpact = Math.max(wallImpact, hero.car.impact);
      const rd = sim.primaryHuman().player.ragdoll;
      if (rd?.ejected) {
        ejected = true;
        break;
      }
    }
    assert.ok(wallImpact > 15, `expected high-speed wall slam impact, got ${wallImpact.toFixed(2)}`);
    assert.ok(ejected, 'hard frontal Rapier wall slam should trigger ejectDriver');
  } finally {
    sim.world.phys?.dispose();
  }
});

test('on-foot KCC collides solidly with dynamic Rapier vehicles and non-Rapier fallback keeps stepFreeCar working', async () => {
  await RAPIER.init();
  const sim = createCoastlineSim({ seed: 4242, RAPIER, startInCar: false });
  try {
    const hero = sim.vehicles[0];
    const human = sim.primaryHuman();
    assert.ok(hero && human);
    const frames = new Map<number, InputFrame>();
    frames.set(1, { b: BTN.ACTIVE, yaw: 0, pitch: 0 });
    sim.step(frames);

    const yaw = hero.car.yaw;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    human.player.x = hero.car.x - fx * 3.4;
    human.player.z = hero.car.z - fz * 3.4;
    human.player.y = sim.world.groundAt(human.player.x, human.player.z);
    human.player.yaw = yaw;
    for (let i = 0; i < 180; i++) {
      frames.set(1, { b: BTN.ACTIVE | BTN.FWD | BTN.SPRINT, yaw, pitch: 0 });
      sim.step(frames);
    }
    const distToCenter = Math.hypot(human.player.x - hero.car.x, human.player.z - hero.car.z);
    assert.ok(distToCenter > 1.2, `on-foot KCC must not walk through dynamic vehicle center, dist=${distToCenter.toFixed(2)}`);
  } finally {
    sim.world.phys?.dispose();
  }

  const fallback = createCoastlineSim({ seed: 4242, startInCar: true });
  const v = fallback.vehicles[0];
  assert.ok(v);
  const frames = new Map<number, InputFrame>();
  for (let i = 0; i < 180; i++) {
    frames.set(1, { b: BTN.ACTIVE | BTN.FWD, yaw: v.car.yaw, pitch: 0 });
    fallback.step(frames);
  }
  assert.ok(v.car.speed > 12, `non-Rapier stepFreeCar fallback should still drive smoothly, got ${v.car.speed.toFixed(2)}`);
  assert.equal(v.air.rapierOffsets, undefined);
});

test('GT4 RS stays planted without bouncing during high-speed drift and rammed parked cars promote into sliding Rapier vehicles', async () => {
  await RAPIER.init();
  const sim = createCoastlineSim({ seed: 7331, startInCar: true, RAPIER });
  try {
    const hero = sim.vehicles[0];
    assert.ok(hero);
    hero.kind = 'gt4rs';
    const frames = new Map<number, InputFrame>();
    for (let i = 0; i < 60; i++) {
      frames.set(1, { b: BTN.ACTIVE | BTN.FWD, yaw: hero.car.yaw, pitch: 0 });
      sim.step(frames);
    }

    const parkedStartX = hero.car.x + Math.sin(hero.car.yaw) * 7.5 + Math.cos(hero.car.yaw) * 0.7;
    const parkedStartZ = hero.car.z + Math.cos(hero.car.yaw) * 7.5 - Math.sin(hero.car.yaw) * 0.7;
    const parkedStartYaw = hero.car.yaw;
    sim.citizenBridge.colliders.push({
      id: -1042,
      x: parkedStartX,
      z: parkedStartZ,
      yaw: parkedStartYaw,
      vx: 0,
      vz: 0,
      speed: 0,
      wrecked: false,
      movable: true,
      parked: true,
      paint: 0x2563eb,
    });
    const beforeVehicles = sim.vehicles.length;
    hero.car.vx = Math.sin(hero.car.yaw) * 24;
    hero.car.vz = Math.cos(hero.car.yaw) * 24;
    hero.car.speed = 24;
    hero.car.forwardSpeed = 24;
    for (let i = 0; i < 90; i++) {
      frames.set(1, { b: BTN.ACTIVE | BTN.FWD, yaw: hero.car.yaw, pitch: 0 });
      sim.step(frames);
    }
    assert.ok(sim.vehicles.length > beforeVehicles, 'ramming a parked car must promote it into a live dynamic vehicle');
    const promoted = sim.vehicles[sim.vehicles.length - 1];
    assert.ok(promoted);
    const moved = Math.hypot(promoted.car.x - parkedStartX, promoted.car.z - parkedStartZ);
    assert.ok(moved > 3.5, `promoted parked car must physically slide away on impact, moved=${moved.toFixed(2)}m`);
    assert.ok(Math.abs(promoted.car.yaw - parkedStartYaw) > 0.25, `promoted parked car must spin on off-center hit, dyaw=${(promoted.car.yaw - parkedStartYaw).toFixed(2)}`);

    let maxHeightDelta = 0;
    for (let i = 0; i < 120; i++) {
      const bits = BTN.ACTIVE | BTN.FWD | BTN.RIGHT | (i < 45 ? BTN.JUMP : 0);
      frames.set(1, { b: bits, yaw: hero.car.yaw, pitch: 0 });
      sim.step(frames);
      const gy = sim.world.groundAt(hero.car.x, hero.car.z);
      maxHeightDelta = Math.max(maxHeightDelta, hero.air.y - gy);
    }
    assert.ok(maxHeightDelta < 0.14, `GT4 RS should stay glued to road during drift without bouncing, maxHeightDelta=${maxHeightDelta.toFixed(3)}`);
  } finally {
    sim.world.phys?.dispose();
  }
});

test('two driven cars meet at their bodywork and never settle inside each other', async () => {
  await RAPIER.init();
  const sim = createCoastlineSim({ seed: 4242, RAPIER, startInCar: true });
  try {
    const [hero, parked] = sim.vehicles;
    assert.ok(hero && parked);
    const { x, z, yaw } = hero.car, fx = Math.sin(yaw), fz = Math.cos(yaw), own = VEHICLES[hero.kind], theirs = VEHICLES[parked.kind];
    for (const [speed, limit] of [[12, 0.03], [25, 0.1]] as const) {
      placeCar(hero.car, hero.air, x, z, yaw);
      placeCar(parked.car, parked.air, x + fx * 9 + fz * 0.9, z + fz * 9 - fx * 0.9, yaw);
      Object.assign(hero.car, { vx: fx * speed, vz: fz * speed, speed, forwardSpeed: speed });
      let deepest = 0, last = 0, moved = false;
      for (let i = 0; i < 60; i++) {
        sim.step(new Map([[1, { b: BTN.ACTIVE | BTN.FWD, yaw: hero.car.yaw, pitch: 0 }]]));
        last = obbOverlap(hero.car.x, hero.car.z, hero.car.yaw, own.halfWidth, own.halfLength, parked.car.x, parked.car.z, parked.car.yaw, theirs.halfWidth, theirs.halfLength)?.overlap ?? 0;
        deepest = Math.max(deepest, last);
        moved ||= parked.car.speed > 2;
      }
      assert.ok(moved, `the parked car was never hit at ${speed} m/s`);
      assert.ok(deepest < limit, `${deepest} m of overlap at ${speed} m/s`);
      assert.ok(last < 0.02);
    }
  } finally {
    sim.world.phys?.dispose();
  }
});
