import assert from 'node:assert/strict';
import { test } from 'node:test';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { Scene, Vector3 } from 'three';
import { DT } from '../../sim/clock.ts';
import { EJECT } from '../../sim/ejection.ts';
import { createRapierPhysics, type VehiclePose } from '../../sim/physics.ts';
import { createPlayerState, launchPlayerRagdoll, MOVE, stepPlayerRagdoll } from '../../sim/player.ts';
import { vehicleSurfaces } from '../../sim/vehicle-surfaces.ts';
import { createWorld } from '../../sim/world.ts';
import { loadCharacterAssetsFromDisk } from '../../test/character-rig.ts';
import { CharacterRig } from './character-view.ts';
import { groundProbeFor } from './ground-probe.ts';
import { RAGDOLL } from './ragdoll-bodies.ts';
import type { ObstacleProbe } from './ragdoll-physics.ts';

const MAX_KNEE_FLEX_BOUND = RAGDOLL.maxKneeFlex + 0.02;

function checkLimbAnatomy(rig: CharacterRig, maxKnee: { value: number }, minKnee: { value: number }) {
  const bonePos = (name: string) => {
    const b = rig.root.getObjectByName(name);
    assert.ok(b, 'missing ' + name);
    return b.getWorldPosition(new Vector3());
  };
  for (const side of ['L', 'R'] as const) {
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
    maxKnee.value = Math.max(maxKnee.value, bend);
    minKnee.value = Math.min(minKnee.value, bend);
    assert.ok(bend <= MAX_KNEE_FLEX_BOUND, `knee ${side} over-flexed past hinge limit: ${(bend * 180 / Math.PI).toFixed(1)} deg`);
  }
}

test('windshield ejection tumbles dynamically in Rapier, collides with walls, and respects knee hinge limits', async () => {
  await RAPIER.init();
  const assets = await loadCharacterAssetsFromDisk();
  const scene = new Scene();
  const rig = new CharacterRig(assets, scene);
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
  const maxKnee = { value: 0 };
  const minKnee = { value: Infinity };
  const torsoAngles = new Set<number>();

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
    checkLimbAnatomy(rig, maxKnee, minKnee);
    minHeadY = Math.min(minHeadY, head.y);
    maxHeadZ = Math.max(maxHeadZ, head.z);
    const upY = head.y - hips.y;
    torsoAngles.add(Math.round(upY * 10));
    assert.ok(Number.isFinite(hips.y) && Number.isFinite(head.y) && Number.isFinite(footL.y) && Number.isFinite(footR.y));
    assert.ok(head.y >= -0.02, 'head below floor ' + head.y);
    assert.ok(head.z <= wallZ + 0.22, 'head pierced wall ' + head.z);
    if (p.grounded && Math.hypot(p.vx, p.vz) < 0.8 && p.ragdoll.timer > 0.6) {
      assert.ok(footL.y < 0.45 && footR.y < 0.45, `floating boot on ground L=${footL.y} R=${footR.y}`);
    }
  }
  assert.ok(torsoAngles.size >= 4, 'ragdoll torso should articulate dynamically through tumble');
  assert.ok(minHeadY >= -0.02);
  assert.ok(maxHeadZ <= wallZ + 0.22);
  assert.ok(minKnee.value >= 0.03 && maxKnee.value <= MAX_KNEE_FLEX_BOUND, `knee flex range out of bounds [${minKnee.value.toFixed(2)}, ${maxKnee.value.toFixed(2)}]`);
  rig.dispose(scene);
});

