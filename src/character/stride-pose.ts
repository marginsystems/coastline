import * as THREE from 'three';
import { motionSpring } from '../motion-spring.ts';
import type { FootSide } from './gait.ts';
import type { Stride } from './locomotion.ts';

const POSE = {
  stance: 0.155, stagger: 0.075, movingStagger: 0.05, crouchWidth: 0.04, sideWidth: 0.06, runWidth: 0.055,
  ankleBehind: 0.055, footTurn: 0.14, stepLift: 0.116, sprintLift: 0.12,
  sideLift: 0.045, toeRoll: 0.44, sprintRoll: 0.82, sprintFold: 0.24, crouchHz: 3.9, crouchDamping: 0.88, travelRate: 19,
  breath: 0.0045, breathsPerSecond: 0.28, landingDip: 0.078,
  stand: 0.859, crouch: 0.53, bob: 0.034, sway: 0.021, crouchBack: 0.105,
} as const;

export interface StridePose {
  readonly move: number;
  readonly crouch: number;
  update(dt: number, stride: Stride, yaw: number, facing: number, crouched: boolean, snap: boolean, gaitDriven: boolean): void;
  placeHips(root: THREE.Object3D, hips: THREE.Bone, landing: number): void;
  placeFoot(side: FootSide, root: THREE.Object3D, ankle: THREE.Vector3, rotation: THREE.Quaternion, rest: THREE.Quaternion, lift: number): void;
}

export function createStridePose(): StridePose {
  let move = 0, crouch = 0, phase = 0, breath = 0, dx = 0, dz = 1, lateral = 0;
  let span = 0, duty = 0, sprint = 0, rolling = false;
  const crouchBlend = motionSpring();
  const rotation = new THREE.Quaternion();
  const pitch = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const left = new THREE.Vector3(1, 0, 0);
  const pos = new THREE.Vector3();
  return {
    get move() { return move; },
    get crouch() { return crouch; },
    update(dt, stride, yaw, facing, crouched, snap, gaitDriven) {
      move += (stride.move - move) * (snap ? 1 : 1 - Math.exp(-POSE.travelRate * dt));
      if (snap) crouchBlend.reset(Number(crouched));
      crouch = crouchBlend.step(Number(crouched), POSE.crouchHz, POSE.crouchDamping, dt);
      phase = stride.phase;
      rolling = gaitDriven;
      sprint = stride.tierWeights.sprint ?? 0;
      const cycle = stride.cycle;
      breath += dt * POSE.breathsPerSecond * Math.PI * 2;
      const offset = yaw - facing;
      lateral = Math.abs(cycle.x);
      dx = cycle.x * Math.cos(offset) + cycle.z * Math.sin(offset);
      dz = cycle.z * Math.cos(offset) - cycle.x * Math.sin(offset);
      span = cycle.span;
      duty = cycle.duty;
    },
    placeHips(root, hips, landing) {
      if (!hips.parent) return;
      const beat = Math.PI * 2 * (phase - duty / 2);
      const bob = Math.sin(beat) ** 2 * POSE.bob * move * (1 - crouch * 0.6);
      const ease = Math.sin(breath) * POSE.breath * (1 - move);
      const dip = Math.sin(Math.PI * landing) * POSE.landingDip * (1 - 0.5 * crouch);
      const height = THREE.MathUtils.lerp(POSE.stand, POSE.crouch, crouch) + ease - dip;
      pos.set(Math.cos(beat) * POSE.sway * move, height + bob, -POSE.ankleBehind - crouch * POSE.crouchBack);
      hips.position.copy(hips.parent.worldToLocal(root.localToWorld(pos)));
    },
    placeFoot(side, root, ankle, orientation, rest, lift) {
      const sign = side === 'L' ? 1 : -1;
      const t = (phase + (sign > 0 ? 0 : 0.5)) % 1;
      const swing = Math.max(0, (t - duty) / (1 - duty));
      const eased = swing * swing * (3 - 2 * swing);
      const height = Math.sin(Math.PI * swing) ** 2 * move;
      const fold = sprint * height * (1 - swing) * (1 - lateral);
      const travel = move * span * (swing > 0 ? eased - 0.5 : 0.5 - t / duty) - POSE.sprintFold * fold;
      const width = POSE.stance + POSE.crouchWidth * crouch + move * (POSE.sideWidth * lateral - POSE.runWidth * (1 - lateral));
      const stepHeight = (POSE.stepLift + sprint * POSE.sprintLift - lateral * POSE.sideLift) * (1 - crouch * 0.5);
      const stagger = POSE.stagger * (1 - move) + POSE.movingStagger * lateral * move;
      ankle.set(sign * width + dx * travel, lift + stepHeight * height, -POSE.ankleBehind + sign * stagger + dz * travel);
      root.localToWorld(ankle);
      const roll = rolling ? POSE.toeRoll * height * (1 - swing) * (1 - lateral) + POSE.sprintRoll * fold : 0;
      rotation.setFromAxisAngle(up, sign * POSE.footTurn);
      orientation.copy(root.quaternion).multiply(rotation).multiply(pitch.setFromAxisAngle(left, roll)).multiply(rest);
    },
  };
}
