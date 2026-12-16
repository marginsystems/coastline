import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scene, Vector3 } from 'three';
import { DT } from '../../sim/clock.ts';
import { EJECT } from '../../sim/ejection.ts';
import { createPlayerState, launchPlayerRagdoll, stepPlayerRagdoll } from '../../sim/player.ts';
import { createWorld } from '../../sim/world.ts';
import { loadCharacterAssetsFromDisk } from '../../test/character-rig.ts';
import { CharacterRig } from './character-view.ts';
import type { ObstacleProbe } from './ragdoll-physics.ts';

test('windshield ejection tumbles dynamically, collides with walls, and settles flat without floating limbs', async () => {
  const assets = await loadCharacterAssetsFromDisk();
  const rig = new CharacterRig(assets, new Scene());
  const world = createWorld();
  const p = createPlayerState(2, 1.0, 170, 0);
  launchPlayerRagdoll(p, 0, EJECT.lift, 22, EJECT.seconds);
  assert.ok(p.ragdoll);
  p.ragdoll.ejected = true;

  const wallZ = 181;
  world.fallCover = [{ minX: -10, maxX: 14, minY: 0, maxY: 4, minZ: wallZ, maxZ: wallZ + 0.4 }];
  const obstacle: ObstacleProbe = (_x, _y, z, r) => (z + r > wallZ ? { x: 0, z: wallZ - (z + r), nx: 0, nz: -1 } : null);
  const ground = () => 0;
  const bonePos = (name: string) => {
    const b = rig.root.getObjectByName(name);
    assert.ok(b, 'missing ' + name);
    return b.getWorldPosition(new Vector3());
  };

  let minHeadY = Infinity;
  let maxHeadZ = -Infinity;
  let maxKneeFlexRad = 0;
  let minKneeFlexRad = Infinity;
  let torsoAngles = new Set<number>();

  const checkKneeAnatomy = (side: 'L' | 'R') => {
    const hip = bonePos('DEF-thigh' + side);
    const knee = bonePos('DEF-shin' + side);
    const foot = bonePos('DEF-foot' + side);
    const hipL = bonePos('DEF-thighL');
    const hipR = bonePos('DEF-thighR');
    const thighDir = knee.clone().sub(hip).normalize();
    const shinDir = foot.clone().sub(knee).normalize();
    const bend = Math.acos(Math.max(-1, Math.min(1, thighDir.dot(shinDir))));
    const pelvisSide = hipL.clone().sub(hipR).normalize();
    const kneeFwd = thighDir.clone().cross(pelvisSide).normalize();
    const forwardHyper = shinDir.dot(kneeFwd);
    assert.ok(forwardHyper <= 0.16, `knee ${side} hyperextended forward: dot=${forwardHyper.toFixed(3)}`);
    maxKneeFlexRad = Math.max(maxKneeFlexRad, bend);
    minKneeFlexRad = Math.min(minKneeFlexRad, bend);
    assert.ok(bend <= 2.24, `knee ${side} over-flexed past anatomical bound: ${(bend * 180 / Math.PI).toFixed(1)} deg`);
  };

  for (let i = 0; i < 160; i++) {
    if (p.ragdoll) stepPlayerRagdoll(p, world, DT);
    rig.update({
      dt: DT, player: p, weapon: null, activeHeal: null, hammerActive: false, hammerSwing: 0,
      ads: false, reloading: false, openingChest: false, consuming: false, steerAngle: 0, ground, obstacle,
    });
    if (!p.ragdoll) break;
    const hips = bonePos('DEF-hips');
    const head = bonePos('DEF-head');
    const footL = bonePos('DEF-footL');
    const footR = bonePos('DEF-footR');
    checkKneeAnatomy('L');
    checkKneeAnatomy('R');
    minHeadY = Math.min(minHeadY, head.y);
    maxHeadZ = Math.max(maxHeadZ, head.z);
    const upY = head.y - hips.y;
    torsoAngles.add(Math.round(upY * 10));
    assert.ok(Number.isFinite(hips.y) && Number.isFinite(head.y) && Number.isFinite(footL.y) && Number.isFinite(footR.y));
    assert.ok(head.y >= -0.02, 'head below floor ' + head.y);
    assert.ok(head.z <= wallZ + 0.16, 'head pierced wall ' + head.z);
    if (p.grounded && Math.hypot(p.vx, p.vz) < 0.8 && p.ragdoll.timer > 0.6) {
      assert.ok(footL.y < 0.42 && footR.y < 0.42, `floating boot on ground L=${footL.y} R=${footR.y}`);
    }
  }
  assert.ok(torsoAngles.size >= 4, 'ragdoll torso should articulate dynamically through tumble');
  assert.ok(minHeadY >= -0.02);
  assert.ok(maxHeadZ <= wallZ + 0.16);
  assert.ok(minKneeFlexRad >= 0.04 && maxKneeFlexRad <= 2.24, `knee flex range out of bounds [${minKneeFlexRad.toFixed(2)}, ${maxKneeFlexRad.toFixed(2)}]`);
});
