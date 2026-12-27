import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { createRapierPhysics } from './physics.ts';
import { M } from './dmath.ts';
import { BTN } from './input.ts';
import { createPlayerState, launchPlayerRagdoll, MOVE, placePlayerOnFoot, stepPlayerOnFoot, stepPlayerRagdoll } from './player.ts';
import { createWorld, WORLD_PHYS, type BoxCollider } from './world.ts';

test('overlap correction steps onto a low tread but never climbs a wall to the roof', () => {
  const world = createWorld();
  const p = createPlayerState(0, 0, 220);
  const panel = { minX: -1, maxX: 1, minZ: 219, maxZ: 221, minY: 0, maxY: 4.5 };
  world.dynamicColliders = [panel];
  placePlayerOnFoot(p, 0, 0, 220, 0);
  const step = () => stepPlayerOnFoot(p, { b: BTN.ACTIVE, yaw: 0, pitch: 0 }, world, 1 / 60);
  step();
  assert.ok(p.y < MOVE.stepHeight);
  panel.maxY = 0.27;
  step();
  assert.ok(p.y >= panel.maxY && p.y <= MOVE.stepHeight);
});

test('buffered jump triggers ledge mantle when vy drops into window and clears crouch state', () => {
  const world = createWorld();
  const ledge: BoxCollider = { minX: -2, minY: 0, minZ: 220.4, maxX: 2, maxY: 1.2, maxZ: 222.2 };
  world.dynamicColliders = [ledge];

  const p = createPlayerState(0, 0, 220);
  const g = world.groundAt(0, 220);
  placePlayerOnFoot(p, 0, g + 0.1, 220, 0);
  p.grounded = false;
  p.crouched = true;
  p.height = MOVE.crouchHeight;
  p.vy = MOVE.mantleMaxVy + 0.6;

  stepPlayerOnFoot(p, { b: BTN.ACTIVE | BTN.JUMP_P, yaw: 0, pitch: 0 }, world, 1 / 60);
  assert.equal(p.mantle, null, 'too fast upward on press tick must buffer rather than drop mantle');
  assert.ok(p.jumpBuf > 0);

  let mantled = false;
  for (let i = 0; i < 6; i++) {
    stepPlayerOnFoot(p, { b: BTN.ACTIVE, yaw: 0, pitch: 0 }, world, 1 / 60);
    if (p.mantle) {
      mantled = true;
      break;
    }
  }
  assert.equal(mantled, true, 'buffered jump must catch mantle as soon as vy drops under mantleMaxVy');
  assert.equal(p.jumpBuf, 0);
  assert.equal(p.crouched, false);
  assert.equal(p.height, MOVE.standHeight);
});

test('ragdoll resets crouch posture, clamps inside world bounds, and force-recovers living players', () => {
  const world = createWorld();
  const bounds = world.malibu.map.bounds;
  const pad = WORLD_PHYS.playerRadius + 1;

  const p = createPlayerState(0, 0, 220);
  placePlayerOnFoot(p, bounds.maxX - pad - 0.5, 0, 220, 0);
  p.crouched = true;
  p.sprinting = true;
  p.height = MOVE.crouchHeight;

  launchPlayerRagdoll(p, 80, 4, 0, 0.2);
  assert.equal(p.crouched, false);
  assert.equal(p.sprinting, false);
  assert.equal(p.height, MOVE.standHeight);

  stepPlayerRagdoll(p, world, 0.2);
  assert.ok(p.x <= bounds.maxX - pad + 1e-6, 'ragdoll position must stay clamped inside Malibu map bounds');

  p.vx = 10;
  p.grounded = false;
  p.y = 50;
  if (p.ragdoll) p.ragdoll.timer = -MOVE.ragdollForceRecoverSeconds + 0.05;
  const active = stepPlayerRagdoll(p, world, 0.1);
  assert.equal(active, false, 'living player must recover after max ragdoll safety timeout');
  assert.equal(p.ragdoll, null);
});

