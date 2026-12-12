import * as THREE from 'three';
import { motionSpring } from '../motion-spring.ts';
import type { FootSide } from './gait.ts';
import type { Stride } from './locomotion.ts';

const POSE = {
  stance: 0.138, stagger: 0.063, crouchWidth: 0.04, ankleBehind: 0.055, footTurn: 0.11,
  crouchHz: 3.9, crouchDamping: 0.88, travelRate: 19, breath: 0.0045, breathsPerSecond: 0.28,
  landingDip: 0.078, stand: 0.859, crouch: 0.53, crouchBack: 0.105, toeReach: 0.20, heel: 0.065,
} as const;

export interface StridePose {
  readonly move: number;
  readonly crouch: number;
  update(dt: number, stride: Stride, crouched: boolean, snap: boolean, gaitDriven: boolean): void;
  placeHips(root: THREE.Object3D, hips: THREE.Bone, landing: number): void;
  placeFoot(side: FootSide, root: THREE.Object3D, ankle: THREE.Vector3, rotation: THREE.Quaternion, rest: THREE.Quaternion, lift: number): void;
}

export function createStridePose(): StridePose {
  let move = 0, crouch = 0, breath = 0;
  const crouchBlend = motionSpring();
  const rotation = new THREE.Quaternion(), relative = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), animated = new THREE.Vector3();
  const contact = { L: true, R: true };
  return {
    get move() { return move; },
    get crouch() { return crouch; },
    update(dt, stride, crouched, snap, gaitDriven) {
      move += (stride.move - move) * (snap ? 1 : 1 - Math.exp(-POSE.travelRate * dt));
      if (snap) crouchBlend.reset(Number(crouched));
      crouch = crouchBlend.step(Number(crouched), POSE.crouchHz, POSE.crouchDamping, dt);
      breath += dt * POSE.breathsPerSecond * Math.PI * 2;
      contact.L = !gaitDriven || stride.contact.L;
      contact.R = !gaitDriven || stride.contact.R;
    },
    placeHips(root, hips, landing) {
      if (!hips.parent) return;
      const height = THREE.MathUtils.lerp(POSE.stand, POSE.crouch, crouch) + Math.sin(breath) * POSE.breath;
      pos.set(0, height, -POSE.ankleBehind - crouch * POSE.crouchBack);
      root.localToWorld(pos).lerp(hips.getWorldPosition(animated), move);
      pos.y -= Math.sin(Math.PI * landing) * POSE.landingDip * (1 - 0.5 * crouch);
      hips.position.copy(hips.parent.worldToLocal(pos));
    },
    placeFoot(side, root, ankle, orientation, rest, lift) {
      const sign = side === 'L' ? 1 : -1;
      pos.set(sign * (POSE.stance + POSE.crouchWidth * crouch), lift, -POSE.ankleBehind + sign * POSE.stagger);
      const floor = root.localToWorld(pos).y;
      ankle.lerp(pos, 1 - move);
      rotation.setFromAxisAngle(up, sign * POSE.footTurn).premultiply(root.quaternion).multiply(rest);
      orientation.slerp(rotation, contact[side] ? 1 : 1 - move);
      relative.copy(rest).invert().premultiply(orientation);
      const slope = pos.set(0, 0, 1).applyQuaternion(relative).y;
      ankle.y = Math.max(ankle.y, floor + root.scale.y * Math.max(POSE.heel * slope, -POSE.toeReach * slope));
    },
  };
}
