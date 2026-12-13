import * as THREE from 'three';
import { BENCH, seatWeight, type BenchMode } from '../../sim/bench.ts';
import { smoothstep } from '../../sim/math.ts';
import { legOf } from './foot-plant.ts';
import { FOOT_SIDES } from './gait.ts';
import { parentWorldQuaternionInverse, rotateBoneWorld, twoBoneIK, type ArmsBySide } from './ik.ts';

const SIT = {
  height: 0.535, settle: 0.017,
  lean: 0.48, rest: 0.14, head: 0.76, tip: 0.45, brace: 0.58,
  knee: 0.28, reach: 0.73, wrist: 0.173, handHeight: 0.668, handForward: 0.35,
  elbow: 0.441, elbowHeight: 0.765, elbowBack: 0.075,
} as const;

export function createBenchPose(model: THREE.Object3D) {
  const limbs = FOOT_SIDES.map(side => ({
    side, sign: side === 'L' ? 1 : -1, leg: legOf(model, side),
    foot: new THREE.Vector3(), angle: new THREE.Quaternion(),
  }));
  const hip = new THREE.Vector3(), point = hip.clone(), pole = hip.clone(), axis = hip.clone();
  const inverse = new THREE.Quaternion();
  return (mode: BenchMode, root: THREE.Object3D, hips: THREE.Bone | null, arms: ArmsBySide | null, head: THREE.Bone | null) => {
    if (!hips?.parent || !mode.progress) return;
    for (const limb of limbs) {
      limb.leg.end.getWorldPosition(limb.foot);
      limb.leg.end.getWorldQuaternion(limb.angle);
    }
    const t = mode.progress;
    const seat = seatWeight(t);
    const rock = smoothstep(0, SIT.tip, t) * (1 - smoothstep(SIT.tip, 1, t));
    const compress = SIT.settle * seat * (1 - smoothstep(BENCH.contact, 1, t));
    const lean = SIT.lean * rock + SIT.rest * seat;
    hips.getWorldPosition(hip);
    point.set(0, SIT.height + mode.grade - compress, BENCH.depth - BENCH.front);
    hip.lerp(root.localToWorld(point), seat);
    hips.position.copy(hips.parent.worldToLocal(hip));
    axis.set(1, 0, 0).applyQuaternion(root.quaternion);
    rotateBoneWorld(hips, axis, lean);
    if (head) rotateBoneWorld(head, axis, -lean * SIT.head);
    for (const { side, sign, leg, foot, angle } of limbs) {
      root.localToWorld(pole.set(sign * SIT.knee, foot.y - root.position.y, SIT.reach));
      twoBoneIK(leg, foot, pole, 1);
      leg.end.quaternion.copy(parentWorldQuaternionInverse(leg.end, inverse).multiply(angle));
      leg.end.updateMatrixWorld(true);
      if (!arms) continue;
      const wrist = arms[side];
      root.localToWorld(point.set(sign * SIT.wrist, SIT.handHeight + mode.grade, SIT.handForward - BENCH.front));
      root.localToWorld(pole.set(sign * SIT.elbow, SIT.elbowHeight + mode.grade, SIT.elbowBack - BENCH.front));
      twoBoneIK(wrist, point, pole, smoothstep(BENCH.shift, SIT.brace, t));
    }
  };
}
