import * as THREE from 'three';
import { wrapAngle } from '../../sim/math.ts';
import { rotateBoneWorld } from './ik.ts';
import { motionSpring } from '../motion-spring.ts';

export const CHEST_AIM = {
  blendRate: 14,
  headYawLimit: 0.55,
  headPitchLimit: 0.45,
  maxPitch: 1.15,
  maxSpineTurn: 1.1,
  spinePitchShare: 0.45,
  neckShare: 0.42,
  headBias: 0.02,
  yawRate: 12,
  pitchRate: 12,
  lookDamping: 0.92,
  bankRate: 5.2,
  bankDamping: 0.84,
  maxBank: 0.105,
  maxAccelPitch: 0.068,
  accelScale: 0.0052,
  bankScale: 0.017,
} as const;

const approach = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

export interface BodyLeanInput {
  readonly vx: number;
  readonly vz: number;
  readonly yaw: number;
  readonly active: boolean;
  readonly ads?: boolean;
}

export interface BodyLean {
  apply(dt: number, input: BodyLeanInput, hips: THREE.Bone): void;
}

export function createBodyLean(): BodyLean {
  const pitch = motionSpring(), roll = motionSpring();
  let lastVx = 0, lastVz = 0, aF = 0, aS = 0, primed = false;
  const right = new THREE.Vector3();
  const forward = new THREE.Vector3();

  return {
    apply(dt, I, hips) {
      const fx = Math.sin(I.yaw);
      const fz = Math.cos(I.yaw);
      const rx = -Math.cos(I.yaw);
      const rz = Math.sin(I.yaw);
      if (dt > 0) {
        if (!primed) {
          lastVx = I.vx;
          lastVz = I.vz;
          primed = true;
        }
        const ax = (I.vx - lastVx) / dt;
        const az = (I.vz - lastVz) / dt;
        lastVx = I.vx;
        lastVz = I.vz;
        const k = approach(12, dt);
        aF += ((I.active ? ax * fx + az * fz : 0) - aF) * k;
        aS += ((I.active ? ax * rx + az * rz : 0) - aS) * k;
        const gain = I.active ? (I.ads ? 0.15 : 1) : 0;
        const pitchTarget = gain > 0
          ? THREE.MathUtils.clamp(aF * CHEST_AIM.accelScale * gain, -CHEST_AIM.maxAccelPitch, CHEST_AIM.maxAccelPitch)
          : 0;
        const rollTarget = gain > 0
          ? THREE.MathUtils.clamp(aS * CHEST_AIM.bankScale * 0.55 * gain, -CHEST_AIM.maxBank, CHEST_AIM.maxBank)
          : 0;
        pitch.step(pitchTarget, 3.2, 0.78, dt);
        roll.step(rollTarget, CHEST_AIM.bankRate, CHEST_AIM.bankDamping, dt);
      }
      right.set(rx, 0, rz);
      forward.set(fx, 0, fz);
      hips.updateWorldMatrix(true, false);
      if (Math.abs(pitch.value) > 1e-4) rotateBoneWorld(hips, right, -pitch.value);
      if (Math.abs(roll.value) > 1e-4) rotateBoneWorld(hips, forward, roll.value);
      hips.updateMatrixWorld(true);
    },
  };
}

interface LookInput {
  readonly airborne: boolean;
  readonly bodyYaw: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly active: boolean;
  readonly snap: boolean;
  readonly influence?: number;
  readonly armed: boolean;
  readonly combatAim: boolean;
  readonly ads: boolean;
  readonly crouched?: boolean;
  readonly reload: number;
  readonly kick: number;
}

