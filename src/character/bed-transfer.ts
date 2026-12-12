import * as THREE from 'three';
import { smoothstep } from '../../sim/math.ts';
import { WARD } from '../../sim/world/hospital.ts';
import { legOf } from './foot-plant.ts';
import { FOOT_SIDES } from './gait.ts';
import { twoBoneIK } from './ik.ts';

const TRANSFER = {
  raise: 0.22, swing: 0.29, edge: 0.12, release: 0.25, heel: 0.085, arc: 0.075,
  kneeOut: 0.12, lift: 0.49,
} as const;

export function createBedTransfer(model: THREE.Object3D) {
  const legs = { L: legOf(model, 'L'), R: legOf(model, 'R') };
  const target = new THREE.Vector3(), pole = new THREE.Vector3(), rotation = new THREE.Quaternion();
  const parent = new THREE.Quaternion();
  return (progress: number, y: number, z: number) => {
    const edge = z + WARD.bedZ - WARD.standZ + WARD.bedDepth / 2;
    const lift = smoothstep(TRANSFER.raise, TRANSFER.swing, progress);
    for (const side of FOOT_SIDES) {
      const leg = legs[side];
      leg.end.getWorldPosition(target);
      const clear = smoothstep(-TRANSFER.edge, TRANSFER.release, target.z - edge);
      const required = y + WARD.mattress + TRANSFER.heel + TRANSFER.arc * lift;
      if (target.y >= required || clear >= 1) continue;
      target.y += (required - target.y) * (1 - clear);
      leg.lower.getWorldPosition(pole);
      pole.y += TRANSFER.lift;
      pole.x += side === 'L' ? TRANSFER.kneeOut : -TRANSFER.kneeOut;
      leg.end.getWorldQuaternion(rotation);
      twoBoneIK(leg, target, pole, 1);
      leg.end.quaternion.copy(leg.lower.getWorldQuaternion(parent).invert()).multiply(rotation);
      leg.end.updateMatrixWorld(true);
    }
  };
}
