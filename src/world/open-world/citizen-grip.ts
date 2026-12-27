import * as THREE from 'three';
import { twoBoneIK, type LimbBones } from '../../character/ik.ts';
import { ACCESSORY } from './citizen-accessories.ts';
import type { CitizenDog } from './citizen-dogs.ts';
import type { CitizenAccessory } from './citizen-looks.ts';

export const GRIP = {
  coffee: { hand: [-0.2, 1.12, 0.235], elbow: [-0.34, 0.6, -0.5], palm: [0.0, 0.075, 0.034] },
  leash: { hand: [0.29, 0.88, 0.2], elbow: [0.44, 0.9, -0.7], palm: [0, 0.07, 0.03], weight: 0.85 },
  brace: { grip: [0.14, 1.07, 0.28], reach: 0.1, support: [-0.1, -0.04, -0.035], elbow: [-0.48, 0.95, -0.65] },
  cane: { side: -0.27, handForward: 0.1, handFollow: 0.42, tipForward: 0.1, tipSide: -0.3, tipReach: 0.8, tipLift: 0.7, elbow: [-0.52, 0.95, -0.6], wrist: 0.075 },
} as const;

const pick = ({ x, y, z }: THREE.Vector3) => ({ x, y, z });

export type HeldAccessory = Extract<CitizenAccessory, 'coffee' | 'cane'>;

export const isHeld = (accessory: CitizenAccessory | null): accessory is HeldAccessory => accessory === 'coffee' || accessory === 'cane';

export function createLeashHand(root: THREE.Object3D, arm: LimbBones, support: LimbBones) {
  const hand = new THREE.Vector3(), elbow = new THREE.Vector3(), direction = new THREE.Vector3(), aim = new THREE.Vector3();
  const { leash, brace } = GRIP;
  return (dog: CitizenDog, pose: boolean, free = false): void => {
    if (dog.home) return;
    if (pose) {
      root.updateMatrixWorld(true);
      const tension = dog.tension ?? 0;
      hand.set(...leash.hand);
      if (tension > 0) {
        root.worldToLocal(direction.set(dog.x, root.position.y, dog.z)).normalize();
        aim.set(...brace.grip).addScaledVector(direction, brace.reach);
        hand.lerp(aim, tension);
        if (free) {
          aim.set(...brace.support).add(hand);
          twoBoneIK(support, root.localToWorld(aim), root.localToWorld(elbow.set(...brace.elbow)), tension);
        }
      }
      twoBoneIK(arm, root.localToWorld(hand), root.localToWorld(elbow.set(...leash.elbow)), leash.weight + (1 - leash.weight) * tension);
    }
    Object.assign(dog.hand, pick(root.worldToLocal(arm.end.localToWorld(hand.set(...leash.palm)))));
  };
}

export function createGrip(root: THREE.Object3D, model: THREE.Object3D, arm: LimbBones, oppositeFoot: THREE.Object3D, heel: number) {
  const hand = new THREE.Vector3(), elbow = new THREE.Vector3(), tip = new THREE.Vector3(), shaft = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const relative = new THREE.Matrix4(), rootInverse = new THREE.Matrix4();
  let stored = false;
  const reach = (weight: number): void => twoBoneIK(arm, root.localToWorld(hand), root.localToWorld(elbow), weight);
  const remember = (prop: THREE.Object3D): void => {
    prop.updateMatrixWorld(true);
    relative.copy(arm.end.matrixWorld).invert().multiply(prop.matrixWorld);
    stored = true;
  };
  return {
    hold(prop: THREE.Object3D, kind: HeldAccessory, sip = 0) {
      model.updateMatrixWorld(true);
      if (kind === 'coffee') {
        hand.set(...GRIP.coffee.hand);
        elbow.set(...GRIP.coffee.elbow);
        reach(1 - sip);
        prop.quaternion.identity();
        prop.position.copy(root.worldToLocal(arm.end.localToWorld(hand.set(...GRIP.coffee.palm))));
      } else {
        const { side, handForward, handFollow, tipForward, tipSide, tipReach, tipLift, wrist } = GRIP.cane;
        root.worldToLocal(oppositeFoot.getWorldPosition(tip));
        const travel = tip.z * tipReach;
        tip.set(tipSide, Math.max(0, tip.y - heel) * tipLift, tipForward + travel);
        hand.set(side, 0, handForward + travel * handFollow);
        const drop = Math.hypot(hand.x - tip.x, hand.z - tip.z);
        hand.y = tip.y + Math.sqrt(Math.max(0, ACCESSORY.caneLength ** 2 - drop ** 2));
        shaft.copy(hand).sub(tip).normalize();
        prop.position.copy(hand);
        prop.quaternion.setFromUnitVectors(up, shaft);
        hand.y += wrist;
        hand.z -= wrist * 0.35;
        elbow.set(...GRIP.cane.elbow);
        reach(1);
      }
      remember(prop);
    },
    forget() { stored = false; },
    follow(prop: THREE.Object3D) {
      prop.visible = stored;
      if (!stored) return;
      rootInverse.copy(root.matrixWorld).invert();
      prop.matrix.multiplyMatrices(rootInverse, arm.end.matrixWorld).multiply(relative);
      prop.matrix.decompose(prop.position, prop.quaternion, prop.scale);
    },
  };
}
