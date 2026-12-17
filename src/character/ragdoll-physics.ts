import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import type { RigidBody as RapierRigidBody } from '@dimforge/rapier3d-deterministic-compat';
import * as THREE from 'three';
import { DT } from '../../sim/clock.ts';
import { clamp } from '../../sim/math.ts';
import type { Physics } from '../../sim/physics.ts';
import { MOVE, type PlayerState, type RagdollState } from '../../sim/player.ts';
import { legOf, type GroundProbe } from './foot-plant.ts';
import { parentWorldQuaternionInverse, twoBoneIK, type ArmsBySide, type LimbBones } from './ik.ts';
import {
  enforceSphericalCone,
  measureRestMetrics,
  probeRagdollGround,
  RAGDOLL,
  spawnRapierRagdoll,
  type RapierRagdollBodies,
  type RestMetrics,
} from './ragdoll-bodies.ts';

export interface ObstaclePushResult {
  readonly x: number;
  readonly z: number;
  readonly nx: number;
  readonly nz: number;
}

export type ObstacleProbe = (x: number, y: number, z: number, radius: number, ignoreVehicleId?: number) => ObstaclePushResult | null;

export interface ArticulatedRagdoll {
  step(
    root: THREE.Object3D,
    p: PlayerState,
    rd: RagdollState,
    weight: number,
    ground: GroundProbe | null,
    obstacle: ObstacleProbe | null,
    dt: number,
    physics?: Physics | null,
    alpha?: number,
    simPlayer?: PlayerState,
  ): void;
  reset(): void;
  dispose(): void;
}

