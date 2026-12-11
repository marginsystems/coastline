import * as THREE from 'three';
import { wrapAngle } from '../../sim/math.ts';
import { rotateBoneWorld } from './ik.ts';
import { LEGS_FOLLOW } from './legs-follow.ts';

export const CHEST_AIM = {
  blendRate: 11,
  maxTwistRadians: LEGS_FOLLOW.trailChestAtMostRadians,
  pitchShare: 0.32,
  maxPitchRadians: 0.35,
  headPitchShare: 0.25,
  maxHeadPitchRadians: 0.25,
} as const;

interface Spring {
  x: number;
  v: number;
}

function stepSpring(s: Spring, target: number, hz: number, damping: number, dt: number): number {
  const w = hz * Math.PI * 2;
  const f = 1 + 2 * dt * damping * w;
  const ww = w * w;
  const dww = dt * ww;
  const det = f + dt * dww;
  const nx = (f * s.x + dt * s.v + dt * dww * target) / det;
  const nv = (s.v + dww * (target - s.x)) / det;
  s.x = nx;
  s.v = nv;
  return nx;
}

const approach = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

export interface BodyLeanInput {
  readonly vx: number;
  readonly vz: number;
  readonly yaw: number;
  readonly active: boolean;
}

export interface BodyLean {
  apply(dt: number, input: BodyLeanInput, hips: THREE.Bone): void;
}

export function createBodyLean(): BodyLean {
  const pitch: Spring = { x: 0, v: 0 };
  const roll: Spring = { x: 0, v: 0 };
  const dip: Spring = { x: 0, v: 0 };
  let lastVx = 0;
  let lastVz = 0;
  let aF = 0;
  let aS = 0;
  let primed = false;
  const right = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const base = new THREE.Vector3();
  const up = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const inv = new THREE.Matrix4();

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
        const k = approach(18, dt);
        aF += ((I.active ? ax * fx + az * fz : 0) - aF) * k;
        aS += ((I.active ? ax * rx + az * rz : 0) - aS) * k;
        const speed = Math.hypot(I.vx, I.vz);
        const fwdSpeed = I.vx * fx + I.vz * fz;
        const pitchTarget = I.active
          ? THREE.MathUtils.clamp(aF * 0.0055, -0.18, 0.16) + 0.065 * THREE.MathUtils.clamp(fwdSpeed / 8.6, 0, 1)
          : 0;
        const rollTarget = I.active ? THREE.MathUtils.clamp(aS * 0.0045, -0.065, 0.065) : 0;
        const dipTarget = I.active ? -Math.min(0.04, Math.hypot(aF, aS) * 0.001) * THREE.MathUtils.clamp(speed / 2, 0.35, 1) : 0;
        stepSpring(pitch, pitchTarget, 2.4, 0.58, dt);
        stepSpring(roll, rollTarget, 2.2, 0.7, dt);
        stepSpring(dip, dipTarget, 3.2, 0.55, dt);
      }
      right.set(rx, 0, rz);
      forward.set(fx, 0, fz);
      hips.updateWorldMatrix(true, false);
      if (Math.abs(pitch.x) > 1e-4) rotateBoneWorld(hips, right, pitch.x);
      if (Math.abs(roll.x) > 1e-4) rotateBoneWorld(hips, forward, -roll.x);
      const parent = hips.parent;
      if (parent && Math.abs(dip.x) > 1e-4) {
        inv.copy(parent.matrixWorld).invert();
        hips.getWorldPosition(base);
        offset.copy(base).add(up.set(0, dip.x, 0)).applyMatrix4(inv);
        hips.position.copy(offset);
      }
      hips.updateMatrixWorld(true);
    },
  };
}

export interface ChestAim {
  apply(dt: number, aimYaw: number, aimPitch: number, bodyYaw: number, active: boolean, spines: readonly THREE.Bone[], head: THREE.Bone | null): void;
}

export function createChestAim(): ChestAim {
  let blend = 0;
  return {
    apply(dt, aimYaw, aimPitch, bodyYaw, active, spines, head) {
      const C = CHEST_AIM;
      blend += ((active ? 1 : 0) - blend) * approach(C.blendRate, dt);
      if (blend < 1e-3 || spines.length === 0) return;
      const twist = THREE.MathUtils.clamp(wrapAngle(aimYaw - bodyYaw), -C.maxTwistRadians, C.maxTwistRadians) * blend;
      const share = spines.length;
      const pitchShare = THREE.MathUtils.clamp(-aimPitch * C.pitchShare, -C.maxPitchRadians, C.maxPitchRadians) * blend;
      for (const bone of spines) {
        bone.rotation.y += twist / share;
        bone.rotation.x += pitchShare / share;
      }
      if (head) {
        head.rotation.x += THREE.MathUtils.clamp(-aimPitch * C.headPitchShare, -C.maxHeadPitchRadians, C.maxHeadPitchRadians) * blend;
      }
    },
  };
}
