import * as THREE from 'three';
import { motionSpring } from '../motion-spring.ts';
import type { PlayerMode } from '../../sim/player.ts';
import type { FootSide } from './gait.ts';
import type { Stride } from './locomotion.ts';

export const POSE = {
  maxRoll: 0.81, heelStrike: 0.235, maxYaw: 0.66,
  stance: 0.138, stagger: 0.063, crouchWidth: 0.025, ankleBehind: 0.055, footTurn: 0.11,
  crouchHz: 2.55, crouchDamping: 0.88, travelRate: 19, hipMinimum: 0.74, lowBob: 0.024, highBob: 0.045, hipSpeed: 1.15, hipResponse: 38, flightHeight: 0.87, flightRate: 9,
  landingDip: 0.056, stand: 0.928, crouch: 0.622, crouchBack: 0.08, ball: 0.126, toe: 0.192, toeRise: 0.009, rim: 0.212, rimRise: 0.018, heel: 0.065,
} as const;

type Exit = Extract<PlayerMode, { kind: 'exiting-vehicle' }>;

export interface StridePose {
  readonly move: number;
  readonly crouch: number;
  update(dt: number, stride: Stride, crouched: boolean, snap: boolean, gaitDriven: boolean, stand?: Exit, turn?: number): void;
  airborne(hips: THREE.Bone, root: THREE.Object3D, dt: number): void;
  placeHips(root: THREE.Object3D, hips: THREE.Bone, landing: number, blend?: number): void;
  placeFoot(side: FootSide, root: THREE.Object3D, ankle: THREE.Vector3, rotation: THREE.Quaternion, rest: THREE.Quaternion, lift: number): number;
}

export function createStridePose(): StridePose {
  let exit: Exit | undefined;
  let move = 0, turnWeight = 0, crouch = 0, previousHeight = 0, interval = 0;
  const crouchBlend = motionSpring();
  const rotation = new THREE.Quaternion(), relative = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), animated = new THREE.Vector3();
  const local = new THREE.Euler(0, 0, 0, 'YXZ');
  return {
    get move() { return move; },
    get crouch() { return crouch; },
    update(dt, stride, crouched, snap, gaitDriven, stand, turn = 0) {
      turnWeight += (turn - turnWeight) * (snap ? 1 : 1 - Math.exp(-POSE.travelRate * dt));
      exit = stand;
      interval = dt;
      if (snap || stand) previousHeight = 0;
      move += (stride.move - move) * (snap ? 1 : 1 - Math.exp(-POSE.travelRate * dt));
      if (stand) move = 0;
      if (snap) crouchBlend.reset(Number(crouched));
      crouch = crouchBlend.step(Number(crouched), POSE.crouchHz, POSE.crouchDamping, dt);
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
      const smoothed = THREE.MathUtils.lerp(previousHeight, desired, 1 - Math.exp(-POSE.hipResponse * interval));
      previousHeight = previousHeight ? THREE.MathUtils.clamp(smoothed, previousHeight - maxStep, previousHeight + maxStep) : desired;
      pos.y = root.position.y + previousHeight;
      pos.y -= Math.sin(Math.PI * landing) * POSE.landingDip * (1 - 0.5 * crouch);
      hips.position.lerp(hips.parent.worldToLocal(pos), blend);
    },
    placeFoot(side, root, ankle, orientation, rest, lift) {
      const sign = side === 'L' ? 1 : -1;
      pos.set(sign * (POSE.stance + POSE.crouchWidth * crouch), lift, -POSE.ankleBehind + sign * POSE.stagger);
      const floor = root.localToWorld(pos).y;
      if (exit) pos.set(exit.exitX + pos.x - root.position.x, floor, exit.exitZ + pos.z - root.position.z);
      ankle.lerp(pos, 1 - Math.max(turnWeight, move));
      relative.copy(root.quaternion).invert().multiply(orientation).multiply(rotation.copy(rest).invert());
      local.setFromQuaternion(relative, 'YXZ');
      const pitch = move * THREE.MathUtils.clamp(local.x, -POSE.heelStrike, POSE.maxRoll);
      const yaw = THREE.MathUtils.lerp(sign * POSE.footTurn, THREE.MathUtils.clamp(local.y, -POSE.maxYaw, POSE.maxYaw), move);
      rotation.setFromAxisAngle(up, yaw).premultiply(root.quaternion);
      orientation.copy(rotation).multiply(relative.setFromAxisAngle(pos.set(1, 0, 0), pitch)).multiply(rest);
      const slope = Math.sin(pitch);
      const cosine = Math.cos(pitch);
      const pivot = root.scale.y * (Math.max(-POSE.heel * slope, POSE.ball * slope,
        POSE.toe * slope - POSE.toeRise * cosine, POSE.rim * slope - POSE.rimRise * cosine) - lift * (1 - cosine));
      ankle.y = Math.max(ankle.y, floor + pivot);
      return pivot;
    },
  };
}