export function createChestAim(chest?: THREE.Bone | null) {
  const yaw = motionSpring(), pitch = motionSpring();
  const up = new THREE.Vector3(0, 1, 0);
  const rightAxis = new THREE.Vector3();
  const fwdAxis = new THREE.Vector3();
  const current = new THREE.Quaternion(), target = new THREE.Quaternion();
  const axis = new THREE.Vector3(), angles = new THREE.Euler(0, 0, 0, 'YXZ');
  const restLeft = new THREE.Vector3(1, 0, 0);
  const restUp = new THREE.Vector3(0, 1, 0);
  if (chest) {
    chest.updateWorldMatrix(true, false);
    const invChest = chest.getWorldQuaternion(current).invert();
    restLeft.applyQuaternion(invChest);
    restUp.applyQuaternion(invChest);
  }
  const chestSide = new THREE.Vector3();
  const chestUp = new THREE.Vector3();
  const basePos = new THREE.Vector3();
  const topPos = new THREE.Vector3();
  let blend = 0, combatBlend = 0, standBlend = 0;

  function orientBoneToward(end: THREE.Bone, bones: readonly THREE.Bone[], limit: number, weight: number, neck = false): void {
    if (weight < 0.001) return;
    end.getWorldQuaternion(current);
    target.multiply(current.invert()).normalize();
    if (target.w < 0) target.set(-target.x, -target.y, -target.z, -target.w);
    const turn = Math.min(limit, 2 * Math.acos(Math.min(1, target.w))) * weight;
    if (turn < 0.0001) return;
    axis.set(target.x, target.y, target.z).normalize();
    for (const bone of bones) {
      const share = neck && bones.length === 2
        ? bone === end ? 1 - CHEST_AIM.neckShare : CHEST_AIM.neckShare
        : 1 / bones.length;
      rotateBoneWorld(bone, axis, turn * share);
    }
  }

  return {
    get travelYaw() { return 0; },
    apply(dt: number, input: LookInput, spines: readonly THREE.Bone[], head: THREE.Bone | null) {
      const C = CHEST_AIM;
      const k = input.snap ? 1 : approach(C.blendRate, dt);
      blend += ((input.active ? input.influence ?? 1 : 0) - blend) * k;
      combatBlend += ((input.active && input.combatAim ? 1 : 0) - combatBlend) * k;
      const sk = input.snap ? 1 : approach(6, dt);
      standBlend += ((input.active && input.armed && !input.crouched ? 1 : 0) - standBlend) * sk;
      if (input.snap || !input.active) {
        yaw.reset(input.yaw);
        pitch.reset(input.pitch);
      }
      if (blend < 0.001) return;
      const yawRate = input.ads ? 22 : C.yawRate;
      const pitchRate = input.ads ? 20 : C.pitchRate;
      const facing = yaw.step(yaw.value + wrapAngle(input.yaw - yaw.value), yawRate, C.lookDamping, dt);
      const elevation = THREE.MathUtils.clamp(pitch.step(input.pitch, pitchRate, C.lookDamping, dt), -C.maxPitch, C.maxPitch);
      const relYaw = wrapAngle(facing - input.bodyYaw);

      if (combatBlend > 0.005 && spines.length > 0) {
        const stanceYaw = input.armed ? (input.ads ? -0.18 : -0.16) : 0;
        const top = spines[spines.length - 1];
        let spineYaw = THREE.MathUtils.clamp(relYaw, -0.75, 0.75) * combatBlend + stanceYaw * combatBlend;
        if (top && chest) {
          top.updateWorldMatrix(true, false);
          chestSide.copy(restLeft).applyQuaternion(top.getWorldQuaternion(current));
          const actualChestYaw = Math.atan2(-chestSide.z, chestSide.x);
          spineYaw = THREE.MathUtils.clamp(wrapAngle(facing + stanceYaw - actualChestYaw), -0.95, 0.95) * combatBlend;
        }
        const spinePitch = (elevation * C.spinePitchShare + input.kick * 0.45) * combatBlend;
        rightAxis.set(-Math.cos(facing), 0, Math.sin(facing));
        fwdAxis.set(Math.sin(facing), 0, Math.cos(facing));
        const share = 1 / spines.length;
        for (const bone of spines) {
          if (Math.abs(spineYaw) > 1e-4) rotateBoneWorld(bone, up, spineYaw * share);
          bone.updateMatrixWorld(true);
        }
        let hunchFix = 0;
        let rollFix = 0;
        let trunkRollFix = 0;
        if (top && chest && standBlend > 0.005) {
          top.updateWorldMatrix(true, false);
          chestUp.copy(restUp).applyQuaternion(top.getWorldQuaternion(current));
          const upY = Math.max(0.15, chestUp.y);
          const curFwd = Math.atan2(chestUp.dot(fwdAxis), upY);
          const curRoll = Math.atan2(chestUp.dot(rightAxis), upY);
          const uprightGate = 1 - THREE.MathUtils.smoothstep(curFwd, 0.45, 0.72);
          const maxLean = input.ads ? 0.06 : 0.1;
          const levelW = (input.ads ? 0.92 : 0.72) * combatBlend * standBlend * uprightGate;
          if (curFwd > maxLean) hunchFix = THREE.MathUtils.clamp((curFwd - maxLean) * levelW, 0, 0.42);
          rollFix = THREE.MathUtils.clamp(-curRoll * levelW, -0.45, 0.45);
          const waist = spines[0];
          const base = waist?.parent ?? waist;
          if (base) {
            base.getWorldPosition(basePos);
            top.getWorldPosition(topPos);
            topPos.sub(basePos);
            const tRoll = Math.atan2(topPos.dot(rightAxis), Math.max(0.15, topPos.y));
            trunkRollFix = THREE.MathUtils.clamp(-tRoll * levelW, -0.35, 0.35);
          }
        }
        const totalPitch = spinePitch + hunchFix;
        if (Math.abs(trunkRollFix) > 1e-4 && spines[0]) {
          rotateBoneWorld(spines[0], fwdAxis, trunkRollFix);
          spines[0].updateMatrixWorld(true);
          if (top && chest && standBlend > 0.005) {
            top.updateWorldMatrix(true, false);
            chestUp.copy(restUp).applyQuaternion(top.getWorldQuaternion(current));
            const curRoll = Math.atan2(chestUp.dot(rightAxis), Math.max(0.15, chestUp.y));
            const curFwd = Math.atan2(chestUp.dot(fwdAxis), Math.max(0.15, chestUp.y));
            const uprightGate = 1 - THREE.MathUtils.smoothstep(curFwd, 0.45, 0.72);
            const levelW = (input.ads ? 0.92 : 0.72) * combatBlend * standBlend * uprightGate;
            rollFix = THREE.MathUtils.clamp(-curRoll * levelW, -0.45, 0.45);
          }
        }
        for (const bone of spines) {
          if (Math.abs(totalPitch) > 1e-4) rotateBoneWorld(bone, rightAxis, totalPitch * share);
          if (Math.abs(rollFix) > 1e-4) rotateBoneWorld(bone, fwdAxis, rollFix * share);
          bone.updateMatrixWorld(true);
        }
      }

      if (head) {
        const neck = head.parent;
        const headChain = neck instanceof THREE.Bone ? [neck, head] : [head];
        if (combatBlend > 0.01) {
          target.setFromEuler(angles.set(C.headBias - elevation + input.reload * 0.15, facing, 0, 'YXZ'));
          orientBoneToward(head, headChain, C.maxSpineTurn, blend * combatBlend, true);
        }
        const freeWeight = blend * (1 - combatBlend) * (input.airborne ? 0.35 : 0.65);
        if (freeWeight > 0.01) {
          const glanceYaw = THREE.MathUtils.clamp(relYaw, -C.headYawLimit, C.headYawLimit) * freeWeight;
          const glancePitch = THREE.MathUtils.clamp(elevation, -C.headPitchLimit, C.headPitchLimit) * freeWeight * 0.55;
          rightAxis.set(-Math.cos(input.bodyYaw), 0, Math.sin(input.bodyYaw));
          for (const bone of headChain) {
            const share = headChain.length === 2 ? (bone === head ? 1 - C.neckShare : C.neckShare) : 1;
            if (Math.abs(glanceYaw) > 1e-4) rotateBoneWorld(bone, up, glanceYaw * share);
            if (Math.abs(glancePitch) > 1e-4) rotateBoneWorld(bone, rightAxis, glancePitch * share);
            bone.updateMatrixWorld(true);
          }
        }
      }
    },
  };
}
