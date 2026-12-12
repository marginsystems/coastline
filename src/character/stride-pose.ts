import * as THREE from 'three';
import { motionSpring } from '../motion-spring.ts';
import type { PlayerMode } from '../../sim/player.ts';
import type { FootSide } from './gait.ts';
import type { Stride } from './locomotion.ts';

const POSE = {
  stance: 0.138, stagger: 0.063, crouchWidth: 0.025, ankleBehind: 0.055, footTurn: 0.11,
  crouchHz: 2.55, crouchDamping: 0.88, travelRate: 19, hipMinimum: 0.78, lowBob: 0.01, highBob: 0.02, hipSpeed: 1.25, flightHeight: 0.87, flightRate: 9,
  landingDip: 0.056, stand: 0.928, crouch: 0.622, crouchBack: 0.08, toeReach: 0.20, heel: 0.065,
} as const;

type Exit = Extract<PlayerMode, { kind: 'exiting-vehicle' }>;

export interface StridePose {
  readonly move: number;
  readonly crouch: number;
  update(dt: number, stride: Stride, crouched: boolean, snap: boolean, gaitDriven: boolean, stand?: Exit): void;
  airborne(hips: THREE.Bone, root: THREE.Object3D, dt: number): void;
  placeHips(root: THREE.Object3D, hips: THREE.Bone, landing: number, blend?: number): void;
  placeFoot(side: FootSide, root: THREE.Object3D, ankle: THREE.Vector3, rotation: THREE.Quaternion, rest: THREE.Quaternion, lift: number): void;
}

export function createStridePose(): StridePose {
  let exit: Exit | undefined;
  let move = 0, crouch = 0, previousHeight = 0, interval = 0;
  const crouchBlend = motionSpring();
  const rotation = new THREE.Quaternion(), relative = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), animated = new THREE.Vector3();
  const contact = { L: true, R: true };
  return {
    get move() { return move; },
    get crouch() { return crouch; },
    update(dt, stride, crouched, snap, gaitDriven, stand) {
      exit = stand;
      interval = dt;
      if (snap || stand) previousHeight = 0;
      move += (stride.move - move) * (snap ? 1 : 1 - Math.exp(-POSE.travelRate * dt));
      if (stand) move = 0;
      if (snap) crouchBlend.reset(Number(crouched));
      crouch = crouchBlend.step(Number(crouched), POSE.crouchHz, POSE.crouchDamping, dt);
      contact.L = !gaitDriven || stride.contact.L;
      contact.R = !gaitDriven || stride.contact.R;
    },
    airborne(hips, root, dt) {
      if (!hips.parent || !previousHeight) return;
      previousHeight = THREE.MathUtils.lerp(previousHeight, POSE.flightHeight, 1 - Math.exp(-POSE.flightRate * dt));
      hips.getWorldPosition(pos);
      pos.y = root.position.y + previousHeight;
      hips.position.copy(hips.parent.worldToLocal(pos));
    },
    placeHips(root, hips, landing, blend = 1) {
      if (!hips.parent) return;
      const height = THREE.MathUtils.lerp(POSE.stand, POSE.crouch, crouch);
      pos.set(0, height, -POSE.ankleBehind - crouch * POSE.crouchBack);
      hips.getWorldPosition(animated);
      root.localToWorld(pos).lerp(animated, move);
      const localY = (animated.y - root.position.y) / root.scale.y;
      const upright = Math.max(POSE.hipMinimum, localY);
      const lowered = THREE.MathUtils.clamp(localY, POSE.crouch - POSE.lowBob, POSE.crouch + POSE.highBob);
      const walking = THREE.MathUtils.lerp(upright, lowered, crouch);
      const desired = THREE.MathUtils.lerp(height, walking, move) * root.scale.y;
      const maxStep = POSE.hipSpeed * interval;
      previousHeight = previousHeight ? THREE.MathUtils.clamp(desired, previousHeight - maxStep, previousHeight + maxStep) : desired;
      pos.y = root.position.y + previousHeight;
      pos.y -= Math.sin(Math.PI * landing) * POSE.landingDip * (1 - 0.5 * crouch);
      hips.position.lerp(hips.parent.worldToLocal(pos), blend);
    },
    placeFoot(side, root, ankle, orientation, rest, lift) {
      const sign = side === 'L' ? 1 : -1;
      pos.set(sign * (POSE.stance + POSE.crouchWidth * crouch), lift, -POSE.ankleBehind + sign * POSE.stagger);
      const floor = root.localToWorld(pos).y;
      if (exit) pos.set(exit.exitX + pos.x - root.position.x, floor, exit.exitZ + pos.z - root.position.z);
      ankle.lerp(pos, 1 - move);
      rotation.setFromAxisAngle(up, sign * POSE.footTurn).premultiply(root.quaternion).multiply(rest);
      orientation.slerp(rotation, contact[side] ? 1 : 1 - move);
      relative.copy(rest).invert().premultiply(orientation);
      const slope = pos.set(0, 0, 1).applyQuaternion(relative).y;
      ankle.y = Math.max(ankle.y, floor + root.scale.y * Math.max(POSE.heel * slope, -POSE.toeReach * slope));
    },
  };
}
