import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { createPlayerState } from '../../sim/player.ts';
import { loadCharacterAssetsFromDisk } from '../../test/character-rig.ts';
import { CharacterRig } from './character-view.ts';
import { clampClavicleQuaternion, clavicleTwistAngle, sanitizeRifleClavicleClips } from './clavicle-sanitize.ts';

test('sanitizeRifleClavicleClips removes inverted shoulder twist and keeps diagonal ADS shoulders bounded', async () => {
  const assets = await loadCharacterAssetsFromDisk();
  const scene = new THREE.Scene();
  const rig = new CharacterRig(assets, scene);
  const shL = rig.root.getObjectByName('DEF-shoulderL');
  assert.ok(shL instanceof THREE.Bone);
  const restL = shL.quaternion.clone();

  const twisted = restL.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -0.95));
  const clamped = clampClavicleQuaternion(restL, twisted, 'L', new THREE.Quaternion());
  assert.ok(clavicleTwistAngle(restL, clamped) >= -0.15, 'inverted left clavicle twist must be clamped');

  const fakeClip = new THREE.AnimationClip('rifle_walk_FL', 0.5, [
    new THREE.QuaternionKeyframeTrack('DEF-shoulderL.quaternion', [0, 0.5], [
      twisted.x, twisted.y, twisted.z, twisted.w,
      twisted.x, twisted.y, twisted.z, twisted.w,
    ]),
  ]);
  const template = new THREE.Group();
  const marker = new THREE.Bone();
  marker.name = 'DEF-shoulderL';
  marker.quaternion.copy(restL);
  template.add(marker);
  sanitizeRifleClavicleClips([fakeClip], template);
  const vals = fakeClip.tracks[0]?.values;
  assert.ok(vals);
  const fixedQ = new THREE.Quaternion(vals[0], vals[1], vals[2], vals[3]);
  assert.ok(clavicleTwistAngle(restL, fixedQ) >= -0.15);

  const player = createPlayerState(0, 0, 0);
  for (const [label, vx, vz] of [
    ['W+A', 1.6, 1.6],
    ['W+D', -1.6, 1.6],
    ['S+A', 1.6, -1.6],
    ['S+D', -1.6, -1.6],
  ] as const) {
    Object.assign(player, { x: 0, y: 0, z: 0, vx, vz, yaw: 0, pitch: 0, crouched: false, wishing: true, grounded: true });
    for (let i = 0; i < 36; i++) {
      player.x += vx / 60;
      player.z += vz / 60;
      rig.update({
        dt: 1 / 60, player, weapon: 'ar', activeHeal: null, hammerActive: false, hammerSwing: 0,
        ads: true, reloading: false, openingChest: false, consuming: false, steerAngle: 0, ground: () => 0,
      });
    }
    const twist = Math.abs(clavicleTwistAngle(restL, shL.quaternion));
    assert.ok(twist < 0.65, `${label} ADS left clavicle twist too large: ${twist}`);
  }
  rig.dispose(scene);
});
