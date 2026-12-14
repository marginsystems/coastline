import * as THREE from 'three';
import { motionSpring } from '../motion-spring.ts';
import type { PlayerMode } from '../../sim/player.ts';
import type { FootSide } from './gait.ts';
import type { Stride } from './locomotion.ts';

export const POSE = {
  stance: 0.138,
  stagger: 0.04,
  ankleBehind: 0.055,
  footTurn: 0.11,
  stand: 0.928,
  crouchHz: 3.2,
  crouchDamping: 0.88,
  travelRate: 16,
  landingDip: 0.045,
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
  let move = 0, crouch = 0;
  const crouchBlend = motionSpring();
  const pos = new THREE.Vector3();

  return {
    get move() { return move; },
    get crouch() { return crouch; },
    update(dt, stride, crouched, snap, _gaitDriven, stand) {
      exit = stand;
      move += (stride.move - move) * (snap ? 1 : 1 - Math.exp(-POSE.travelRate * dt));
      if (stand) move = 0;
      if (snap) crouchBlend.reset(Number(crouched));
      crouch = crouchBlend.step(Number(crouched), POSE.crouchHz, POSE.crouchDamping, dt);
    },
    airborne(_hips, _root, _dt) {},
    placeHips(_root, hips, landing, blend = 1) {
      if (!hips.parent || landing <= 0.001) return;
      hips.getWorldPosition(pos);
      pos.y -= Math.sin(Math.PI * landing) * POSE.landingDip * (1 - 0.5 * crouch) * blend;
      hips.position.copy(hips.parent.worldToLocal(pos));
    },
    placeFoot(side, root, ankle, _orientation, _rest, lift) {
      if (!exit) return 0;
      const sign = side === 'L' ? 1 : -1;
      pos.set(sign * POSE.stance, lift, -POSE.ankleBehind + sign * POSE.stagger);
      const floor = root.localToWorld(pos).y;
      pos.set(exit.exitX + pos.x - root.position.x, floor, exit.exitZ + pos.z - root.position.z);
      ankle.lerp(pos, 1 - move);
      return 0;
    },
  };
}
