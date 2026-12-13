import * as THREE from 'three';
import { wrapAngle } from '../../sim/math.ts';
import { rotateBoneWorld } from './ik.ts';
import { motionSpring } from '../motion-spring.ts';

export const CHEST_AIM = {
  blendRate: 14, shoulderAngle: -0.24, adsAngle: -0.31, pitchShare: 0.43,
  sideLean: 0.17, sideFollow: 0.26, sideCounter: 0.058, maxPitch: 1.16, maxSpineTurn: 1.26, neckShare: 0.42,
  upright: -0.19, crouchPitch: 0.33, runPitch: 0.24, idlePitch: 0.045,
  drivePitch: 0.19, sprintPitch: 0.049, travelPitch: 0.085, adsBrace: 0.46, shoulderSwing: 0.16, freeSwing: 0.19, shoulderRoll: 0.055, compression: 0.043, loadLag: 0.46, armLead: 0.68,
  walkTurn: 0.29, runTurn: 0.39, armedTurn: 0.31, release: 0.64, supportLag: 0.35,
  bank: 0.31, strideBank: 0.032, followHz: 3.8, followDamping: 0.84, headFollow: 0.26,
  headBias: 0.035, yawRate: 9, pitchRate: 8, lookDamping: 0.93,
} as const;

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
  const pitch = motionSpring(), roll = motionSpring(), dip = motionSpring();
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
        pitch.step(pitchTarget, 2.4, 0.58, dt);
        roll.step(rollTarget, 2.2, 0.7, dt);
        dip.step(dipTarget, 3.2, 0.55, dt);
      }
      right.set(rx, 0, rz);
      forward.set(fx, 0, fz);
      hips.updateWorldMatrix(true, false);
      if (Math.abs(pitch.value) > 1e-4) rotateBoneWorld(hips, right, -pitch.value);
      if (Math.abs(roll.value) > 1e-4) rotateBoneWorld(hips, forward, roll.value);
      const parent = hips.parent;
      if (parent && Math.abs(dip.value) > 1e-4) {
        inv.copy(parent.matrixWorld).invert();
        hips.getWorldPosition(base);
        offset.copy(base).add(up.set(0, dip.value, 0)).applyMatrix4(inv);
        hips.position.copy(offset);
      }
      hips.updateMatrixWorld(true);
    },
  };
}

interface LookInput {
  readonly yaw: number;
  readonly pitch: number;
  readonly active: boolean;
  readonly snap: boolean;
  readonly influence?: number;
  readonly armed: boolean;
  readonly ads: boolean;
  readonly crouch: number;
  readonly lateral: number;
  readonly forward: number;
  readonly phase: number;
  readonly duty: number;
  readonly sprint: number;
  readonly jog: number;
  readonly move: number;
  readonly reload: number;
  readonly kick: number;
}

export function createChestAim() {
  const yaw = motionSpring(), pitch = motionSpring(), lean = motionSpring(), turn = motionSpring();
  const current = new THREE.Quaternion(), target = new THREE.Quaternion();
  const axis = new THREE.Vector3(), angles = new THREE.Euler(0, 0, 0, 'YXZ');
  let blend = 0, shoulder = 0, sight = 0;

  function distribute(end: THREE.Bone, bones: readonly THREE.Bone[], limit: number, neck = false): void {
    end.getWorldQuaternion(current);
    target.multiply(current.invert()).normalize();
    if (target.w < 0) target.set(-target.x, -target.y, -target.z, -target.w);
    const turn = Math.min(limit, 2 * Math.acos(Math.min(1, target.w))) * blend;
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
    get travelYaw() { return turn.value * blend; },
    apply(dt: number, input: LookInput, spines: readonly THREE.Bone[], head: THREE.Bone | null) {
      const C = CHEST_AIM, chest = spines[spines.length - 1];
      const k = input.snap ? 1 : approach(C.blendRate, dt);
      blend += ((input.active ? input.influence ?? 1 : 0) - blend) * k;
      sight += (Number(input.ads && input.armed) - sight) * k;
      shoulder += ((input.armed ? input.ads ? C.adsAngle : C.shoulderAngle : 0) - shoulder) * k;
      if (input.snap || !input.active) {
        yaw.reset(input.yaw);
        pitch.reset(input.pitch);
        lean.reset();
        turn.reset();
      }
      if (blend < 0.001 || !chest) return;
      const facing = yaw.step(yaw.value + wrapAngle(input.yaw - yaw.value), C.yawRate, C.lookDamping, dt);
      const elevation = THREE.MathUtils.clamp(pitch.step(input.pitch, C.pitchRate, C.lookDamping, dt), -C.maxPitch, C.maxPitch);
      const beat = input.phase * Math.PI * 2;
      const running = input.move * (1 - input.crouch * 0.72);
      const swing = running * (1 - sight * 0.78) * (1 - input.reload * 0.65);
      const pace = input.jog + input.sprint;
      const diagonal = THREE.MathUtils.smoothstep(input.forward, 0, Math.SQRT1_2);
      const forward = input.forward > 0 ? diagonal : input.forward;
      const freedom = (1 - sight) * (1 - input.reload) * (1 - input.crouch);
      const follow = input.armed ? C.armedTurn * (0.57 + pace * 0.43) : THREE.MathUtils.lerp(C.walkTurn, C.runTurn, pace);
      const direction = input.lateral * THREE.MathUtils.lerp(C.sideFollow, 1, diagonal) * freedom;
      const travel = turn.step(direction * follow, C.followHz, C.followDamping, dt);
      const open = shoulder * (1 - running * freedom * diagonal * C.release);
      const drive = (C.runPitch + C.travelPitch * pace + C.drivePitch * forward * pace
        + C.sprintPitch * input.sprint) * (1 - sight * C.adsBrace);
      const load = beat - Math.PI * input.duty - C.supportLag;
      const bank = input.lateral * C.sideLean * (0.58 + pace * 0.42) * (1 - diagonal * (1 - C.bank)) * (1 - sight * C.adsBrace);
      const roll = lean.step(-bank, 3.6, 0.86, dt)
        + swing * (Math.sin(beat) * C.shoulderRoll - Math.cos(load) * C.strideBank);
      const incline = C.upright + C.idlePitch + input.crouch * C.crouchPitch + running * drive
        + C.compression * swing * Math.cos(load * 2) * (0.55 + 0.45 * pace);
      const arc = input.armed ? C.shoulderSwing : C.freeSwing;
      const lead = input.armed ? -C.loadLag : C.armLead * pace;
      const counter = C.sideCounter * Math.abs(input.lateral) * (1 - diagonal) * Math.sin(load) * freedom;
      const twist = swing * (Math.cos(beat + lead) * arc * forward + counter);
      target.setFromEuler(angles.set(incline - elevation * C.pitchShare - input.kick, facing + travel + open + twist - input.reload * 0.2, roll, 'YXZ'));
      distribute(chest, spines, C.maxSpineTurn);
      if (head) {
        const neck = head.parent;
        target.setFromEuler(angles.set(C.headBias - elevation + input.reload * 0.25, facing + travel * C.headFollow, roll * 0.18 - sight * 0.045, 'YXZ'));
        distribute(head, neck instanceof THREE.Bone ? [neck, head] : [head], C.maxSpineTurn, true);
      }
    },
  };
}