export function createRagdollPhysics(model: THREE.Object3D, arms: ArmsBySide | null): ArticulatedRagdoll {
  const hips = model.getObjectByName('DEF-hips');
  const spine1 = model.getObjectByName('DEF-spine.001') ?? model.getObjectByName('DEF-spine001');
  const spine2 = model.getObjectByName('DEF-spine.002') ?? model.getObjectByName('DEF-spine002');
  const chest = model.getObjectByName('DEF-spine.003') ?? model.getObjectByName('DEF-spine003');
  const neck = model.getObjectByName('DEF-neck');
  const head = model.getObjectByName('DEF-head');
  const legs = { L: legOf(model, 'L'), R: legOf(model, 'R') };

  const hipsBone = hips instanceof THREE.Bone ? hips : null;
  const chestBone = chest instanceof THREE.Bone ? chest : null;
  const headBone = head instanceof THREE.Bone ? head : null;
  const neckBone = neck instanceof THREE.Bone ? neck : null;
  const spines = [spine1, spine2, chest].filter((b): b is THREE.Bone => b instanceof THREE.Bone);
  const toes = {
    L: model.getObjectByName('DEF-toe.L') ?? model.getObjectByName('DEF-toeL'),
    R: model.getObjectByName('DEF-toe.R') ?? model.getObjectByName('DEF-toeR'),
  };

  model.updateMatrixWorld(true);
  const rootRestInv = new THREE.Quaternion();
  if (model.parent) model.parent.getWorldQuaternion(rootRestInv).invert();
  const hipsRestQ = hipsBone ? hipsBone.getWorldQuaternion(new THREE.Quaternion()).premultiply(rootRestInv) : new THREE.Quaternion();
  const neckRestQ = neckBone ? neckBone.getWorldQuaternion(new THREE.Quaternion()).premultiply(rootRestInv) : new THREE.Quaternion();
  const headRestQ = headBone ? headBone.getWorldQuaternion(new THREE.Quaternion()).premultiply(rootRestInv) : new THREE.Quaternion();

  const rest: RestMetrics = hipsBone && chestBone && headBone
    ? measureRestMetrics(hipsBone, chestBone, headBone, arms, legs)
    : { pelvisToChest: 0.42, chestToHead: 0.24, shoulderHalf: 0.17, shoulderDrop: 0.02, hipHalf: 0.1, hipDrop: 0.05, upperArm: 0.28, forearm: 0.26, thigh: 0.42, shin: 0.41 };

  let rig: RapierRagdollBodies | null = null;
  let activeRd: RagdollState | null = null;
  let latestPlayer: PlayerState | null = null;
  let latestRd: RagdollState | null = null;
  let latestGround: GroundProbe | null = null;
  let latestObstacle: ObstacleProbe | null = null;
  let ignoredVehiclePhysics: Physics | null = null;
  let ignoredVehicleId: number | null = null;
  let lastVx = 0, lastVy = 0, lastVz = 0;
  let hasPrevSnapshot = false;
  const prevPos = Array.from({ length: 11 }, () => new THREE.Vector3());
  const prevRot = Array.from({ length: 11 }, () => new THREE.Quaternion());
  const interpPos = Array.from({ length: 11 }, () => new THREE.Vector3());
  const interpRot = Array.from({ length: 11 }, () => new THREE.Quaternion());
  const backAxis = new THREE.Vector3();
  const backSpinQ = new THREE.Quaternion();

  const pelvisPos = new THREE.Vector3();
  const chestPos = new THREE.Vector3();
  const headPos = new THREE.Vector3();
  const elbowLPos = new THREE.Vector3();
  const elbowRPos = new THREE.Vector3();
  const handLPos = new THREE.Vector3();
  const handRPos = new THREE.Vector3();
  const kneeLPos = new THREE.Vector3();
  const kneeRPos = new THREE.Vector3();
  const footLPos = new THREE.Vector3();
  const footRPos = new THREE.Vector3();
  const upAxis = new THREE.Vector3();
  const sideAxis = new THREE.Vector3();
  const fwdAxis = new THREE.Vector3();
  const delta = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const tmp2 = new THREE.Vector3();
  const tmp3 = new THREE.Vector3();
  const poleScratch = new THREE.Vector3();
  const vHeadDir = new THREE.Vector3();
  const vBendAxis = new THREE.Vector3();
  const mat = new THREE.Matrix4();
  const qPelvis = new THREE.Quaternion();
  const qParent = new THREE.Quaternion();
  const qTarget = new THREE.Quaternion();
  const qCurr = new THREE.Quaternion();
  const qInv = new THREE.Quaternion();
  const qSpin = new THREE.Quaternion();
  const localHipAxisL = new THREE.Vector3(0.16, -0.76, 0.62).normalize();
  const localHipAxisR = new THREE.Vector3(-0.16, -0.76, 0.62).normalize();
  const localShoulderAxisL = new THREE.Vector3(0.58, -0.30, 0.68).normalize();
  const localShoulderAxisR = new THREE.Vector3(-0.58, -0.30, 0.68).normalize();
  const localUp = new THREE.Vector3(0, 1, 0);
  const localDown = new THREE.Vector3(0, -1, 0);
  const localLeft = new THREE.Vector3(1, 0, 0);
  const localFwd = new THREE.Vector3(0, 0, 1);

  function releaseIgnoredVehicle(): void {
    if (ignoredVehiclePhysics && ignoredVehicleId !== null && !ignoredVehiclePhysics.disposed) {
      ignoredVehiclePhysics.setVehicleRagdollIgnored(ignoredVehicleId, false);
    }
    ignoredVehiclePhysics = null;
    ignoredVehicleId = null;
  }

  function syncIgnoredVehicle(physics: Physics | null, rd: RagdollState): void {
    const wantId = physics && !physics.disposed && rd.ejected && rd.source !== undefined && rd.elapsed < MOVE.windshieldClear
      ? rd.source
      : null;
    if (wantId === ignoredVehicleId && physics === ignoredVehiclePhysics) return;
    releaseIgnoredVehicle();
    if (wantId !== null && physics && !physics.disposed) {
      physics.setVehicleRagdollIgnored(wantId, true);
      ignoredVehiclePhysics = physics;
      ignoredVehicleId = wantId;
    }
  }

  function teardownRig(): void {
    releaseIgnoredVehicle();
    if (!rig) return;
    const old = rig;
    rig = null;
    old.unregisterHook?.();
    if (old.ownedWorld) {
      old.world.free();
      return;
    }
    if (old.physics && !old.physics.disposed) {
      for (const j of old.joints) {
        if (j.isValid()) old.world.removeImpulseJoint(j, false);
      }
      for (const body of old.all) {
        old.physics.unregisterDynamicBody(body);
        if (body.isValid()) old.world.removeRigidBody(body);
      }
    }
  }

  function snapshotBodies(curRig: RapierRagdollBodies): void {
    for (let i = 0; i < curRig.all.length; i++) {
      const b = curRig.all[i];
      const pp = prevPos[i];
      const pr = prevRot[i];
      if (!b || !pp || !pr || !b.isValid()) continue;
      const t = b.translation();
      const r = b.rotation();
      pp.set(t.x, t.y, t.z);
      pr.set(r.x, r.y, r.z, r.w);
    }
    hasPrevSnapshot = true;
  }

  function seedInitialSnapshot(curRig: RapierRagdollBodies, p: PlayerState, rd: RagdollState): void {
    snapshotBodies(curRig);
    if (curRig.ownedWorld || p.grounded || rd.elapsed > DT * 0.5) return;
    for (let i = 0; i < curRig.all.length; i++) {
      const b = curRig.all[i];
      const pp = prevPos[i];
      const pr = prevRot[i];
      if (!b || !pp || !pr || !b.isValid()) continue;
      const lv = b.linvel();
      const av = b.angvel();
      pp.x -= lv.x * DT;
      pp.y -= (lv.y - MOVE.gravity * DT) * DT;
      pp.z -= lv.z * DT;
      const w = Math.hypot(av.x, av.y, av.z);
      if (w > 1e-4) {
        backAxis.set(av.x / w, av.y / w, av.z / w);
        backSpinQ.setFromAxisAngle(backAxis, -w * DT);
        pr.premultiply(backSpinQ).normalize();
      }
    }
  }

  function bodyLocalPoint(index: number, lx: number, ly: number, lz: number, out: THREE.Vector3): THREE.Vector3 {
    const pos = interpPos[index];
    const rot = interpRot[index];
    if (!pos || !rot) return out.set(lx, ly, lz);
    return out.set(lx, ly, lz).applyQuaternion(rot).add(pos);
  }

  function syncStandaloneColliders(curRig: RapierRagdollBodies, p: PlayerState, rd: RagdollState): void {
    if (!curRig.ownedWorld) return;
    const floorY = probeRagdollGround(latestGround, p.x, p.y, p.z, p.y);
    if (curRig.floorCollider) {
      curRig.floorCollider.setTranslation({ x: p.x, y: floorY - 0.5, z: p.z });
    }
    if (curRig.wallColliders.length === 0) return;
    let used = 0;
    if (latestGround) {
      let highY = floorY;
      let highX = p.x;
      let highZ = p.z;
      for (const b of curRig.all) {
        const bt = b.translation();
        const gy = probeRagdollGround(latestGround, bt.x, p.y, bt.z, floorY);
        if (gy > highY + 0.025) {
          highY = gy;
          highX = bt.x;
          highZ = bt.z;
        }
      }
      if (highY > floorY + 0.025) {
        const sc = curRig.wallColliders[used++];
        if (sc) {
          sc.setEnabled(true);
          sc.setShape(new RAPIER.Cuboid(2.2, 0.5, 2.2));
          sc.setTranslation({ x: highX, y: highY - 0.5, z: highZ });
          sc.setRotation({ x: 0, y: 0, z: 0, w: 1 });
        }
      }
    }
    if (latestObstacle) {
      const probes: readonly [RapierRigidBody, number][] = [
        [curRig.pelvis, RAGDOLL.pelvisRadius + 0.14],
        [curRig.chest, RAGDOLL.chestRadius + 0.14],
        [curRig.head, RAGDOLL.headRadius + 0.14],
        [curRig.shinL, RAGDOLL.shinRadius + 0.14],
      ];
      const ignoreVeh = rd.ejected && rd.elapsed < MOVE.windshieldClear ? rd.source : undefined;
      for (const [body, rad] of probes) {
        if (used >= curRig.wallColliders.length) break;
        const t = body.translation();
        const push = latestObstacle(t.x, t.y, t.z, rad, ignoreVeh);
        if (!push) continue;
        const wc = curRig.wallColliders[used++];
        if (!wc) continue;
        const wallYaw = Math.atan2(push.nx, push.nz);
        const surfX = t.x + push.x - push.nx * rad;
        const surfZ = t.z + push.z - push.nz * rad;
        wc.setEnabled(true);
        wc.setShape(new RAPIER.Cuboid(25, 3, 0.5));
        wc.setTranslation({ x: surfX - push.nx * 0.5, y: floorY + 2.5, z: surfZ - push.nz * 0.5 });
        wc.setRotation({ x: 0, y: Math.sin(wallYaw * 0.5), z: 0, w: Math.cos(wallYaw * 0.5) });
      }
    }
    for (let i = used; i < curRig.wallColliders.length; i++) {
      curRig.wallColliders[i]?.setEnabled(false);
    }
  }

  function applySubstepControl(subDt: number, substepIndex = 0): void {
    const curRig = rig;
    const p = latestPlayer;
    const rd = latestRd;
    if (!curRig || !p || !rd || !curRig.pelvis.isValid()) return;
    if (substepIndex === 0 && !curRig.ownedWorld) snapshotBodies(curRig);

    syncIgnoredVehicle(curRig.physics, rd);
    if (curRig.ownedWorld) syncStandaloneColliders(curRig, p, rd);

    const grounded = p.grounded;
    const linDamp = grounded ? RAGDOLL.linearDampingGround : RAGDOLL.linearDampingAir;
    const angDamp = grounded ? RAGDOLL.angularDampingGround : RAGDOLL.angularDampingAir;
    for (const b of curRig.all) {
      b.setLinearDamping(linDamp);
      b.setAngularDamping(angDamp);
    }

    const pt = curRig.pelvis.translation();
    const plv = curRig.pelvis.linvel();
    const simFloor = probeRagdollGround(latestGround, p.x, p.y, p.z, p.y);
    const targetPelvisY = Math.max(p.y + RAGDOLL.pelvisRadius + 0.03, simFloor + RAGDOLL.pelvisRadius + 0.03);
    const dx = p.x - pt.x;
    const dy = targetPelvisY - pt.y;
    const dz = p.z - pt.z;
    const followRate = grounded ? RAGDOLL.pelvisFollowGround : RAGDOLL.pelvisFollowAir;
    const vertScale = dy < 0 && !curRig.ownedWorld ? 0.25 : 0.72;
    const pelvisMass = curRig.pelvis.mass();
    const dvx = dx * followRate + (p.vx - plv.x) * (grounded ? 6.5 : 3.2);
    const dvy = dy * followRate * vertScale + (p.vy - plv.y) * (grounded ? 4.5 : 2.2);
    const dvz = dz * followRate + (p.vz - plv.z) * (grounded ? 6.5 : 3.2);
    const maxCorr = pelvisMass * 14 * subDt;
    curRig.pelvis.applyImpulse(
      {
        x: clamp(dvx * pelvisMass * subDt, -maxCorr, maxCorr),
        y: clamp(dvy * pelvisMass * subDt, -maxCorr, maxCorr),
        z: clamp(dvz * pelvisMass * subDt, -maxCorr, maxCorr),
      },
      true,
    );

    const driftY = dy < 0 && !curRig.ownedWorld ? 0 : -dy;
    const driftLen = Math.hypot(-dx, driftY, -dz);
    if (driftLen > RAGDOLL.maxPelvisDrift) {
      const pull = (driftLen - RAGDOLL.maxPelvisDrift) / driftLen;
      const sx = dx * pull;
      const sy = (dy < 0 && !curRig.ownedWorld ? 0 : dy) * pull;
      const sz = dz * pull;
      for (const b of curRig.all) {
        const bt = b.translation();
        b.setTranslation({ x: bt.x + sx, y: bt.y + sy, z: bt.z + sz }, true);
      }
    }

    const hipStiff = grounded ? 2.5 : 36;
    const hipDamp = grounded ? 0.8 : 4.4;
    const hipCone = grounded ? 1.4 : RAGDOLL.maxHipCone;
    const hipAxisL = grounded ? localDown : localHipAxisL;
    const hipAxisR = grounded ? localDown : localHipAxisR;
    enforceSphericalCone(curRig.pelvis, curRig.chest, localUp, localUp, RAGDOLL.maxSpineBend, RAGDOLL.maxSpineTwist, 34, 4.2, subDt);
    enforceSphericalCone(curRig.chest, curRig.head, localUp, localUp, RAGDOLL.maxNeckBend, RAGDOLL.maxNeckTwist, 28, 3.6, subDt);
    enforceSphericalCone(curRig.pelvis, curRig.thighL, hipAxisL, localDown, hipCone, RAGDOLL.maxHipTwist, hipStiff, hipDamp, subDt);
    enforceSphericalCone(curRig.pelvis, curRig.thighR, hipAxisR, localDown, hipCone, RAGDOLL.maxHipTwist, hipStiff, hipDamp, subDt);
    enforceSphericalCone(curRig.chest, curRig.upperArmL, localShoulderAxisL, localDown, RAGDOLL.maxShoulderCone, RAGDOLL.maxShoulderTwist, grounded ? 8 : 20, 2.8, subDt);
    enforceSphericalCone(curRig.chest, curRig.upperArmR, localShoulderAxisR, localDown, RAGDOLL.maxShoulderCone, RAGDOLL.maxShoulderTwist, grounded ? 8 : 20, 2.8, subDt);

    if (rd.ejected && !grounded && rd.elapsed < RAGDOLL.braceDuration) {
      const cr = curRig.chest.rotation();
      qParent.set(cr.x, cr.y, cr.z, cr.w);
      const cfwd = tmp.copy(localFwd).applyQuaternion(qParent);
      const cside = tmp2.copy(localLeft).applyQuaternion(qParent);
      const ht = curRig.head.translation();
      const applyBrace = (arm: RapierRigidBody, sideSign: number) => {
        const at = arm.translation();
        const gx = ht.x + cfwd.x * 0.24 + cside.x * sideSign * 0.14;
        const gy = ht.y + cfwd.y * 0.24 + cside.y * sideSign * 0.14;
        const gz = ht.z + cfwd.z * 0.24 + cside.z * sideSign * 0.14;
        const k = RAGDOLL.braceImpulse * arm.mass() * subDt;
        arm.applyImpulse({ x: (gx - at.x) * k, y: (gy - at.y) * k, z: (gz - at.z) * k }, true);
      };
      applyBrace(curRig.forearmL, 1);
      applyBrace(curRig.forearmR, -1);
    }
  }

  function applyBoneWorld(bone: THREE.Bone, desiredWorld: THREE.Quaternion, weight: number): void {
    const local = parentWorldQuaternionInverse(bone, qInv).multiply(desiredWorld);
    if (weight >= 0.999) bone.quaternion.copy(local);
    else bone.quaternion.slerp(local, weight);
    bone.updateMatrixWorld(true);
  }

  function orientRestBone(bone: THREE.Bone, restWorldQ: THREE.Quaternion, from: THREE.Vector3, to: THREE.Vector3, sideRef: THREE.Vector3, weight: number): void {
    tmp.copy(to).sub(from);
    if (tmp.lengthSq() < 1e-6) return;
    tmp.normalize();
    tmp2.copy(sideRef).addScaledVector(tmp, -sideRef.dot(tmp));
    if (tmp2.lengthSq() < 1e-5) {
      tmp2.set(1, 0, 0).cross(tmp);
      if (tmp2.lengthSq() < 1e-5) tmp2.set(0, 0, 1).cross(tmp);
    }
    tmp2.normalize();
    delta.crossVectors(tmp2, tmp).normalize();
    mat.makeBasis(tmp2, tmp, delta);
    qTarget.setFromRotationMatrix(mat).multiply(restWorldQ);
    applyBoneWorld(bone, qTarget, weight);
  }

  const clearState = (): void => {
    activeRd = null;
    latestPlayer = null;
    latestRd = null;
    latestGround = null;
    latestObstacle = null;
    hasPrevSnapshot = false;
    teardownRig();
  };

  return {
    reset: clearState,
    dispose: clearState,
    step(root, p, rd, weight, ground, obstacle, dt, physics = null, alpha = 1, simPlayer) {
      if (!hipsBone || !chestBone || !headBone || weight <= 0.001) return;
      const validPhysics = physics && !physics.disposed ? physics : null;
      const physicsChanged = rig !== null && rig.physics !== validPhysics;
      const controlPlayer = simPlayer ?? p;
      const controlRd = simPlayer?.ragdoll ?? rd;
      const first = activeRd !== controlRd || rig === null || physicsChanged;

      latestPlayer = controlPlayer;
      latestRd = controlRd;
      latestGround = ground;
      latestObstacle = obstacle;

      if (first) {
        teardownRig();
        activeRd = controlRd;
        rig = spawnRapierRagdoll(rest, controlPlayer, controlRd, ground, validPhysics, applySubstepControl);
        seedInitialSnapshot(rig, controlPlayer, controlRd);
        lastVx = controlPlayer.vx;
        lastVy = controlPlayer.vy;
        lastVz = controlPlayer.vz;
      }
      syncIgnoredVehicle(validPhysics, controlRd);

      const curRig = rig;
      if (!curRig || !curRig.pelvis.isValid()) return;

      const safeDt = clamp(dt, 0, 0.06);
      if (!first && safeDt > 1e-4) {
        const dvx = controlPlayer.vx - lastVx;
        const dvy = (controlPlayer.vy - lastVy) + MOVE.gravity * safeDt;
        const dvz = controlPlayer.vz - lastVz;
        const dvMag = Math.hypot(dvx, dvy, dvz);
        if (dvMag > RAGDOLL.impactDetectDelta) {
          const pt = curRig.pelvis.translation();
          const nx = dvx / dvMag, ny = dvy / dvMag, nz = dvz / dvMag;
          for (const b of curRig.all) {
            const bt = b.translation();
            const rel = (bt.x - pt.x) * nx + (bt.y - pt.y) * ny + (bt.z - pt.z) * nz;
            const share = clamp(0.6 - rel * 0.35, 0.15, 0.95) * b.mass();
            b.applyImpulse({ x: dvx * share, y: dvy * share, z: dvz * share }, true);
          }
        }
        lastVx = controlPlayer.vx;
        lastVy = controlPlayer.vy;
        lastVz = controlPlayer.vz;
      }

      if (curRig.ownedWorld && safeDt > 1e-5) {
        const substeps = Math.max(1, Math.min(RAGDOLL.maxSubsteps, Math.ceil(safeDt / RAGDOLL.substep)));
        const h = safeDt / substeps;
        curRig.world.integrationParameters.dt = h;
        for (let s = 0; s < substeps; s++) {
          applySubstepControl(h, s);
          curRig.world.step();
        }
      }

      const blend = curRig.ownedWorld || !hasPrevSnapshot ? 1 : clamp(alpha, 0, 1);
      for (let i = 0; i < curRig.all.length; i++) {
        const b = curRig.all[i];
        const ip = interpPos[i];
        const ir = interpRot[i];
        const pp = prevPos[i];
        const pr = prevRot[i];
        if (!b || !ip || !ir || !pp || !pr || !b.isValid()) continue;
        const bt = b.translation();
        const br = b.rotation();
        if (blend >= 0.999) {
          ip.set(bt.x, bt.y, bt.z);
          ir.set(br.x, br.y, br.z, br.w);
        } else {
          ip.copy(pp).lerp(tmp.set(bt.x, bt.y, bt.z), blend);
          ir.copy(pr).slerp(qCurr.set(br.x, br.y, br.z, br.w), blend);
        }
      }

      pelvisPos.copy(interpPos[0] ?? pelvisPos);
      chestPos.copy(interpPos[1] ?? chestPos);
      headPos.copy(interpPos[2] ?? headPos);
      qPelvis.copy(interpRot[0] ?? qPelvis);

      upAxis.copy(chestPos).sub(pelvisPos);
      if (upAxis.lengthSq() > 1e-6) upAxis.normalize();
      else upAxis.set(0, 1, 0);
      sideAxis.copy(localLeft).applyQuaternion(qPelvis);
      sideAxis.addScaledVector(upAxis, -sideAxis.dot(upAxis));
      if (sideAxis.lengthSq() < 1e-4) {
        sideAxis.set(0, 1, 0).cross(upAxis);
        if (sideAxis.lengthSq() < 1e-4) sideAxis.set(1, 0, 0).cross(upAxis);
      }
      sideAxis.normalize();
      fwdAxis.crossVectors(sideAxis, upAxis).normalize();

      bodyLocalPoint(3, 0, -rest.upperArm * 0.5, 0, elbowLPos);
      bodyLocalPoint(4, 0, -rest.upperArm * 0.5, 0, elbowRPos);
      bodyLocalPoint(5, 0, -rest.forearm * 0.5, 0, handLPos);
      bodyLocalPoint(6, 0, -rest.forearm * 0.5, 0, handRPos);
      bodyLocalPoint(7, 0, -rest.thigh * 0.5, 0, kneeLPos);
      bodyLocalPoint(8, 0, -rest.thigh * 0.5, 0, kneeRPos);
      bodyLocalPoint(9, 0, -rest.shin * 0.5, 0, footLPos);
      bodyLocalPoint(10, 0, -rest.shin * 0.5, 0, footRPos);

      hipsBone.getWorldPosition(tmp);
      root.position.addScaledVector(delta.copy(pelvisPos).sub(tmp), weight);
      root.updateMatrixWorld(true);

      orientRestBone(hipsBone, hipsRestQ, pelvisPos, chestPos, sideAxis, weight);

      vHeadDir.copy(headPos).sub(chestPos);
      if (vHeadDir.lengthSq() > 1e-6) {
        vHeadDir.normalize();
        const headBendAngle = Math.acos(clamp(upAxis.dot(vHeadDir), -1, 1));
        if (spines.length > 0 && headBendAngle > 0.01) {
          vBendAxis.crossVectors(upAxis, vHeadDir);
          if (vBendAxis.lengthSq() > 1e-6) {
            vBendAxis.normalize();
            const spineArc = Math.min(RAGDOLL.maxSpineBend, headBendAngle * 0.58) * weight;
            const share = spineArc / spines.length;
            for (const bone of spines) {
              bone.getWorldQuaternion(qCurr);
              qSpin.setFromAxisAngle(vBendAxis, share);
              qTarget.copy(qSpin).multiply(qCurr);
              applyBoneWorld(bone, qTarget, 1);
            }
          }
        }
        if (neckBone) orientRestBone(neckBone, neckRestQ, chestPos, headPos, sideAxis, weight * 0.65);
        orientRestBone(headBone, headRestQ, chestPos, headPos, sideAxis, weight);
      }

      const clampLimbReach = (rootBone: THREE.Bone, l1: number, l2: number, minBend: number, maxBend: number, targetPos: THREE.Vector3) => {
        rootBone.getWorldPosition(tmp);
        delta.copy(targetPos).sub(tmp);
        const dist = delta.length();
        if (dist < 1e-5) return;
        const minR = Math.sqrt(Math.max(1e-4, l1 * l1 + l2 * l2 + 2 * l1 * l2 * Math.cos(maxBend)));
        const maxR = Math.sqrt(Math.max(1e-4, l1 * l1 + l2 * l2 + 2 * l1 * l2 * Math.cos(minBend)));
        if (dist < minR || dist > maxR) {
          delta.multiplyScalar(clamp(dist, minR, maxR) / dist);
          targetPos.copy(tmp).add(delta);
        }
      };

      const armPole = (index: number, jointPos: THREE.Vector3) => {
        const rot = interpRot[index];
        return poleScratch.copy(localFwd).applyQuaternion(rot ?? qCurr).multiplyScalar(-0.45).add(jointPos);
      };

      if (arms) {
        clampLimbReach(arms.L.upper, rest.upperArm, rest.forearm, RAGDOLL.minElbowFlex, RAGDOLL.maxElbowFlex, handLPos);
        clampLimbReach(arms.R.upper, rest.upperArm, rest.forearm, RAGDOLL.minElbowFlex, RAGDOLL.maxElbowFlex, handRPos);
        twoBoneIK(arms.L, handLPos, armPole(3, elbowLPos), weight);
        twoBoneIK(arms.R, handRPos, armPole(4, elbowRPos), weight);
      }

      legs.L.upper.getWorldPosition(vBendAxis);
      legs.R.upper.getWorldPosition(tmp2);
      vBendAxis.sub(tmp2);
      if (vBendAxis.lengthSq() > 1e-6) vBendAxis.normalize();
      else vBendAxis.copy(sideAxis);

      const legPole = (leg: LimbBones, footPos: THREE.Vector3) => {
        clampLimbReach(leg.upper, rest.thigh, rest.shin, RAGDOLL.minKneeFlex, RAGDOLL.maxKneeFlex, footPos);
        leg.upper.getWorldPosition(tmp2);
        tmp3.copy(footPos).sub(tmp2);
        if (tmp3.lengthSq() > 1e-6) {
          tmp3.normalize();
          delta.crossVectors(tmp3, vBendAxis);
          if (delta.lengthSq() > 1e-5) {
            return poleScratch.copy(tmp2).add(delta.normalize());
          }
        }
        return poleScratch.copy(tmp2).add(fwdAxis);
      };
      twoBoneIK(legs.L, footLPos, legPole(legs.L, footLPos), weight);
      twoBoneIK(legs.R, footRPos, legPole(legs.R, footRPos), weight);

      for (const side of ['L', 'R'] as const) {
        const toe = toes[side];
        const leg = legs[side];
        const footNode = side === 'L' ? footLPos : footRPos;
        const kneeNode = side === 'L' ? kneeLPos : kneeRPos;
        if (!toe) continue;
        leg.end.getWorldPosition(tmp);
        toe.getWorldPosition(delta).sub(tmp);
        if (delta.lengthSq() < 1e-6) continue;
        delta.normalize();
        tmp2.copy(footNode).sub(kneeNode).normalize().multiplyScalar(0.55).addScaledVector(fwdAxis, 0.72).normalize();
        leg.end.getWorldQuaternion(qCurr);
        qTarget.setFromUnitVectors(delta, tmp2).multiply(qCurr);
        applyBoneWorld(leg.end, qTarget, weight * 0.75);
      }
      root.updateMatrixWorld(true);
    },
  };
}
