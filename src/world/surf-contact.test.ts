import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createPlayerState } from '../../sim/player.ts';
import { WORLD_PHYS } from '../../sim/world.ts';
import type { FootSide } from '../character/gait.ts';
import { SURF_CONTACT as C, SurfContact } from './surf-contact.ts';

const BEACH = { x: -17, shore: 286, depth: 0.23, dt: 1 / 30 } as const;

function actor(swimming = false) {
  const { x, shore, depth } = BEACH;
  const player = createPlayerState(x, WORLD_PHYS.seaLevel - depth, shore + (swimming ? 7 : 1));
  player.swimming = swimming;
  player.grounded = !swimming;
  const root = new THREE.Group();
  root.position.set(player.x, player.y, player.z);
  function joint(name: string, x: number, y: number, z: number) {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(x, y, z);
    root.add(bone);
    return bone;
  }
  const left = joint('DEF-toe.L', -0.15, 0.05, 0.09);
  const right = joint('DEF-toeR', 0.15, 0.05, 0.09);
  const wristL = joint('DEF-handL', -0.49, depth + 0.16, 0.58);
  const wristR = joint('DEF-hand.R', 0.49, depth + 0.18, 0.58);
  const landed: FootSide[] = [];
  return { player, root, left, right, wristL, wristR, footPlanter: { landed } };
}

function pulses(surf: SurfContact) {
  return surf.uniforms.uSurfPulses.value.slice(0, surf.uniforms.uSurfCount.value).map(p => p.clone());
}

test('landed toes launch separate, symmetric wavefronts that stay at the contact while the player moves on', () => {
  const rig = actor(), surf = new SurfContact();
  rig.footPlanter.landed.push('L', 'R');
  surf.update(BEACH.dt, rig.player, BEACH.shore, rig);
  const [left, right] = pulses(surf);
  assert.ok(left && right);
  assert.equal(left.x, rig.player.x + rig.left.position.x);
  assert.equal(right.x, rig.player.x + rig.right.position.x);
  assert.equal(left.y, rig.player.z + rig.left.position.z);
  assert.deepEqual([left.y, left.z, left.w], [right.y, right.z, right.w]);
  rig.footPlanter.landed.length = 0;
  rig.player.x += 0.3;
  rig.root.position.x = rig.player.x;
  surf.update(0.12, rig.player, BEACH.shore, rig);
  const [grown] = pulses(surf);
  assert.ok(grown && grown.x === left.x && grown.y === left.y && grown.z > left.z && grown.w < left.w);
  const b = surf.uniforms.uSurfBounds.value;
  assert.equal(b.x, left.x - (grown.z + C.halfWidth));
  assert.equal(b.z, right.x + (grown.z + C.halfWidth));
  surf.update(0.2, rig.player, BEACH.shore, null);
  assert.equal(pulses(surf).length, 2);
  surf.update(C.lifetime, rig.player, BEACH.shore, null);
  assert.equal(pulses(surf).length, 0);
});

test('dry feet, jumps, elevated platforms and a hidden rig leave the sea alone', () => {
  const rig = actor(), surf = new SurfContact();
  const p = rig.player;
  rig.footPlanter.landed.push('L');
  surf.update(BEACH.dt, p, p.z + 4, rig);
  surf.update(BEACH.dt, p, BEACH.shore, null);
  surf.update(BEACH.dt, { ...p, grounded: false }, BEACH.shore, rig);
  surf.update(BEACH.dt, { ...p, platform: { part: 1, side: 0, forward: 0 } }, BEACH.shore, rig);
  surf.update(BEACH.dt, { ...p, alive: false }, BEACH.shore, rig);
  rig.left.position.y = 0.5;
  surf.update(BEACH.dt, p, BEACH.shore, rig);
  assert.equal(pulses(surf).length, 0);
});

test('wrist splashes follow downward entries into the raised waterline, then rearm above it', () => {
  const rig = actor(true);
  let lift = 0.09;
  const surf = new SurfContact(() => lift);
  const sample = () => surf.update(C.handSample, rig.player, BEACH.shore, rig);
  sample();
  rig.wristL.position.y = BEACH.depth + 0.05;
  sample();
  const [hit] = pulses(surf);
  assert.ok(hit && hit.x === rig.player.x + rig.wristL.position.x);
  assert.equal(hit.y, rig.player.z + rig.wristL.position.z);
  lift = 0.22;
  sample();
  sample();
  assert.equal(pulses(surf).length, 1);
  rig.wristL.position.y = BEACH.depth + 0.35;
  sample();
  rig.wristL.position.y = BEACH.depth;
  sample();
  assert.equal(pulses(surf).length, 2);
  for (let i = 0; i <= C.lifetime / C.handSample; i++) sample();
  assert.equal(pulses(surf).length, 0);
});

test('the same swim path gives the same wave positions, phase and energy across frame subdivisions', () => {
  function path(hz: number) {
    const rig = actor(true), surf = new SurfContact();
    for (let frame = 0; frame <= hz; frame++) {
      rig.player.x = rig.root.position.x = BEACH.x + 2.3 * frame / hz;
      surf.update(1 / hz, rig.player, BEACH.shore, rig);
    }
    return pulses(surf);
  }
  const low = path(20), high = path(120);
  assert.equal(low.length, Math.floor(2.3 / C.spacing));
  assert.equal(high.length, low.length);
  for (const [i, a] of low.entries()) {
    const b = high[i];
    assert.ok(b && a.clone().sub(b).length() < 1e-9);
  }
});

test('a swim entry displaces water once, without connecting travel across teleports or changes of rig', () => {
  const rig = actor(), surf = new SurfContact();
  surf.update(BEACH.dt, rig.player, BEACH.shore, rig);
  rig.player.swimming = true;
  rig.player.grounded = false;
  surf.update(BEACH.dt, rig.player, BEACH.shore, rig);
  surf.update(BEACH.dt, rig.player, BEACH.shore, rig);
  assert.equal(pulses(surf).length, 1);
  rig.player.x = rig.root.position.x = 180;
  surf.update(BEACH.dt, rig.player, BEACH.shore, rig);
  assert.equal(pulses(surf).length, 0);
  const replacement = actor(true);
  replacement.root.position.copy(rig.root.position);
  replacement.player.x = replacement.root.position.x += 0.9;
  replacement.player.z = replacement.root.position.z;
  surf.update(BEACH.dt, replacement.player, BEACH.shore, replacement);
  assert.equal(pulses(surf).length, 0);
});

test('repeated impacts recycle a fixed uniform buffer, replacing the oldest contacts first', () => {
  const rig = actor(), surf = new SurfContact();
  const initial = surf.uniforms.uSurfPulses.value.slice();
  rig.footPlanter.landed.push('R');
  for (let i = 0; i <= C.capacity; i++) {
    rig.player.x = rig.root.position.x = BEACH.x + 0.1 * i;
    surf.update(BEACH.dt, rig.player, BEACH.shore, rig);
  }
  const active = pulses(surf);
  assert.equal(active.length, C.capacity);
  assert.ok(active.every(p => p.x > BEACH.x + rig.right.position.x));
  assert.ok(active.some(p => p.x === rig.player.x + rig.right.position.x));
  assert.ok(initial.every((p, i) => p === surf.uniforms.uSurfPulses.value[i]));
});
