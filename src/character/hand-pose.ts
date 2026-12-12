import * as THREE from 'three';
import { parentWorldQuaternionInverse, type Side } from './ik.ts';

const PALM = {
  length: 0.106, gripAngle: 0.29, supportAngle: 0.69, supportReach: 0.976, supportDepth: 0.008, reloadRoll: 0.95,
} as const;

export function createHandPose() {
  const basis = new THREE.Matrix4();
  const palm = new THREE.Vector3(), fingers = new THREE.Vector3(), thumb = new THREE.Vector3();
  const rotation = new THREE.Quaternion(), parent = new THREE.Quaternion();
  const relative = new THREE.Vector3();
  return {
    wrist(side: Side, point: THREE.Vector3, forward: THREE.Vector3, up: THREE.Vector3, right: THREE.Vector3, reload = 0) {
      if (side === 'R') {
        fingers.copy(forward).multiplyScalar(Math.cos(PALM.gripAngle)).addScaledVector(up, -Math.sin(PALM.gripAngle));
        palm.copy(right);
      } else {
        fingers.copy(forward).multiplyScalar(Math.cos(PALM.supportAngle)).addScaledVector(right, Math.sin(PALM.supportAngle));
        const angle = reload * PALM.reloadRoll;
        fingers.applyAxisAngle(forward, angle);
        palm.copy(up).applyAxisAngle(forward, angle);
        point.addScaledVector(up, -PALM.supportDepth);
      }
      thumb.crossVectors(palm, fingers);
      rotation.setFromRotationMatrix(basis.makeBasis(palm, fingers, thumb));
      point.addScaledVector(fingers, -PALM.length);
    },
    follow(hand: THREE.Bone, weight: number) {
      parentWorldQuaternionInverse(hand, parent);
      hand.quaternion.slerp(parent.multiply(rotation), weight);
      hand.updateMatrixWorld(true);
    },
    support(point: THREE.Vector3, shoulder: THREE.Vector3, forward: THREE.Vector3, reach: number) {
      const radius = reach * PALM.supportReach;
      relative.subVectors(point, shoulder);
      if (relative.lengthSq() <= radius * radius) return;
      const along = relative.dot(forward);
      const acrossSq = relative.lengthSq() - along * along;
      const available = Math.sqrt(Math.max(0, radius * radius - acrossSq));
      point.addScaledVector(forward, Math.min(0, available - along));
    },
  };
}
