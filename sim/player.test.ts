import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BTN } from './input.ts';
import { createPlayerState, launchPlayerRagdoll, MOVE, placePlayerOnFoot, stepPlayerOnFoot, stepPlayerRagdoll } from './player.ts';
import { createWorld, WORLD_PHYS, type BoxCollider } from './world.ts';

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