test('slides use resolved travel at a sedan bumper and retain glancing motion', async () => {
  await RAPIER.init();
  const world = createWorld();
  world.phys = createRapierPhysics(RAPIER, world.malibu);
  const dt = 1 / 60;
  try {
    const y = world.groundAt(0, 220);
    world.phys.syncVehicles([{ id: 1, x: 0, y, z: 223, yaw: 0, kind: 'sedan' }]);
    const slide = (vx: number, vz: number) => {
      const p = createPlayerState(0, y, 220);
      p.vx = vx;
      p.vz = vz;
      p.sprinting = true;
      const step = (edge: number) => stepPlayerOnFoot(p, { b: BTN.ACTIVE | BTN.CROUCH | edge, yaw: 0, pitch: 0 }, world, dt);
      step(BTN.CROUCH_P);
      for (let i = 0; i < 3 && p.sliding; i++) step(0);
      return p;
    };
    const blocked = slide(0, MOVE.sprintSpeed);
    assert.equal(blocked.sliding, false);
    assert.equal(blocked.slideTimer, 0);
    assert.ok(Math.abs(blocked.vz) < MOVE.slideMinSpeed);
    const glancing = slide(5.5, 5.5);
    assert.ok(glancing.sliding && glancing.vx > MOVE.slideMinSpeed && Math.abs(glancing.vz) < 0.1);
    world.phys.syncVehicles([]);
    const free = slide(0, MOVE.sprintSpeed);
    assert.ok(free.sliding && free.vz > MOVE.sprintSpeed && free.z > 220.65);
  } finally {
    world.phys.dispose();
  }
});

test('indoor vault on elevated upper floor lands on upper slab and clamps peak under low ceiling', () => {
  const world = createWorld();
  const floorY = 6.0;
  const slab: BoxCollider = { minX: -5, minY: floorY - 0.3, minZ: 215, maxX: 5, maxY: floorY, maxZ: 226 };
  const counter: BoxCollider = { minX: -2, minY: floorY, minZ: 220.4, maxX: 2, maxY: floorY + 0.9, maxZ: 220.9 };
  const lowCeiling: BoxCollider = { minX: -5, minY: floorY + 2.85, minZ: 215, maxX: 5, maxY: floorY + 3.15, maxZ: 226 };
  world.dynamicColliders = [slab, counter, lowCeiling];

  const p = createPlayerState(0, floorY, 219.9);
  placePlayerOnFoot(p, 0, floorY + 0.05, 219.9, 0);
  p.grounded = false;
  p.vy = 1.0;

  stepPlayerOnFoot(p, { b: BTN.ACTIVE | BTN.JUMP_P, yaw: 0, pitch: 0 }, world, 1 / 60);
  assert.ok(p.mantle, 'player should initiate vault over indoor counter on 2F slab');
  assert.equal(p.mantle.vault, true);
  assert.ok(Math.abs(p.mantle.endY - floorY) < 0.05, `expected vault to land on 2F slab ${floorY}, got ${p.mantle.endY}`);
  assert.ok(p.mantle.peakY !== undefined && p.mantle.peakY <= counter.maxY + 0.05, 'low ceiling must clamp vault peak below ceiling');
  assert.ok(p.mantle.peakY + MOVE.standHeight <= lowCeiling.minY + 0.01, 'clamped vault peak must keep head under ceiling');
});

test('a player overlapping a parked car or a bench is moved beside it and stays on the ground', async () => {
  await RAPIER.init();
  for (const physics of [false, true]) {
    const world = createWorld(), { cars, benches } = world.malibu.scenery.lotLife;
    if (physics) world.phys = createRapierPhysics(RAPIER, world.malibu);
    const props = [...cars.slice(0, 160).filter((_, i) => i % 8 === 0).map(({ prop }) => prop), ...benches.slice(0, 20)];
    let touched = 0;
    for (const { x, z, yaw, halfLength } of props) {
      const reach = halfLength + WORLD_PHYS.playerRadius - 0.05, startX = x + M.sin(yaw) * reach, startZ = z + M.cos(yaw) * reach;
      const ground = world.groundAt(startX, startZ);
      if (!world.pushCircleOut(startX, startZ, WORLD_PHYS.playerRadius, ground + 0.08, 1.7)) continue;
      touched++;
      const p = createPlayerState(startX, ground, startZ, 0);
      placePlayerOnFoot(p, startX, ground, startZ, 0);
      for (let i = 0; i < 90; i++) {
        stepPlayerOnFoot(p, { b: 0, yaw: 0, pitch: 0 }, world, 1 / 60);
        assert.ok(p.y < ground + 0.25, `thrown to ${p.y} beside ${x}, ${z}`);
      }
      assert.ok(M.hypot(p.x - startX, p.z - startZ) < 0.2);
    }
    assert.ok(touched > 20, `${touched}`);
  }
});