test('live Malibu Rapier ragdoll collides with vehicle hoods, honors MOVE.windshieldClear, ignores KCC/rays, and cleans up with zero leaks', async () => {
  await RAPIER.init();
  const assets = await loadCharacterAssetsFromDisk();
  const scene = new Scene();
  const rig = new CharacterRig(assets, scene);
  const world = createWorld();
  const phys = createRapierPhysics(RAPIER, world.malibu);
  world.phys = phys;

  const bodiesBefore = phys.world.bodies.len();
  const jointsBefore = phys.world.impulseJoints.len();

  const poses: VehiclePose[] = [
    { id: 1, kind: 'coupe', x: 0, y: 0, z: 160, yaw: 0 },
    { id: 2, kind: 'sedan', x: 0, y: 0, z: 168, yaw: 0 },
  ];
  world.vehicleSurfaces = vehicleSurfaces(poses);
  phys.syncVehicles(poses, null, world.vehicleSurfaces);
  const probe = groundProbeFor(world);
  assert.ok(probe.supportLimit);
  assert.ok(probe.supportLimit(0, 168, 1.4, 2) >= 1.36);

  const p = createPlayerState(0, 1.0, 160.5, 0);
  launchPlayerRagdoll(p, 0, EJECT.lift, 18, EJECT.seconds);
  assert.ok(p.ragdoll);
  p.ragdoll.ejected = true;
  p.ragdoll.source = 1;

  const ground = (x: number, y: number, z: number) => world.groundBelow(x, y, z, 4);
  const maxKnee = { value: 0 };
  const minKnee = { value: Infinity };
  let sawSourceIgnored = false;
  let sawSourceRestored = false;
  let sawElevatedContact = false;

  for (let i = 0; i < 120; i++) {
    stepPlayerRagdoll(p, world, DT);
    rig.update({
      dt: DT, simDt: DT, player: p, weapon: null, activeHeal: null, hammerActive: false, hammerSwing: 0,
      ads: false, reloading: false, openingChest: false, consuming: false, steerAngle: 0, ground, physics: phys,
    });
    if (!p.ragdoll) break;

    if (p.ragdoll.elapsed < MOVE.windshieldClear) {
      if (phys.isVehicleRagdollIgnored(1)) sawSourceIgnored = true;
    } else if (!phys.isVehicleRagdollIgnored(1)) {
      sawSourceRestored = true;
    }

    if (i === 5) {
      const pelvisBefore = phys.world.bodies.getAll().map((b) => b.translation().y);
      phys.sync(5, 0.2, 160, MOVE.standHeight);
      phys.move(0.1, -0.02, 0);
      const rayHit = phys.ray({ x: 0, y: 4, z: p.z }, { x: 0, y: -1, z: 0 }, 10, true);
      assert.ok(rayHit === null || rayHit.t > 2.5, 'static world ray must ignore ragdoll bodies');
      const pelvisAfter = phys.world.bodies.getAll().map((b) => b.translation().y);
      assert.deepEqual(pelvisAfter, pelvisBefore, 'query-only flushWorld must not advance dynamic ragdoll bodies');
    }

    phys.stepDynamic(DT);
    checkLimbAnatomy(rig, maxKnee, minKnee);
    const hipsObj = rig.root.getObjectByName('DEF-hips');
    assert.ok(hipsObj);
    const hips = hipsObj.getWorldPosition(new Vector3());
    if (i === 0) assert.ok(hips.y < p.y + 0.5, 'the roof must not launch the whole body above the windshield');
    if (Math.abs(hips.z - 168) < 2.6 && hips.y > 0.75) sawElevatedContact = true;
  }

  assert.equal(phys.world.bodies.len(), bodiesBefore + 11, 'expected 11 active Rapier ragdoll bodies');
  assert.equal(phys.world.impulseJoints.len(), jointsBefore + 10, 'expected 10 active Rapier ragdoll joints');
  const hinges = phys.world.impulseJoints.getAll().filter(j => j instanceof RAPIER.RevoluteImpulseJoint);
  assert.equal(hinges.length, 4);
  for (const hinge of hinges) {
    assert.ok(hinge.limitsEnabled());
    assert.ok(hinge.limitsMin() > 0 && hinge.limitsMax() < Math.PI);
  }
  assert.ok(sawSourceIgnored, 'source vehicle should be ignored for ragdoll collision during MOVE.windshieldClear');
  assert.ok(sawSourceRestored, 'source vehicle ragdoll collision should re-enable after MOVE.windshieldClear');
  assert.ok(sawElevatedContact, 'ejected ragdoll should stay elevated over parked sedan hood/roof');

  p.ragdoll = null;
  rig.update({
    dt: DT, simDt: DT, player: p, weapon: null, activeHeal: null, hammerActive: false, hammerSwing: 0,
    ads: false, reloading: false, openingChest: false, consuming: false, steerAngle: 0, ground, physics: phys,
  });
  assert.equal(phys.world.bodies.len(), bodiesBefore, 'all ragdoll bodies must be removed on reset');
  assert.equal(phys.world.impulseJoints.len(), jointsBefore, 'all ragdoll joints must be removed on reset');
  assert.equal(phys.isVehicleRagdollIgnored(1), false, 'ignored vehicle ref-count must be released on reset');

  rig.dispose(scene);
  phys.dispose();
});
